import Link from "@/components/HoverLink";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { SignOutButton } from "@clerk/nextjs";
import { getViewer, planOf } from "@/lib/viewer";
import { SITE } from "@/lib/site";
import { db, users } from "@/db";
import { eq } from "drizzle-orm";
import PortalButton from "@/components/PortalButton";
import PlanButton from "@/components/PlanButton";
import NotifyToggle from "@/components/NotifyToggle";
import SavedFiltersList from "@/components/SavedFiltersList";
import ConnectorSetup from "@/components/ConnectorSetup";
import ScoutLauncher from "@/components/scout/ScoutLauncher";
import { claimByEmail, subscriptionSummary, type SubscriptionSummary } from "@/lib/membership";
import { captureError } from "@/lib/errors";
import { PLANS, PLAN_IDS, SCOUT_MODELS, type Plan } from "@/lib/plans";
import ModelMark from "@/components/ModelMark";
import Icon from "@/components/Icon";
import { quotaSnapshot, type QuotaLine } from "@/lib/ai/usage";
import { usageToday } from "@/lib/connector/access";
import { listConnections } from "@/lib/connector/oauth";

export const metadata = { title: "Account", robots: { index: false } };
export const dynamic = "force-dynamic";

// 三档上线前入会的老会员保留导出(users.legacy_export);新会员没有,用连接器。大小是 2026-10-14 实测,写成约数
const EXPORTS = [
  { format: "md", title: "Full library · Markdown", size: "~16 MB", use: "For Claude Code, Codex, Cursor, or a ChatGPT / Claude project" },
  { format: "csv", title: "Index · CSV", size: "~1 MB", use: "One row per idea. Upload to ChatGPT or Claude for quick questions" },
  { format: "json", title: "Full library · JSON", size: "~16 MB", use: "Same as Markdown, structured for scripts and agents" },
] as const;

const fmtDay = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** 重置时刻说成人话:今天内的说"in N h",否则说星期几(都是 UTC 00:00) */
function resetText(line: QuotaLine): string {
  if (line.window === "day") return "Resets daily at 00:00 UTC";
  return `Resets ${new Date(line.resetsAt).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })}, 00:00 UTC`;
}

