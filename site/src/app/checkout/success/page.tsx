import Link from "@/components/HoverLink";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { auth, currentUser } from "@clerk/nextjs/server";
import { SignIn } from "@clerk/nextjs";
import type Stripe from "stripe";
import { stripe, CHECKOUT_COOKIE } from "@/lib/stripe";
import { applySubscription, claimSubscription } from "@/lib/membership";
import { captureError } from "@/lib/errors";
import { SITE } from "@/lib/site";
import { getViewer, planOf } from "@/lib/viewer";

export const metadata = { title: "Welcome", robots: { index: false } };
export const dynamic = "force-dynamic";

type State =
  | { kind: "active" }
  | { kind: "sign_in"; email: string | null }
  | { kind: "other_account"; email: string | null }
  | { kind: "pending" };

function safeReturnPath(v: string | null | undefined): string | null {
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.length > (v.startsWith("/oauth/authorize?") ? 480 : 200)) return null;
  return v;
}

function isMissingResource(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: unknown }).code === "resource_missing";
}

/** a•••@gmail.com —— 告诉人"用哪个邮箱登录",又不把整串地址摆在页面正文里 */
function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [name, domain] = email.split("@");
  if (!domain) return null;
  return `${name.slice(0, 1)}•••@${domain}`;
}

/**
 * 主路径:回跳后立即拿 session_id 向 Stripe 核验并当场解锁,绝不干等 webhook。
 *
 * 2026-12-09 起游客可以先付款(见 /api/stripe/checkout)。这一页因此多了两种情况:
 * - 没登录:告诉他钱已经收到,就地放一个登录框(预填付款邮箱,收 6 位码,没有密码),登录后回到这一页认领。
 * - 已登录但这笔是游客付款:付款邮箱和账号邮箱一致,或者这个浏览器就是发起结账的那个(ps_checkout cookie),
 *   才把订阅认领到这个账号;都不满足就请他换付款邮箱登录。session_id 只出现在付款人自己的回跳地址里。
 */
