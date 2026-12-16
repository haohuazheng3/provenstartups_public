import { Suspense } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import Link from "@/components/HoverLink";
import Logo from "@/components/Logo";
import PlanButton from "@/components/PlanButton";
import { getViewer, planOf } from "@/lib/viewer";
import { PLANS } from "@/lib/plans";
import { SITE } from "@/lib/site";
import { appLabel, checkAuthorize, originFromHeaders } from "@/lib/connector/oauth";

export const metadata = { title: "Connect your AI", robots: { index: false } };
export const dynamic = "force-dynamic";

const FIELDS = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope", "resource"] as const;

/**
 * 连接器的同意页:会员在自己的 ChatGPT / Claude 里添加本站连接器后,被带到这里登录并点同意。
 * 流程和校验见 lib/connector/oauth.ts;表单提交到 /api/oauth/authorize。
 * 没登录 → 先去登录再回来;不是会员或档位不带连接器 → 当场给升级入口,升完留在这一页继续。
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q: Record<string, string> = {};
  for (const k of FIELDS) {
    const v = sp[k];
    if (typeof v === "string" && v) q[k] = v;
  }
  const self = `/oauth/authorize?${new URLSearchParams(q).toString()}`;

  const check = await checkAuthorize(q, originFromHeaders(await headers()));
  if (!check.ok && !check.fatal) redirect(check.redirect);
  if (!check.ok) {
    return (
      <Shell>
        <span className="label">Connect your AI</span>
        <h1 className="h-sec mt-2 text-[1.5rem]">This connection link doesn&rsquo;t work</h1>
        <p className="mt-3 text-[0.9rem] leading-relaxed text-t2">{check.message}</p>
        <Link href="/account#connect" className="btn mt-6">
          How to connect your AI
        </Link>
      </Shell>
    );
  }

  const viewer = await getViewer();
  if (viewer.level === "guest") redirect(`/sign-in?redirect_url=${encodeURIComponent(self)}`);

  const app = appLabel(check.client.clientId, check.client.clientName, check.params.redirectUri);
  const plan = planOf(viewer);

  // 不是会员,或者档位不带连接器(Light)
  if (viewer.level !== "member" || !plan?.connector) {
    return (
      <Shell>
        <span className="label">Connect {app.name}</span>
        <h1 className="h-sec mt-2 text-[1.5rem]">
          Connecting your AI is part of <em className="grad">Standard</em> and <em className="grad">Pro</em>
        </h1>
        <p className="mt-3 text-[0.9rem] leading-relaxed text-t2">
          {plan
            ? `You're on ${plan.name}, which covers reading the library on the site. Standard and Pro also let ${app.name} search the library and read full breakdowns for you.`
            : `With a Standard or Pro membership, ${app.name} can search the library and read full breakdowns for you, live, as you chat.`}{" "}
          Pick a plan and you&rsquo;ll continue right here.
        </p>
        <div className="mt-6 grid gap-3">
          {(["standard", "pro"] as const).map((id) => (
            <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-sheet-2 p-4">
              <div className="min-w-0">
                <div className="text-[0.92rem] font-semibold text-t1">
                  {PLANS[id].name} <span className="mono text-[0.8rem] font-normal text-t3">${PLANS[id].priceMonthly}/mo</span>
                </div>
                <p className="mt-0.5 text-[0.78rem] text-t3">
                  {PLANS[id].connectorSearchPerDay.toLocaleString("en-US")} searches and {PLANS[id].connectorReadsPerDay.toLocaleString("en-US")} full breakdowns a day from your AI
                </p>
              </div>
              <Suspense fallback={<span className="btn opacity-60">{PLANS[id].name}</span>}>
                <PlanButton tier={id} current={plan?.id ?? null} placement="oauth_consent" primary={id === "standard"} from={self} />
              </Suspense>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[0.76rem] text-t3">
          Signed in as {viewer.email}. {SITE.membership.guarantee}.
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <span className="label">Connect your AI</span>
      <h1 className="h-sec mt-2 text-[1.5rem]">
        Let <em className="grad">{app.name}</em> read the ProvenStartups library?
      </h1>
      <p className="mt-3 text-[0.9rem] leading-relaxed text-t2">
        You&rsquo;re signed in as <span className="font-medium text-t1">{viewer.email}</span> on the {plan.name} plan.
      </p>

      <div className="mt-5 grid gap-2.5 rounded-2xl border border-line bg-sheet-2 p-4 text-[0.86rem] text-t2">
        <Row ok>Search the library and read full breakdowns, the same ones you read on the site</Row>
        <Row ok>
          Up to {plan.connectorSearchPerDay.toLocaleString("en-US")} searches and {plan.connectorReadsPerDay.toLocaleString("en-US")} full breakdowns a day
        </Row>
        <Row>It can&rsquo;t see your email or billing, and it can&rsquo;t change anything on your account</Row>
      </div>

      {/* 授权码送去哪里必须写给人看(规范要求);回到本机端口的、我们不认识的应用再多提醒一句 */}
      <p className="mt-4 rounded-xl border border-line-2 bg-white px-3.5 py-2.5 text-[0.8rem] leading-relaxed text-t2">
        {app.local ? (
          <>
            After you allow, you go back to <span className="mono text-t1">{app.name}</span> on this computer (
            <span className="mono text-t1">{app.host ?? "a local app"}</span>).
          </>
        ) : (
          <>
            After you allow, you go back to <span className="mono text-t1">{app.host ?? "the app"}</span>.
          </>
        )}{" "}
        {(!app.known || app.local) && "Only continue if you started this connection yourself, just now."}
      </p>

      <form method="post" action="/api/oauth/authorize" className="mt-6 flex flex-wrap items-center gap-3">
        {FIELDS.map((k) => (q[k] ? <input key={k} type="hidden" name={k} value={q[k]} /> : null))}
        <button type="submit" name="decision" value="allow" className="btn btn-club btn-lg" data-track="connector_allow">
          Allow
        </button>
        <button type="submit" name="decision" value="deny" className="btn btn-lg">
          Cancel
        </button>
      </form>
      <p className="mt-4 text-[0.76rem] leading-relaxed text-t3">
        You can disconnect it any time from your{" "}
        <Link href="/account#connect" className="link">
          account
        </Link>
        .
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-10 sm:px-6 sm:pt-16">
      <div className="panel-club p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-2.5 text-[0.9rem] font-medium text-t1">
          <Logo size={26} />
          <span className="brand-word">
            Proven<span className="grad">Startups</span>
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

function Row({ ok = false, children }: { ok?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <span className={`mono shrink-0 text-[0.72rem] ${ok ? "text-brand" : "text-t4"}`}>{ok ? "✓" : "✕"}</span>
      <span>{children}</span>
    </div>
  );
}
