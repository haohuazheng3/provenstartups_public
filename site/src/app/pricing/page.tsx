import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import { db, projects } from "@/db";
import { and, eq, sql } from "drizzle-orm";
import GoProButton from "@/components/GoProButton";
import PlanButton from "@/components/PlanButton";
import PlanAllowance from "@/components/PlanAllowance";
import ModelMark from "@/components/ModelMark";
import Feat from "@/components/Feat";
import Icon, { type IconName } from "@/components/Icon";
import JoinLabel from "@/components/JoinLabel";
import { PRICING_SAMPLE_SLUG, SITE } from "@/lib/site";
import { PLANS, PLAN_IDS, SCOUT_MODELS, type PlanId } from "@/lib/plans";
import { getViewer, planOf } from "@/lib/viewer";
import { loadOpenShelf } from "@/lib/filter-rows";
import { loadSourceFacts } from "@/lib/library-facts";
import { EMPOWER_CTA, SOURCE_KINDS, priceLogic } from "@/lib/positioning";
import { amountOf } from "@/components/ProjectRow";

export const metadata: Metadata = {
  // 2026-12-12:问"最便宜的订阅"时 GPT 读到的页没写我们的价格,就答了别家。标题直接带起步价
  title: `Pricing: membership from $${PLANS.light.priceMonthly}/mo`,
  description: `${SITE.name} membership is $${SITE.priceMonthly}/mo: every idea in full, the founder playbooks, filters and build specs, plus ${SITE.ai.askName}, ${SITE.ai.name} (our own AI) and a live connection that empowers your own Claude or ChatGPT. A lighter $${PLANS.light.priceMonthly} plan and a $${PLANS.pro.priceMonthly} Pro plan too. ${SITE.guestVisibleCount} hand-picked ideas are free to read in full.`,
  alternates: { canonical: "/pricing" },
};

export const revalidate = 300;

/**
 * 定价页。2026-12-11 改为三档(站长定),数字全部从 lib/plans.ts 读:
 *   Standard $10 = 标准会员,全站"入会"按钮和文案里的价格就是它,页面上居中、最显眼;
 *   Light $5    = 给"自己一篇篇读"的人做的轻量版:库是同一个库,AI 次数少、不能连自己的 AI;
 *   Pro $20     = 重度用 AI 的人:次数最多。
 * 要让人读出来的意思是"会员就是 $10 一个月",$5 是在这个基础上做轻的,而不是"$5 起"。
 * "Unicorn Club" 这个名头 12-11 起取消,全站只说 membership / members。
 *
 * 历史依据(保留):到过定价页的人上一步多半在项目页读到一半,所以页面先说"你刚才想读完的那一篇和后面的全部打开";
 * 2026-12-09 起页面中段放一段真内容样例。不写任何用户评价、人数、"加入 xx 位创始人"(没有就不编)。
 *
 * 2026-12-11 视觉改版(站长:"每一个权益都是文字,太单调";"文字略多";按钮"文字太多"):
 *   档位卡里的权益不再是一列带勾的句子,而是画出来的额度(PlanAllowance:Solar / Galaxy 字标 + 大数字 + 格子);
 *   "每一档都有"改成六块图标砖;三段 AI 说明各配一幅小图,每段只留一句;问答折叠起来(答案仍在 HTML 里)。
 *   细账留给对比表。
 */
const AI_BLOCKS = [
  { k: "ask", t: SITE.ai.askName, d: "Describe what you want. Get every idea that fits, not a top ten." },
  { k: "scout", t: SITE.ai.name, d: "Our own AI. It has read every breakdown and cites the ones it uses." },
  // ChatGPT 哪些套餐能加自定义连接器由 OpenAI 定(帮助中心只写了 Business / Enterprise / Edu),所以这里不打包票,细节在问答里
  // 2026-12-12 "Empower your AI":不说"接上了",说接上以后的结果 —— 有更多真材料可用,每个说法有出处
  { k: "connect", t: "Your own AI, empowered", d: "Claude or ChatGPT works from the whole library while you chat: more to build ideas on, a source for every claim. Standard and Pro." },
] as const;