export default async function SuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id } = await searchParams;
  if (!session_id || !/^cs_[A-Za-z0-9_]+$/.test(session_id)) redirect("/pricing");
  const { userId } = await auth();
  const here = `/checkout/success?session_id=${session_id}`;

  let state: State = { kind: "pending" };
  let returnTo: string | null = null;
  let invalidSession = false;
  try {
    // 新账号刚在这一页注册完回来时,本地 users 行可能还没建 —— 写权益是 update 那一行,行不在就白写。
    // getViewer 会建行(并顺手按邮箱认领一次),所以先叫它。
    if (userId) await getViewer();
    const session = await stripe().checkout.sessions.retrieve(session_id, {
      expand: ["subscription"],
    });
    invalidSession = !!session.metadata?.site && session.metadata.site !== SITE.domain;
    returnTo = safeReturnPath(session.metadata?.return_to);
    const email = session.customer_details?.email ?? session.customer_email ?? null;
    const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";
    const sub = session.subscription
      ? typeof session.subscription === "string"
        ? await stripe().subscriptions.retrieve(session.subscription)
        : (session.subscription as Stripe.Subscription)
      : null;
    const sessionUser = session.client_reference_id || session.metadata?.clerkUserId || null;

    if (invalidSession || !paid || !sub) {
      state = { kind: "pending" };
    } else if (!userId) {
      state = { kind: "sign_in", email };
    } else if (sessionUser) {
      // 登录后发起的结账:只认发起它的那个账号
      if (sessionUser === userId) {
        await applySubscription(userId, sub, session.customer as string);
        state = { kind: "active" };
      } else {
        state = { kind: "other_account", email };
      }
    } else {
      // 游客结账:付款邮箱 = 账号邮箱,或者同一个浏览器
      const jar = await cookies();
      const sameBrowser = jar.get(CHECKOUT_COOKIE)?.value === session_id;
      const me = await currentUser();
      const myEmails = (me?.emailAddresses ?? []).map((e) => e.emailAddress.toLowerCase());
      const sameEmail = !!email && myEmails.includes(email.toLowerCase());
      const ok =
        (sameBrowser || sameEmail || sub.metadata?.clerkUserId === userId) &&
        (await claimSubscription(userId, sub, session.customer as string));
      state = ok ? { kind: "active" } : { kind: "other_account", email };
    }
  } catch (e) {
    // 这一页游客也能打开了:伪造或过期的 session_id 在 Stripe 那边查不到,是访客的问题不是故障,
    // 不进错误收件箱(否则爬虫随手试几个就能把 /api/health 弄红),直接当无效链接处理
    if (isMissingResource(e)) invalidSession = true;
    else await captureError(e, { route: "/checkout/success", side: "server" });
  }
  // 查不到的 session,或账户级 Stripe 下别站的 session(不该出现在本站回跳里)
  if (invalidSession) redirect("/pricing");
  // 刚生效的档位(权益已经写进库):成功页按档位说接下来能做什么
  const plan = state.kind === "active" ? planOf(await getViewer()) : null;

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center px-4 pt-10 text-center sm:pt-16">
      {state.kind === "active" && (
        <div className="panel-club flex w-full flex-col items-center gap-4 p-10">
          <span className="badge-club">{plan ? `${plan.name} member` : SITE.membership.badge}</span>
          <h1 className="h-display text-[2rem] text-t1 sm:text-[2.6rem]">
            You&apos;re <em>in.</em>
          </h1>
          <p className="text-[0.95rem] leading-relaxed text-t2">
            Every breakdown, the founder playbooks, the filters, and your {SITE.buildsPerWeek} build specs a week are
            unlocked. {SITE.ai.askName} is at the top of the filters, and {SITE.ai.name}, our own AI, is the bar at the
            bottom of every page. The Drop, our weekly email on each new batch of ideas, starts with the next one.
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            {returnTo ? (
              <Link href={returnTo} className="btn btn-club btn-lg" data-track="checkout_return_click">
                Back to where you were
              </Link>
            ) : (
              <Link href="/projects" className="btn btn-club btn-lg">
                Browse ideas
              </Link>
            )}
            {plan?.connector ? (
              <Link href="/account#connect" className="btn btn-lg" data-track="connect_nav_click" data-track-placement="checkout_success">
                Connect your Claude or ChatGPT
              </Link>
            ) : (
              <Link href="/account" className="btn btn-lg">
                Your account
              </Link>
            )}
          </div>
        </div>
      )}

      {state.kind === "sign_in" && (
        <div className="flex w-full flex-col items-center gap-6">
          <div className="panel-club flex w-full flex-col items-center gap-3 p-8 sm:p-10">
            <span className="badge-club">Payment received</span>
            <h1 className="h-display text-[1.9rem] text-t1 sm:text-[2.3rem]">
              One step left: <em>your login.</em>
            </h1>
            <p className="max-w-md text-[0.95rem] leading-relaxed text-t2">
              Enter the email you just paid with
              {state.email ? <> ({maskEmail(state.email)})</> : null}. We&apos;ll send a 6-digit code — no
              password — and your membership opens the moment you&apos;re in.
            </p>
          </div>
          {/* translate="no":Clerk 的验证码框经不起浏览器自动翻译改写 DOM(坑 24) */}
          <div translate="no" className="flex w-full justify-center">
            <SignIn
              routing="hash"
              withSignUp
              forceRedirectUrl={here}
              signUpForceRedirectUrl={here}
              initialValues={state.email ? { emailAddress: state.email } : undefined}
            />
          </div>
          <p className="max-w-md text-xs leading-relaxed text-t3">
            Closed this page by accident? Sign in later with the same email and your membership will
            be there. Questions: {SITE.contactEmail}
          </p>
        </div>
      )}

      {state.kind === "other_account" && (
        <div className="panel flex w-full flex-col items-center gap-4 p-10">
          <span className="label">Payment received</span>
          <h1 className="h-sec text-[1.6rem]">This payment belongs to a different login</h1>
          <p className="text-sm leading-relaxed text-t3">
            You&apos;re signed in with another email. Sign out, then sign in with the email you paid
            with{state.email ? <> ({maskEmail(state.email)})</> : null} — your membership is waiting on
            that one. If that&apos;s not right, email {SITE.contactEmail} and we&apos;ll move it for you.
          </p>
          <Link href="/account" className="btn mt-2">
            Go to account
          </Link>
        </div>
      )}

      {state.kind === "pending" && (
        <div className="panel flex w-full flex-col items-center gap-4 p-10">
          <span className="label">One moment</span>
          <h1 className="h-sec text-[1.6rem]">Payment received — finalizing…</h1>
          <p className="text-sm text-t3">
            Your membership is being activated. This usually takes a few seconds — refresh this
            page. If it doesn&apos;t activate within a minute, contact us at {SITE.contactEmail} and
            we&apos;ll fix it immediately.
          </p>
          <Link href={here} className="btn mt-2">
            Refresh
          </Link>
        </div>
      )}
    </div>
  );
}