function Meter({ label, name, used, limit, note }: { label: React.ReactNode; /** 读屏用的纯文字名 */ name: string; used: number; limit: number; note: string }) {
  const shown = Math.min(used, limit);
  const pct = limit > 0 ? Math.min(100, Math.round((shown / limit) * 100)) : 0;
  const left = Math.max(0, limit - used);
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm font-medium text-t1">{label}</span>
        <span className="mono shrink-0 whitespace-nowrap text-[0.78rem] text-t2">
          {shown.toLocaleString("en-US")} / {limit.toLocaleString("en-US")}
        </span>
      </div>
      <div
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-paper-2"
        role="progressbar"
        aria-label={`${name} used`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={shown}
      >
        <div className={`h-full rounded-full ${left === 0 ? "bg-t3" : "bg-brand"}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-t3">
        {left === 0 ? "Used up. " : `${left.toLocaleString("en-US")} left. `}
        {note}
      </p>
    </div>
  );
}

/** 一档的一行摘要(账户页的换档列表用;数字全部来自 PLANS)。模型名用字标,一眼看出哪一档有 Galaxy */
function PlanFacts({ p }: { p: Plan }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-t3">
      <span>
        <b className="font-semibold text-t1">{p.askPerDay}</b> asks / day
      </span>
      <span className="flex items-center gap-1.5">
        <b className="font-semibold text-t1">{p.solarPerWeek}</b>
        <ModelMark model="solar" glyph={false} className="text-[0.7rem]" />
        {p.galaxyPerWeek > 0 && (
          <>
            <b className="ml-1.5 font-semibold text-t1">{p.galaxyPerWeek}</b>
            <ModelMark model="galaxy" glyph={false} className="text-[0.7rem]" />
          </>
        )}
        <span>/ week</span>
      </span>
      {p.connector && (
        <span className="flex items-center gap-1 font-medium text-brand">
          <Icon name="plug" className="h-3.5 w-3.5" strokeWidth={2} />
          Your own AI
        </span>
      )}
    </div>
  );
}

export default async function AccountPage() {
  let viewer = await getViewer();
  if (viewer.level === "guest") redirect("/sign-in?redirect_url=%2Faccount");

  // 先付款后建号:以游客身份付过款、后来才用一个已有的免费账号登录的人,在这里补认领一次(按账号邮箱查 Stripe)
  if (viewer.level === "free" && viewer.email && viewer.clerkUserId) {
    try {
      if ((await claimByEmail(viewer.clerkUserId, viewer.email)) > 0) viewer = await getViewer();
    } catch (e) {
      await captureError(e, { route: "/account:claimByEmail", side: "server" });
    }
  }

  const id = viewer.clerkUserId!;
  const [user] = await db.select().from(users).where(eq(users.clerkUserId, id)).limit(1);
  const isMember = viewer.level === "member";
  const plan = planOf(viewer);

  // 订阅摘要要问一次 Stripe:失败不挡页面,只是少显示"下次扣款日 / 待生效的降档"
  const summaryP: Promise<SubscriptionSummary | null> =
    isMember && user?.stripeCustomerId
      ? subscriptionSummary(id, user.stripeCustomerId).catch(async (e) => {
          await captureError(e, { route: "/account:subscriptionSummary", side: "server" });
          return null;
        })
      : Promise.resolve(null);
  const [summary, quota, connUsage, connections] = await Promise.all([
    summaryP,
    plan ? quotaSnapshot(id, plan) : null,
    plan?.connector ? usageToday(id, plan) : null,
    plan?.connector ? listConnections(id) : [],
  ]);

  // 待生效的降档:本期仍是高档,下一期起按低档扣
  const pendingDown = summary && summary.billed !== summary.effective ? PLANS[summary.billed] : null;
  const until = summary?.periodEnd ?? user?.memberUntil ?? null;
  const hasSubscription = !!user?.stripeCustomerId && user?.plan === "member";
  // 站长账号的档位是库里定的(lib/membership.ts 的 applySubscription 不改写它),可能高于他名下订阅的档位。
  // 这时页面按库里的档位显示权益,但扣款写订阅真实的那一档,免得看成"在按 Pro 扣钱"。
  const adminOverride = viewer.isAdmin && hasSubscription && summary && plan && summary.effective !== plan.id ? PLANS[summary.billed] : null;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
      <div className="panel p-6 sm:p-7">
        <span className="label">Account</span>
        <h1 className="h-sec mt-2 break-words text-[1.6rem]">{viewer.email}</h1>
      </div>

      {/* ═══════ 档位 ═══════ */}
      <section id="plan" className={`${isMember ? "panel" : "panel-club"} mt-4 scroll-mt-24 p-6 sm:p-7`} aria-labelledby="plan-title">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="label">Your plan</span>
            <h2 id="plan-title" className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {plan ? (
                <>
                  <span className="h-sec text-[1.5rem]">{plan.name}</span>
                  {hasSubscription && !adminOverride && <span className="mono text-[0.86rem] text-t2">${plan.priceMonthly}/mo</span>}
                </>
              ) : (
                <span className="h-sec text-[1.5rem]">Free</span>
              )}
            </h2>
            <p className="mt-1.5 text-[0.84rem] leading-relaxed text-t3">
              {!isMember && `Reading ${SITE.guestVisibleCount} open ideas in full, and the opening of every other one.`}
              {isMember && !hasSubscription && (viewer.isAdmin ? "Admin access: every feature, no subscription." : "Complimentary access. There is no subscription on this account.")}
              {adminOverride && (
                <>
                  Admin access at {plan?.name}. Your own subscription is {adminOverride.name} (${adminOverride.priceMonthly}/mo)
                  {summary?.ending ? ", cancelled" : until ? `, renews ${fmtDay(until)}` : ""}.
                </>
              )}
              {!adminOverride && isMember && hasSubscription && summary?.ending && until && `Cancelled. Your access runs until ${fmtDay(until)} and won't renew.`}
              {!adminOverride && isMember && hasSubscription && !summary?.ending && pendingDown && until && (
                <>
                  You keep {plan?.name} until {fmtDay(until)}. From then it&apos;s {pendingDown.name} at ${pendingDown.priceMonthly}/mo.
                </>
              )}
              {!adminOverride && isMember && hasSubscription && !summary?.ending && !pendingDown && until && `Renews ${fmtDay(until)}.`}
              {!adminOverride && isMember && hasSubscription && !summary?.ending && !pendingDown && !until && "Active."}
            </p>
          </div>
          {hasSubscription && (
            <div className="shrink-0">
              <PortalButton />
              <p className="mt-1.5 max-w-[13rem] text-xs text-t4">Card, invoices, cancel.</p>
            </div>
          )}
        </div>

        <div className="hairline my-6" />

        {/* 三档:会员在这里换档,非会员在这里直接选一档结账(先付款后建号的人已经登录,结账会绑到这个账号) */}
        <span className="label">{isMember ? "Change plan" : "Pick a plan"}</span>
        <ul className="mt-3 grid gap-2.5">
          {PLAN_IDS.map((pid) => {
            const p = PLANS[pid];
            const mine = isMember && plan?.id === pid;
            return (
              <li
                key={pid}
                className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border px-4 py-3.5 ${mine ? "border-brand/40 bg-brand-soft/40" : "border-line"}`}
              >
                <div className="min-w-0 flex-1 basis-56">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="text-sm font-semibold text-t1">{p.name}</span>
                    <span className="mono text-[0.78rem] text-t2">${p.priceMonthly}/mo</span>
                    {pid === "standard" && !isMember && <span className="badge-club">The membership</span>}
                  </div>
                  <PlanFacts p={p} />
                </div>
                {/* 站长没有订阅(按 Pro 看全站),或档位是库里定的:换档按钮对不上真实订阅,只标出当前档(订阅本身在右上角的 Stripe 入口管) */}
                {isMember && (!hasSubscription || adminOverride) ? (
                  mine ? <span className="chip chip-brand">Current</span> : null
                ) : (
                  <Suspense fallback={<span className="btn opacity-60">{p.name}</span>}>
                    <PlanButton tier={pid} current={isMember ? (plan?.id ?? null) : null} placement={`account_${pid}`} primary={!isMember && pid === "standard"} from="/account" />
                  </Suspense>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-t3">
          Upgrades start now, for the difference. Downgrades start next billing date.{" "}
          <Link href="/pricing#plans" className="link">
            Compare
          </Link>
        </p>
      </section>

      {/* ═══════ AI 用量 ═══════ */}
      {plan && quota && (
        <section id="usage" className="panel mt-4 scroll-mt-24 p-6 sm:p-7" aria-labelledby="usage-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="label">Your AI allowance</span>
              <h2 id="usage-title" className="h-sec mt-2 text-[1.25rem]">
                {SITE.ai.askName} and {SITE.ai.name}
              </h2>
            </div>
            <ScoutLauncher placement="account_usage" className="btn btn-sm">
              Open {SITE.ai.name}
            </ScoutLauncher>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Meter label={`${SITE.ai.askName} · today`} name={SITE.ai.askName} used={quota.ask.used} limit={quota.ask.limit} note={resetText(quota.ask)} />
            <Meter
              label={
                <>
                  {SITE.ai.name} <ModelMark model="solar" className="text-[0.84rem]" />
                </>
              }
              name={SCOUT_MODELS.solar.label}
              used={quota.solar.used}
              limit={quota.solar.limit}
              note={resetText(quota.solar)}
            />
            {plan.galaxyPerWeek > 0 ? (
              <Meter
                label={
                  <>
                    {SITE.ai.name} <ModelMark model="galaxy" className="text-[0.84rem]" />
                  </>
                }
                name={SCOUT_MODELS.galaxy.label}
                used={quota.galaxy.used}
                limit={quota.galaxy.limit}
                note={resetText(quota.galaxy)}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-line-2 p-4">
                <span className="flex items-center gap-1.5 text-sm font-medium text-t1">
                  {SITE.ai.name} <ModelMark model="galaxy" className="text-[0.84rem]" />
                </span>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-t3">
                  <Icon name="lock" className="h-3.5 w-3.5" />
                  Standard ({PLANS.standard.galaxyPerWeek} / week) and Pro ({PLANS.pro.galaxyPerWeek} / week)
                </p>
              </div>
            )}
            {connUsage && (
              <>
                <Meter label="Your AI · searches today" name="Your AI searches" used={connUsage.searches} limit={connUsage.searchLimit} note="Resets daily at 00:00 UTC" />
                <Meter label="Your AI · breakdowns read today" name="Your AI breakdowns read" used={connUsage.reads} limit={connUsage.readLimit} note="Resets daily at 00:00 UTC" />
              </>
            )}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-t3">Reading, filtering and build specs never use any of this.</p>
        </section>
      )}

      {/* ═══════ 连接自己的 AI ═══════ */}
      <section id="connect" className="panel mt-4 scroll-mt-24 p-6 sm:p-7" aria-labelledby="connect-title">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 id="connect-title" className="h-sec text-[1.25rem]">
            Connect your own AI
          </h2>
          {!plan?.connector && <span className="badge-club">Standard &amp; Pro</span>}
        </div>
        <p className="mt-1.5 text-[0.84rem] leading-relaxed text-t3">
          Your AI searches the library and reads full breakdowns while you chat. One address, nothing to download.
        </p>
        {plan?.connector ? (
          <div className="mt-5">
            <ConnectorSetup url={`${SITE.url}/api/mcp`} initial={connections} />
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-line bg-sheet-2 p-4">
            <p className="text-[0.86rem] leading-relaxed text-t2">
              {isMember
                ? `Your ${plan?.name ?? "current"} plan covers reading the library yourself. The connector is part of Standard and Pro.`
                : "The connector is part of the Standard and Pro memberships."}
            </p>
            {hasSubscription || !isMember ? (
              <div className="mt-3">
                <Suspense fallback={<span className="btn opacity-60">Standard</span>}>
                  <PlanButton tier="standard" current={isMember ? (plan?.id ?? null) : null} placement="account_connect" primary from="/account#connect" />
                </Suspense>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* ═══════ 全库导出:只有三档上线前入会的老会员还有(下载链接用普通 <a>,HoverLink 悬停预取会触发生成并计次) ═══════ */}
      {isMember && viewer.legacyExport && (
        <section id="export" className="panel mt-4 scroll-mt-24 p-6 sm:p-7" aria-labelledby="export-title">
          <h2 id="export-title" className="h-sec text-[1.25rem]">
            Library export
          </h2>
          <p className="mt-1.5 text-[0.84rem] leading-relaxed text-t3">
            Every idea and every section in one file. You joined while this was part of membership, so it stays on your account. New members use the
            connector above instead.
          </p>
          <div className="mt-4 grid gap-2.5">
            {EXPORTS.map((x) => (
              <a
                key={x.format}
                href={`/api/export?format=${x.format}`}
                download
                className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 transition hover:border-brand"
                data-track="export_click"
                data-track-format={x.format}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-t1">{x.title}</span>
                  <span className="block text-xs text-t3">{x.use}</span>
                </span>
                <span className="mono shrink-0 text-[0.72rem] text-brand">{x.size} ↓</span>
              </a>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-t3">For your own research; please don&apos;t share the files.</p>
        </section>
      )}

      {/* The Drop:会员每周一封;开关同时管退订链接(users.notifyNewProjects) */}
      <div id="email" className="panel mt-4 flex scroll-mt-24 items-center justify-between gap-3 p-6 sm:p-7">
        <div>
          <div className="font-semibold">The Drop email</div>
          <p className="mt-1 text-xs leading-relaxed text-t4">
            {isMember
              ? "When a new batch of ideas lands: what's worth stealing from it, and the full list."
              : `Members get an email when a new batch of ideas lands. Email alerts for free accounts are not active yet.`}
          </p>
        </div>
        {isMember ? <NotifyToggle initial={user?.notifyNewProjects ?? true} /> : <span className="badge-club shrink-0">Members</span>}
      </div>

      <div className="panel mt-4 p-6 sm:p-7">
        <div className="font-semibold">Saved filters</div>
        <p className="mt-1 text-xs text-t4">Keep up to 5 filters for quick access. Matching email alerts are not active yet.</p>
        <div className="mt-3">
          <SavedFiltersList />
        </div>
      </div>

      <div className="mt-8 flex items-center justify-between">
        <SignOutButton redirectUrl="/">
          <button className="text-sm text-t4 hover:text-t2">Sign out</button>
        </SignOutButton>
        {viewer.isAdmin && (
          <Link href="/admin" className="text-sm text-t1 hover:underline">
            Admin →
          </Link>
        )}
      </div>
    </div>
  );
}