/** 每一档都有的东西(档位之间只差 AI 的次数和连接器):一个图标、一个短标题、一行小字 */
const EVERY_PLAN: { icon: IconName; t: string; d: string }[] = [
  { icon: "library", t: "All {total} ideas", d: "Every section of every breakdown" },
  { icon: "playbook", t: "Founder playbooks", d: "First customers, first dollar, flywheel, silent stretch" },
  { icon: "card", t: "Quick-reference cards", d: "Channels, replication plan, risks, our verdict" },
  { icon: "filter", t: "Pain-point filters", d: "Evidence, revenue, effort, team, tool, country" },
  { icon: "build", t: `${SITE.buildsPerWeek} build specs a week`, d: "Paste-ready for Claude Code or Codex" },
  { icon: "mail", t: "The Drop", d: "A weekly email on the newest batch" },
];

const FAQ = [
  {
    q: "Which plan should I pick?",
    a: `Standard, for most people: it's the membership as we designed it, at $${PLANS.standard.priceMonthly} a month. Light ($${PLANS.light.priceMonthly}) is the same library with a small AI allowance, for people who would rather read the breakdowns themselves. Pro ($${PLANS.pro.priceMonthly}) is for people who use the AI every day and want the highest limits.`,
  },
  // 2026-12-12 站长点出的买单逻辑:就算我有 AI,它也不可能马上看完上千个视频。{videos} 是库里的来源视频数
  {
    q: "Why pay if I already have ChatGPT or Claude?",
    a: `Because the material isn't where your AI looks. It answers from what it was trained on and from the web pages its search returns. The cases here were said out loud, in ${SOURCE_KINDS}: {videos} videos so far, and no assistant watches those before it answers a question. On Standard, at $${PLANS.standard.priceMonthly} a month, your AI searches every one of the {total} breakdowns in seconds, so it has real cases to build ideas on, each with a figure, an evidence grade and a source you can open.`,
  },
  {
    q: "What do I get the moment I join?",
    a: "All {total} ideas open at once: every section of every breakdown, including the four founder playbooks, plus the quick-reference card on each. The filters, build specs, Ask the library and Scout switch on in the same second.",
  },
  {
    q: `What is ${SITE.ai.name}?`,
    a: `${SITE.ai.name} is ${SITE.ai.line}. It sits at the bottom of every page. Ask it anything about building a business and it answers from the cases, linking each one it used. ${SCOUT_MODELS.solar.name} is the fast model; ${SCOUT_MODELS.galaxy.name} is the deep read: more cases, the failures too, and a full analysis with a recommendation. It is on Standard and Pro.`,
  },
  {
    q: "How does connecting my own AI work?",
    a: "On Standard and Pro, your account page gives you one address. Add it as a custom connector in your AI app, sign in to ProvenStartups once and click Allow. From then on your AI can search the library and read full breakdowns whenever you ask it to, and you can disconnect it from your account at any time. Claude supports this on every Claude plan. ChatGPT supports it on the plans where OpenAI allows custom connectors, which it documents for Business, Enterprise and Edu workspaces.",
  },
  {
    q: "What happens when I use up my AI allowance?",
    a: "Ask the library resets every day and Scout resets every Monday (00:00 UTC). Reading the library, the filters and build specs are never metered. If you keep running out, you can move up a plan from your account in two clicks.",
  },
  {
    q: "Can I switch plans later?",
    a: "Yes, from your account. Moving up starts right away and you pay only the difference for the rest of the billing period. Moving down takes effect on your next billing date, and you keep the higher limits until then.",
  },
  {
    q: "Do I need an account first?",
    a: "No. Check out first. Afterwards you sign in with the email you paid with (we send a 6-digit code, there is no password) and everything opens right there. Close the tab by accident and it is still waiting the next time you sign in with that email.",
  },
  {
    q: "How do I cancel?",
    a: "One click in your account. No email, no retention flow. Access runs to the end of the period you paid for.",
  },
  {
    q: "What stays free?",
    a: `${SITE.guestVisibleCount} hand-picked ideas in full: every section, the founder playbooks and the quick-reference card. Every other idea: the opening story, plus the titles and opening lines of its founder playbooks. On all of them: the revenue figure and its evidence grade, every source link, and the exact quote behind each figure with a timestamp to the second it's said. Plus the blog.`,
  },
];

const loadSample = unstable_cache(
  async () => {
    const [row] = await db
      .select({ slug: projects.slug, name: projects.name, revenue: projects.revenue, deepDive: projects.deepDive })
      .from(projects)
      .where(and(eq(projects.slug, PRICING_SAMPLE_SLUG), eq(projects.published, true)))
      .limit(1);
    const section = (row?.deepDive ?? []).find((d) => d.num === "02" && d.content);
    if (!row || !section?.content) return null;
    return { slug: row.slug, name: row.name, revenue: row.revenue, num: section.num!, title: section.title ?? "", text: excerpt(section.content, 720) };
  },
  ["pricing-sample-v1", PRICING_SAMPLE_SLUG],
  { revalidate: 86400, tags: ["projects"] }
);

/** 截到 max 字以内的最后一个句号,不在半句话上断 */
function excerpt(text: string, max: number) {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

/** 档位卡上的一句话(其余的画在 PlanAllowance 里) */
const CARD_NOTE: Record<PlanId, string> = {
  light: "Read the library yourself.",
  standard: "Your own AI, empowered.",
  pro: "For people who live in AI.",
};

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ canceled?: string }>;
}) {
  const [[stats], viewer, sample, shelf, sp, src] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        verified: sql<number>`count(*) filter (where ${projects.evidence} like '✅%')::int`,
        month: sql<number>`count(*) filter (where ${projects.createdAt} > now() - interval '30 days')::int`,
      })
      .from(projects)
      .where(eq(projects.published, true)),
    getViewer(),
    loadSample(),
    loadOpenShelf(),
    searchParams,
    loadSourceFacts(),
  ]);
  const canceled = sp.canceled === "1";
  const isGuest = viewer.level === "guest";
  const total = stats?.total ?? 400;
  const verified = stats?.verified ?? 0;
  const month = stats?.month ?? 0;
  const isMember = viewer.level === "member";
  const current = planOf(viewer);
  const totalText = total.toLocaleString("en-US");
  const lockedCount = Math.max(0, total - shelf.open.length).toLocaleString("en-US");
  const videosText = src.videos > 0 ? src.videos.toLocaleString("en-US") : "these";
  const fill = (s: string) => s.replace("{total}", totalText).replace("{videos}", videosText);
  const [priceHead, priceTail] = priceLogic(src.videos, PLANS.standard.priceMonthly);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: `${SITE.name} membership`,
    description: SITE.membership.pitch,
    brand: { "@type": "Organization", name: SITE.name },
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: PLANS.light.priceMonthly.toFixed(2),
      highPrice: PLANS.pro.priceMonthly.toFixed(2),
      offerCount: PLAN_IDS.length,
      offers: PLAN_IDS.map((id) => ({
        "@type": "Offer",
        name: `${SITE.name} ${PLANS[id].name}`,
        price: PLANS[id].priceMonthly.toFixed(2),
        priceCurrency: "USD",
        url: `${SITE.url}/pricing`,
      })),
    },
  };

  // 对比表:行从 PLANS 现算,不另写一份数字
  const yes = "✓";
  const no = "—";
  const rows: CompareRow[] = [
    { group: "The library", label: "Every idea, every section", cells: { light: yes, standard: yes, pro: yes } },
    { label: "Founder playbooks and quick-reference cards", cells: { light: yes, standard: yes, pro: yes } },
    { label: "Pain-point filters", cells: { light: yes, standard: yes, pro: yes } },
    { label: "Build specs", cells: { light: `${SITE.buildsPerWeek} / week`, standard: `${SITE.buildsPerWeek} / week`, pro: `${SITE.buildsPerWeek} / week` } },
    { label: "The Drop, weekly", cells: { light: yes, standard: yes, pro: yes } },
    {
      group: "The AI",
      label: SITE.ai.askName,
      cells: { light: `${PLANS.light.askPerDay} / day`, standard: `${PLANS.standard.askPerDay} / day`, pro: `${PLANS.pro.askPerDay} / day` },
    },
    {
      label: SCOUT_MODELS.solar.label,
      model: "solar",
      cells: { light: `${PLANS.light.solarPerWeek} / week`, standard: `${PLANS.standard.solarPerWeek} / week`, pro: `${PLANS.pro.solarPerWeek} / week` },
    },
    {
      label: SCOUT_MODELS.galaxy.label,
      model: "galaxy",
      cells: {
        light: PLANS.light.galaxyPerWeek ? `${PLANS.light.galaxyPerWeek} / week` : no,
        standard: `${PLANS.standard.galaxyPerWeek} / week`,
        pro: `${PLANS.pro.galaxyPerWeek} / week`,
      },
    },
    {
      label: "Empower your own AI",
      cells: { light: PLANS.light.connector ? yes : no, standard: PLANS.standard.connector ? yes : no, pro: PLANS.pro.connector ? yes : no },
    },
    {
      label: "Full breakdowns your AI can read",
      cells: {
        light: no,
        standard: `${PLANS.standard.connectorReadsPerDay} / day`,
        pro: `${PLANS.pro.connectorReadsPerDay} / day`,
      },
    },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-8 sm:px-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* ═══════ 头部:一句话 + 标准价 ═══════ */}
      <div className="panel-club p-7 sm:p-12">
        <span className="badge-club">Membership</span>
        <h1 className="h-display mt-6 max-w-3xl text-t1">
          Every breakdown, and an AI that has read them all. <em>${SITE.priceMonthly} a month.</em>
        </h1>
        {/* 会员来这页多半是想管理订阅 —— 别再对他喊"入会" */}
        {isMember ? (
          <>
            <p className="mt-6 max-w-xl text-[1.02rem] leading-relaxed text-t2">
              You&apos;re in{current ? `, on ${current.name}` : ""}. All <span className="mono text-t1">{totalText}</span> ideas, every section, the filters,
              your build specs, {SITE.ai.askName} and {SITE.ai.name} are already open.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/projects" className="btn btn-club btn-lg">
                Browse ideas
              </Link>
              <Link href="/account#plan" className="btn btn-lg">
                Your plan
              </Link>
            </div>
          </>
        ) : (
          <>
            {canceled && (
              <p className="mt-5 inline-flex rounded-xl border border-line bg-white px-4 py-2.5 text-[0.86rem] text-t2">
                Checkout closed — nothing was charged.
              </p>
            )}
            <p className="mt-6 max-w-xl text-[1.02rem] leading-relaxed text-t2">
              {shelf.open.length} ideas are free. Membership opens the other <span className="mono text-t1">{lockedCount}</span>, with {SITE.ai.askName},{" "}
              {SITE.ai.name}, and a live link that empowers your own AI.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
              <Suspense
                fallback={
                  <span className="btn btn-club btn-lg opacity-60">
                    <JoinLabel />
                  </span>
                }
              >
                <GoProButton autostart onInk placement="pricing_hero" />
              </Suspense>
              <a href="#plans" className="btn btn-lg">
                Compare plans
              </a>
            </div>
            <p className="mt-4 max-w-2xl text-[0.8rem] leading-relaxed text-t3">
              {SITE.membership.guarantee}. Pay first, then sign in with that email: a 6-digit code, no password.
              {isGuest && (
                <>
                  {" "}
                  Already a member?{" "}
                  <Link href="/sign-in?redirect_url=%2Fprojects" className="link">
                    Sign in
                  </Link>
                  .
                </>
              )}
            </p>
          </>
        )}
        {/* 数字条:全是真数,从库里读 */}
        <div className="mt-10 grid overflow-hidden rounded-2xl border border-line bg-white sm:grid-cols-3">
          {[
            { v: totalText, l: "ideas, every one graded" },
            { v: verified.toLocaleString("en-US"), l: "with third-party data" },
            { v: month > 0 ? `+${month}` : "weekly", l: month > 0 ? "added in the last 30 days" : "new ideas land" },
          ].map((s) => (
            <div
              key={s.l}
              className="border-line px-5 py-4 sm:px-6 sm:py-5 [&:not(:first-child)]:border-t sm:[&:not(:first-child)]:border-t-0 sm:[&:not(:first-child)]:border-l"
            >
              <div className="serif grad text-[1.8rem] leading-none sm:text-[2.3rem]">{s.v}</div>
              <div className="label mt-2.5">{s.l}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ═══════ 买单逻辑:一句话 + 去 /connect 的入口 ═══════ */}
      {/* 2026-12-12 站长点出的想法:就算我有 AI,它也不可能马上看完上千个视频,不如 $10 赋能它。视频数从库里取 */}
      <div className="panel mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-6 sm:px-8">
        <div className="flex min-w-0 items-center gap-4">
          <span className="feat-ico">
            <Icon name="bolt" className="h-[1.15rem] w-[1.15rem]" />
          </span>
          <p className="h-sec min-w-0 text-[1.1rem] sm:text-[1.25rem]">
            {priceHead} <em>{priceTail}</em>
          </p>
        </div>
        <Link href={current?.connector ? "/account#connect" : "/connect"} className="btn shrink-0" data-track="connect_click" data-track-placement="pricing_band">
          {EMPOWER_CTA} →
        </Link>
      </div>

      {/* ═══════ 三档 ═══════ */}
      <section id="plans" className="mt-10 scroll-mt-20" aria-labelledby="plans-title">
        <div className="px-1">
          <span className="label">The plans</span>
          <h2 id="plans-title" className="h-sec mt-2 text-[1.6rem]">
            Same library. <em>Three sizes of AI.</em>
          </h2>
        </div>

        {/* 手机上标准档排第一;大屏居中并抬高一点 */}
        <div className="mt-6 grid items-start gap-4 lg:grid-cols-3">
          {PLAN_IDS.map((id) => {
            const p = PLANS[id];
            const featured = id === "standard";
            return (
              <div
                key={id}
                className={`${featured ? "panel-club order-first lg:order-none lg:-mt-3" : "panel"} flex flex-col p-6 sm:p-7`}
                data-plan={id}
              >
                <div className="flex min-h-[23px] items-center justify-between gap-2.5">
                  <h3 className="text-[1.05rem] font-semibold tracking-[-0.01em] text-t1">{p.name}</h3>
                  {featured && <span className="badge-club">The membership</span>}
                  {current?.id === id && !featured && <span className="chip chip-brand">Your plan</span>}
                </div>
                <div className="mt-4 flex items-end gap-1.5">
                  <span className={`serif text-[3.2rem] leading-[0.9] ${featured ? "grad" : "text-t1"}`}>${p.priceMonthly}</span>
                  <span className="pb-1 text-[0.9rem] text-t3">/mo</span>
                </div>
                <p className="mt-3 text-[0.88rem] text-t2">{CARD_NOTE[id]}</p>
                <PlanAllowance plan={p} total={totalText} className="mt-5" />
                <div className="mt-6">
                  <Suspense fallback={<span className="btn btn-block opacity-60">{p.name}</span>}>
                    <PlanButton tier={id} current={current?.id ?? null} placement={`pricing_card_${id}`} primary={featured} large block />
                  </Suspense>
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-4 px-1 text-[0.8rem] text-t3">{SITE.membership.guarantee}. Switch plans any time. USD, billed monthly.</p>
      </section>

      {/* ═══════ 每一档都有 ═══════ */}
      <section className="panel mt-4 p-6 sm:p-8" aria-labelledby="every-plan">
        <span className="label">On every plan</span>
        <h2 id="every-plan" className="h-sec mt-2 text-[1.35rem]">
          The whole library, opened
        </h2>
        <div className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {EVERY_PLAN.map((f) => (
            <Feat key={f.t} icon={f.icon} t={fill(f.t)} d={f.d} />
          ))}
        </div>
      </section>

      {/* ═══════ AI 三件事:每段一幅小图 + 一句话 ═══════ */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {AI_BLOCKS.map((b) => (
          <div key={b.k} className="panel flex flex-col p-6">
            <div className="flex h-[92px] items-center justify-center rounded-2xl bg-sheet-2 px-4" aria-hidden="true">
              {b.k === "ask" && (
                <div className="ask-field min-h-0! w-full max-w-[15rem] py-1.5! pl-3.5! text-[0.78rem] text-t3">
                  <Icon name="ask" className="h-4 w-4 text-brand" />
                  <span className="truncate">solo, under $500 to start…</span>
                </div>
              )}
              {b.k === "scout" && (
                <div className="flex flex-col items-center gap-2.5">
                  <span className="scout-orb" data-size="lg" />
                  <span className="flex items-center gap-3 text-[0.82rem]">
                    <ModelMark model="solar" />
                    <ModelMark model="galaxy" />
                  </span>
                </div>
              )}
              {b.k === "connect" && (
                <div className="flex items-center gap-2">
                  <span className="app-tag">Claude</span>
                  <span className="app-tag">ChatGPT</span>
                  <span className="flex items-center gap-1 text-brand">
                    <i className="block h-px w-4 bg-brand/50" />
                    <Icon name="bolt" className="h-4 w-4" />
                    <i className="block h-px w-4 bg-brand/50" />
                  </span>
                  <span className="scout-orb" />
                </div>
              )}
            </div>
            <h2 className="h-sec mt-5 text-[1.2rem]">{b.t}</h2>
            <p className="mt-2 text-[0.86rem] leading-relaxed text-t2">{b.d}</p>
          </div>
        ))}
      </div>

      {/* ═══════ 对比表 ═══════ */}
      <section className="panel mt-4 overflow-hidden" aria-labelledby="compare">
        <div className="border-b border-line px-5 py-5 sm:px-8">
          <h2 id="compare" className="h-sec text-[1.35rem]">
            Side by side
          </h2>
        </div>
        <div className="scroll-x">
          {/* 固定列宽 + 窄屏收紧留白:375px 下三档也要一屏看全,不让人横向滑才能看到 Pro */}
          <table className="w-full table-fixed border-collapse text-[0.8rem] sm:text-[0.84rem]">
            <thead>
              <tr className="text-left">
                <th className="w-[37%] px-5 py-3.5 font-normal text-t3 sm:w-[40%] sm:px-8"> </th>
                {PLAN_IDS.map((id) => (
                  <th key={id} className={`px-1 py-3.5 text-center font-semibold sm:px-3 ${id === "standard" ? "bg-brand-soft/60 text-brand" : "text-t1"}`}>
                    {PLANS[id].name}
                    <span className="mono block text-[0.72rem] font-normal text-t3">${PLANS[id].priceMonthly}/mo</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <FragmentRow key={r.label} row={r} />
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line bg-sheet-2 px-5 py-3.5 text-[0.76rem] leading-relaxed text-t3 sm:px-8">
          {SITE.ai.askName} resets daily, {SITE.ai.name} every Monday (00:00 UTC). One {SITE.ai.name}{" "}message is one question and its answer.
        </p>
      </section>

      {/* ═══════ 样例:会员读到的东西长什么样 ═══════ */}
      {!isMember && sample && (
        <section className="panel mt-4 overflow-hidden" aria-labelledby="pricing-sample">
          <div className="border-b border-line px-6 py-5 sm:px-8">
            <span className="label">What members read, on every idea</span>
            <h2 id="pricing-sample" className="h-sec mt-2 text-[1.35rem]">
              A founder playbook, unedited: <span className="text-brand">{sample.name}</span>
              {amountOf(sample.revenue) && <span className="mono money ml-2 text-[1rem]">{amountOf(sample.revenue)}</span>}
            </h2>
          </div>
          <div className="relative px-6 pt-6 sm:px-8">
            <h3 className="flex items-baseline gap-3">
              <span className="serif text-[1.5rem] leading-none text-brand/30">{sample.num}</span>
              <span className="h-sec text-[1.15rem]">{sample.title}</span>
            </h3>
            <p className="mt-3 max-h-[13.5rem] overflow-hidden text-[0.93rem] leading-[1.75] text-t2">{sample.text}</p>
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-white to-transparent" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-sheet-2 px-6 py-4 sm:px-8">
            <p className="text-[0.84rem] text-t3">
              This one is free to read in full. On the other {lockedCount} ideas, sections like this are for members.
            </p>
            <Link href={`/projects/${sample.slug}#section-${sample.num}`} className="btn btn-sm" data-track="pricing_sample_click">
              Read the whole breakdown →
            </Link>
          </div>
        </section>
      )}

      {/* ═══════ 不付费能看什么 ═══════ */}
      {!isMember && (
        <div className="panel mt-4 grid gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <span className="label">Reading, free</span>
            <div className="serif mt-3 text-[2.6rem] leading-none">$0</div>
            <p className="mt-3 text-[0.86rem] text-t3">No account needed to read.</p>
            <Link
              href={isGuest ? "/sign-in?redirect_url=%2Fprojects" : "/projects"}
              className="btn mt-6"
              data-track={isGuest ? "weekly_drop_click" : undefined}
              data-track-placement="pricing_free_card"
            >
              {isGuest ? "Sign up free" : "Browse ideas"}
            </Link>
          </div>
          <div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Feat icon="read" t={`${shelf.open.length} ideas in full`} d="Every section, founder playbooks included" />
              <Feat icon="card" t="Every revenue figure" d="Evidence grade, source and exact quote" />
              <Feat icon="chat" t="Every opening story" d="Plus the first lines of each playbook" />
              <Feat icon="filter" t="5 saved filters" d="With a free account" />
            </div>
            {shelf.open.length > 0 && (
              <div className="mt-6">
                <span className="label">Start with one, free</span>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {shelf.open.slice(0, 6).map((o) => (
                    <Link
                      key={o.slug}
                      href={`/projects/${o.slug}`}
                      className="chip chip-wrap hover:border-line-2 hover:text-t1"
                      data-track="open_pick_click"
                      data-track-from="pricing"
                    >
                      {o.name}
                    </Link>
                  ))}
                  <Link href="/projects" className="chip text-t3 hover:text-t1">
                    +{Math.max(0, shelf.open.length - 6)} more
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════ FAQ:折叠,点开才见答案(答案在 HTML 里,搜索引擎和 AI 照读) ═══════ */}
      <section className="panel mt-4 px-6 py-3 sm:px-8" aria-labelledby="pricing-faq">
        <h2 id="pricing-faq" className="sr-only">
          Questions
        </h2>
        {FAQ.map((f, i) => (
          <details key={f.q} className="faq" open={i === 0}>
            <summary>{f.q}</summary>
            <p>{fill(f.a)}</p>
          </details>
        ))}
      </section>
      <p className="mono mt-6 px-1 text-[0.72rem] text-t3">Payments run on Stripe — we never see your card.</p>
    </div>
  );
}

type CompareRow = { label: string; cells: Record<PlanId, string>; group?: string; model?: "solar" | "galaxy" };

function FragmentRow({ row }: { row: CompareRow }) {
  return (
    <>
      {row.group && (
        <tr>
          <td colSpan={4} className="border-t border-line bg-sheet-2 px-5 py-2 sm:px-8">
            <span className="label">{row.group}</span>
          </td>
        </tr>
      )}
      <tr className="border-t border-line">
        <td className="py-3 pl-5 pr-1 text-t2 sm:px-8">
          {row.model ? (
            <span className="inline-flex flex-wrap items-center gap-x-1.5">
              <span>{SITE.ai.name}</span>
              <ModelMark model={row.model} glyph={false} className="text-[0.86rem]" />
            </span>
          ) : (
            row.label
          )}
        </td>
        {PLAN_IDS.map((id) => {
          const v = row.cells[id];
          const mark = v === "✓" || v === "—";
          return (
            <td
              key={id}
              className={`whitespace-nowrap px-1 py-3 text-center sm:px-3 ${id === "standard" ? "bg-brand-soft/40" : ""} ${v === "—" ? "text-t4" : v === "✓" ? "text-brand" : "mono text-[0.72rem] text-t1 sm:text-[0.8rem]"} ${mark ? "text-[0.9rem]" : ""}`}
            >
              {/* "10 / week":斜杠两侧的空隙只在宽屏留,窄屏贴紧才放得下三列 */}
              {mark || !v.includes(" / ") ? (
                v
              ) : (
                <>
                  {v.split(" / ")[0]}
                  <span className="sm:mx-[0.5em]">/</span>
                  {v.split(" / ")[1]}
                </>
              )}
            </td>
          );
        })}
      </tr>
    </>
  );
}
