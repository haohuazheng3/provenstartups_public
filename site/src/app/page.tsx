import JoinLabel from "@/components/JoinLabel";
import Link from "@/components/HoverLink";
import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { db, projects } from "@/db";
import { asc, eq, sql } from "drizzle-orm";
import ProjectRow from "@/components/ProjectRow";
import AiChatDemo from "@/components/AiChatDemo";
import Feat from "@/components/Feat";
import Icon from "@/components/Icon";
import PlanAllowance from "@/components/PlanAllowance";
import { SITE, SOCIAL } from "@/lib/site";
import { countCountries } from "@/lib/country";
import FilterPanel from "@/components/FilterPanel";
import { getViewer, planOf } from "@/lib/viewer";
import { recentAsks } from "@/lib/ai/ask";
import { quotaSnapshot } from "@/lib/ai/usage";
import { PLANS } from "@/lib/plans";
import { homeDescription, loadLibraryFacts, loadSourceFacts } from "@/lib/library-facts";
import { EMPOWER_CTA, priceLogic } from "@/lib/positioning";
import { loadDemoCases } from "@/lib/demo-cases";
import SourceReach from "@/components/SourceReach";
import EmpowerGains from "@/components/EmpowerGains";
import ScoutLauncher from "@/components/scout/ScoutLauncher";
import { SCOUT_STARTERS } from "@/components/scout/starters";
import { isOpenIdea, loadFilterRows } from "@/lib/filter-rows";
import { filterCounts } from "@/lib/filters";

// 同 /projects:根 layout 的 Header 读 auth,整站动态,revalidate 不生效。
// 首页每次要跑两条查询(12 行 + 一条全表聚合),交给下面的跨请求缓存兜住。
export const revalidate = 300;

/** 首屏数据与访客身份无关。 */
const loadHome = unstable_cache(
  async () => {
    const [top, stats, latest] = await Promise.all([
      db
        .select({
          slug: projects.slug,
          rank: projects.rank,
          tier: projects.tier,
          category: projects.category,
          timing: projects.timing,
          evidence: projects.evidence,
          name: projects.name,
          tagline: projects.tagline,
          revenue: projects.revenue,
          team: projects.team,
          region: projects.region,
          difficultyDots: projects.difficultyDots,
          oneLiner: projects.oneLiner,
          potentialStars: projects.potentialStars,
          memberOnly: projects.memberOnly,
        })
        .from(projects)
        .where(eq(projects.published, true))
        .orderBy(asc(projects.rank))
        .limit(12),
      db
        .select({
          total: sql<number>`count(*)::int`,
          memberOnly: sql<number>`count(*) filter (where ${projects.memberOnly} = true)::int`,
          hard: sql<number>`count(*) filter (where ${projects.evidence} like '✅%')::int`,
          founder: sql<number>`count(*) filter (where ${projects.evidence} like '🗣%')::int`,
          regions: sql<string[]>`coalesce(array_agg(distinct ${projects.region}) filter (where ${projects.region} is not null), '{}')`,
          week: sql<number>`count(*) filter (where ${projects.createdAt} > now() - interval '7 days')::int`,
          month: sql<number>`count(*) filter (where ${projects.createdAt} > now() - interval '30 days')::int`,
        })
        .from(projects)
        .where(eq(projects.published, true)),
      db
        .select({ slug: projects.slug, name: projects.name, revenue: projects.revenue, evidence: projects.evidence, createdAt: projects.createdAt })
        .from(projects)
        .where(eq(projects.published, true))
        .orderBy(sql`${projects.createdAt} desc, ${projects.rank} desc`)
        .limit(6),
    ]);
    return { rows: top, stats, latest };
  },
  ["home-data-v2"],
  { revalidate: 86400, tags: ["projects"] }
);

// 首页此前没有自己的 metadata,继承 layout 时不带 canonical —— 带参数的 URL
// (utm、?ref=)会被当成独立页面。
// 2026-12-12:描述写"产品事实"(案例数、证据分布、起步价),数字从库里实时取 —— GPT 读首页时曾把案例数报成旧的 1,452。
export async function generateMetadata(): Promise<Metadata> {
  const [facts, src] = await Promise.all([loadLibraryFacts(), loadSourceFacts()]);
  const description = homeDescription(facts, src);
  return {
    alternates: { canonical: "/" },
    description,
    openGraph: { description },
    twitter: { description },
  };
}

/** 首页的 Organization + WebSite。其他页有各自的 schema,唯独首页此前是空的。 */
const HOME_SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE.url}/#organization`,
      name: SITE.name,
      url: SITE.url,
      logo: `${SITE.url}/icon.svg`,
      description: SITE.description,
      email: SITE.contactEmail,
      // 与 /about 的 Organization 保持同一份 sameAs(来自 lib/site.ts 的 SOCIAL)
      sameAs: SOCIAL.map((s) => s.url),
    },
    {
      "@type": "WebSite",
      "@id": `${SITE.url}/#website`,
      url: SITE.url,
      name: SITE.name,
      description: SITE.description,
      publisher: { "@id": `${SITE.url}/#organization` },
    },
  ],
};

const METHOD = [
  {
    n: "01",
    t: "Go where it's said",
    d: "Founder interviews, podcasts, creator breakdowns. Full transcripts, not skims.",
  },
  {
    n: "02",
    t: "Grade the evidence",
    d: "Every figure gets a source class. Cases whose numbers contradict themselves get cut.",
  },
  {
    n: "03",
    t: "Reduce to a playbook",
    d: "Difficulty scores, acquisition channels, and build prompts you paste into Claude Code.",
  },
];

const LEGEND = [
  { cls: "ev-hard", label: "Third-party data" },
  { cls: "ev-founder", label: "Founder-reported" },
  { cls: "ev-creator", label: "Creator-relayed" },
  { cls: "ev-unproven", label: "Unproven" },
];

export default async function Home() {
  const [home, viewer, allRows, src, demo] = await Promise.all([loadHome(), getViewer(), loadFilterRows(), loadSourceFacts(), loadDemoCases()]);
  const { rows, latest } = home;
  const [stats] = home.stats;
  const counts = filterCounts(allRows);

  const total = stats?.total ?? 260;
  const countries = countCountries(stats?.regions ?? []);

  // 问库的输入框在筛选模块最上面:会员要带上今天的余量和最近问过的问题
  const plan = planOf(viewer);
  const memberId = viewer.level === "member" && plan ? viewer.clerkUserId : null;
  const [quota, askRecent] = memberId ? await Promise.all([quotaSnapshot(memberId, plan!), recentAsks(memberId)]) : [null, []];
  const askQuota = quota ? { remaining: quota.ask.remaining, limit: quota.ask.limit } : null;
  // "赋能你的 AI":有连接器的会员直接去账户页的设置;其余人去 /connect(讲清楚为什么、怎么连、哪一档有)
  const connectHref = plan?.connector ? "/account#connect" : "/connect";
  // 账本条:案例数、来源视频数、带第三方数据的、国家数(映射到的国家不足 5 个时换成"创始人自述"数)
  const ledger = [
    { v: total, l: "ideas indexed", c: "grad" },
    ...(src.videos > 0 ? [{ v: src.videos, l: "source videos", c: "text-t1" }] : []),
    { v: stats?.hard ?? 0, l: "with third-party data", c: "money" },
    countries >= 5 ? { v: countries, l: "countries mapped", c: "text-t1" } : { v: stats?.founder ?? 0, l: "founder-reported", c: "text-t1" },
  ];
  const [priceHead, priceTail] = priceLogic(src.videos, SITE.priceMonthly, true);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(HOME_SCHEMA) }}
      />

      {/* ═══════ Hero:赋能你的 AI ═══════ */}
      {/* 2026-12-11 站长定的切入点:人们本来就会问 AI"做什么项目",通用 AI 只有通用答案;我们的库能让它答出带真数字的东西。
          所以首屏的主张从"按收据排名的点子库"改成"给你的 AI 这个库",右侧是接上以后的样子。
          2026-12-12:主按钮从 "Connect your AI" 换成 "Empower your AI"(站长定);副文案加上壁垒 ——
          真数字是在访谈、播客里"说"出来的,AI 联网搜索不看视频,我们看完了(视频数从库里取)。
          "startup ideas"和"receipts"两个词留在 H1 里:这页的搜索流量靠它们。 */}
      <section className="grid gap-10 pt-12 pb-6 sm:pt-16 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-12 lg:pt-20">
        <div className="rise min-w-0">
          {/* 眉题位置放一颗"正在更新"的药丸:数字是库里真实的 7 天新增(2026-12-12 站长定,原来是 30 天);这一周没有新增就退回品牌句 */}
          {(stats?.week ?? 0) > 0 ? (
            <span className="chip chip-live">
              <span className="pulse-dot" aria-hidden />
              <span>
                <span className="font-semibold text-brand">{(stats?.week ?? 0).toLocaleString("en-US")}</span> new
                ideas in the last 7 days
              </span>
            </span>
          ) : (
            <span className="label">Graded, not hyped</span>
          )}
          {/* "全部 N 个都在赚钱" 是句谎 —— 有一批条目的字幕里就写着从没上线。所以只说"带着收据":每个数字都标了出处和证据等级(包括"未证实")。 */}
          <h1 className="h-display mt-5 max-w-2xl">
            Give your AI {total.toLocaleString("en-US")} startup ideas, <em>with the receipts.</em>
          </h1>
          <p className="prose-body mt-6 max-w-lg text-[1.05rem]">
            Ask any AI what to build and you get the list everyone gets. The real numbers are said out loud, in founder interviews and
            podcasts that AI search doesn&apos;t watch. We&apos;ve worked through{" "}
            {src.videos > 0 ? `${src.videos.toLocaleString("en-US")} videos` : "them"} so yours can build on real cases, with a source
            behind every number.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href={connectHref} className="btn btn-primary btn-lg" data-track="connect_click" data-track-placement="home_hero">
              <Icon name="bolt" className="h-[1.05rem] w-[1.05rem]" strokeWidth={2} />
              {EMPOWER_CTA}
            </Link>
            <Link href="/projects" className="btn btn-lg">
              Browse ideas
            </Link>
          </div>
          <div className="mt-7 flex flex-wrap items-center gap-2 text-[0.76rem] text-t3">
            <span>Works with</span>
            <span className="app-tag" data-soft="true">
              Claude
            </span>
            <span className="app-tag" data-soft="true">
              ChatGPT
            </span>
            <span>and our own {SITE.ai.name}, built in</span>
          </div>
        </div>

        {/* min-w-0:grid 子项默认 min-width:auto,窄屏上会被里面的长词撑宽 */}
        <div className="rise rise-2 min-w-0">
          {/* 示意里的三个案例是挑过的(lib/site.ts 的 DEMO_PICKS):都能整篇免费读,都带"在视频第几分几秒说的"时间点 */}
          <AiChatDemo rows={demo.rows} total={total} videos={src.videos} said={demo.said} />
        </div>
      </section>

      {/* ═══════ 账本条:全是库里的真数 ═══════ */}
      {/* "mapped" 不能省 —— 只有一部分条目的字幕点明了产地,光写 "countries" 会读成"总共只覆盖这么多国家" */}
      {/* 分隔线用 gap 露底做,不用 divide-x —— 2×2 换行时第二行头一格会挂一道悬空的线 */}
      {/* 2026-12-12:第二格放"来源视频数"(壁垒:这些案例是从多少个访谈 / 播客 / 拆解视频里来的),见上面的 ledger */}
      <section className="pt-6 sm:pt-8">
        <div className={`panel grid gap-px overflow-hidden bg-line! ${ledger.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
          {ledger.map((s) => (
            <div key={s.l} className="bg-sheet px-5 py-5 sm:px-6 sm:py-6">
              <div className={`serif text-[2.1rem] leading-none sm:text-[2.5rem] ${s.c}`}>
                {s.v.toLocaleString("en-US")}
              </div>
              <div className="label mt-2.5">{s.l}</div>
            </div>
          ))}
        </div>
        {/* 统计条下面就是筛选:访客用得最多的是"已验证",其次层级、窗口期 —— 陈列给所有人,会员才能用 */}
        <div className="mt-4">
          <FilterPanel base="/projects" filters={{}} isMember={viewer.level === "member"} counts={counts} total={total} askQuota={askQuota} askRecent={askRecent} compact />
        </div>
      </section>

      {/* ═══════ 数据表 ═══════ */}
      <section className="pt-14 sm:pt-16">
        <div className="flex flex-wrap items-end justify-between gap-3 pb-4">
          <div>
            <span className="label">Highest signal</span>
            <h2 className="h-sec mt-2">Tier 1 — lowest barrier, cleanest evidence</h2>
          </div>
          <Link href="/projects" className="btn btn-sm">
            All {total.toLocaleString("en-US")} ideas →
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pb-4">
          {LEGEND.map((l) => (
            <span key={l.label} className="flex shrink-0 items-center gap-1.5 text-[0.72rem] text-t3">
              <span className={`ev ${l.cls}`} />
              {l.label}
            </span>
          ))}
        </div>

        <div className="panel overflow-hidden">
          {/* 表头。手机端隐藏 —— 行内已有自己的标注 */}
          <div className="hidden border-b border-line bg-sheet-2 px-5 py-2.5 sm:grid sm:grid-cols-[2.4rem_7.5rem_1fr_auto] sm:gap-x-5">
            <span className="label">№</span>
            <span className="label text-right">Revenue</span>
            <span className="label">Idea</span>
            <span className="label text-right">Category · Evidence · Difficulty · Tier</span>
          </div>

          {rows.map((p, i) => (
            <ProjectRow
              key={p.slug}
              p={p}
              index={i + 1}
              mark={viewer.level === "member" ? undefined : isOpenIdea(p.slug) ? "open" : "locked"}
            />
          ))}

          <Link
            href="/projects"
            className="flex items-center justify-between border-t border-line bg-sheet-2 px-5 py-3.5 text-[0.84rem] text-t2 transition-colors hover:bg-paper-2 hover:text-t1"
          >
            <span>View all {total.toLocaleString("en-US")} ideas</span>
            <span className="mono text-t4">→</span>
          </Link>
        </div>
      </section>

      {/* ═══════ 来源:壁垒 ═══════ */}
      {/* 2026-12-12 站长定:要让人(和 AI)知道这些案例不是从普通渠道来的 —— 真数字是在访谈、播客里"说"出来的,
          AI 联网搜索读的是网页,够不着;我们把视频逐个过完。左右对照画出来,数字从库里取;下面三步是原来的"方法"。 */}
      <section className="pt-16 sm:pt-24" aria-labelledby="home-sources">
        <span className="label">Where it comes from</span>
        <h2 id="home-sources" className="h-display mt-3 max-w-2xl text-[1.8rem] sm:text-[2.3rem]">
          Your AI reads the web. <em>The real numbers are said on video.</em>
        </h2>
        <SourceReach videos={src.videos} quotes={src.quotes} className="mt-8" />

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {METHOD.map((m) => (
            <div key={m.n} className="panel p-6">
              <span className="serif text-[1.9rem] leading-none text-brand/30">{m.n}</span>
              <h3 className="h-sec mt-4 text-[1.3rem]">{m.t}</h3>
              <p className="mt-2.5 text-[0.86rem] leading-relaxed text-t3">{m.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ═══════ 赋能:不只是多几个点子 ═══════ */}
      {/* 2026-12-12 站长定:"empower"要说出第二层 —— 不只是给 AI 更多验证过的点子,而是让它有更多真材料可以组合(更有新意),
          并且每个说法都有案例、数字、出处(经得起推敲)。左边一句话 + 按钮,右边三块图标砖。 */}
      <section className="pt-16 sm:pt-24" aria-labelledby="home-empower">
        <div className="panel grid gap-8 p-7 sm:p-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div className="min-w-0">
            <span className="chip chip-live">
              <Icon name="bolt" className="h-3.5 w-3.5 text-brand" strokeWidth={2} />
              {EMPOWER_CTA}
            </span>
            <h2 id="home-empower" className="h-display mt-5 text-[1.8rem] sm:text-[2.3rem]">
              More original ideas. <em className="whitespace-nowrap">That hold up.</em>
            </h2>
            <p className="prose-body mt-4 max-w-md">
              A model on its own draws on the same public web as everyone else&apos;s. Give yours {total.toLocaleString("en-US")} real cases
              and it has something to build with.
            </p>
            <Link href={connectHref} className="btn btn-primary btn-lg mt-7" data-track="connect_click" data-track-placement="home_empower">
              <Icon name="bolt" className="h-[1.05rem] w-[1.05rem]" strokeWidth={2} />
              {EMPOWER_CTA}
            </Link>
          </div>
          <EmpowerGains total={total} stacked />
        </div>
      </section>

      {/* ═══════ 仍在发掘 ═══════ */}
      {/* 只显示真实的 created_at 计数。没有新增的周就说"下一批在路上",绝不编一个数。 */}
      <section className="pt-16 sm:pt-24">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="label">Still digging</span>
            <h2 className="h-display mt-3 max-w-lg text-[1.8rem] sm:text-[2.3rem]">
              The index grows <em>every week.</em>
            </h2>
          </div>
          <div className="flex gap-6 text-[0.8rem] text-t3">
            <span><span className="mono text-t1">{stats?.week ?? 0}</span> added this week</span>
            <span><span className="mono text-t1">{stats?.month ?? 0}</span> in 30 days</span>
          </div>
        </div>
        <p className="prose-body mt-5 max-w-xl">
          We work through founder interviews, podcasts and creator breakdowns continuously, in weekly batches, aiming at 100–200 new graded ideas a week. Browse the latest additions here; email alerts are not active yet.
        </p>
        <div className="panel mt-7 overflow-hidden">
          {latest.map((p) => (
            <Link key={p.slug} href={`/projects/${p.slug}`} className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5 text-[0.88rem] last:border-b-0 hover:bg-sheet-2">
              <span className="min-w-0 truncate">
                <span className="mono mr-3 text-[0.72rem] text-t4">{new Date(p.createdAt).toISOString().slice(0, 10)}</span>
                <span className="font-medium text-t1">{p.name}</span>
              </span>
              <span className="mono money shrink-0 text-[0.82rem]">{p.revenue ? p.revenue.split("·")[0].trim().slice(0, 22) : ""}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* ═══════ Scout:站内自己的 AI ═══════ */}
      {/* 2026-12-11 站长定:不说它是"出新点子的",只说它是什么 —— 以全部拆解为知识库的专属 AI —— 用法让人自己探索。
          六张卡各是一种用法,点了把问题填进底部的悬浮条(不直接发,人可以先改)。 */}
      <section className="pt-16 sm:pt-24">
        <span className="label">Meet {SITE.ai.name}</span>
        <h2 className="h-display mt-3 max-w-2xl text-[1.8rem] sm:text-[2.3rem]">
          An AI that has read <em>every breakdown.</em>
        </h2>
        <p className="prose-body mt-5 max-w-2xl">
          {SITE.ai.name} is {SITE.ai.line}: all {total.toLocaleString("en-US")} cases, with their numbers, playbooks and risks. It lives in the bar at
          the bottom of every page and cites the breakdowns it used, so you can check every claim. Use it however you think.
        </p>
        <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SCOUT_STARTERS.map((s) => (
            <ScoutLauncher key={s.label} text={s.text} placement={`home_${s.label.toLowerCase()}`} className="scout-starter bg-sheet!">
              <span className="label text-brand">{s.label}</span>
              <span className="mt-1.5 block text-[0.86rem] leading-snug text-t2">{s.text}</span>
            </ScoutLauncher>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <ScoutLauncher placement="home_open" className="btn btn-primary">
            Ask {SITE.ai.name}
          </ScoutLauncher>
          <Link href={connectHref} className="btn" data-track="connect_click" data-track-placement="home_scout">
            <Icon name="bolt" />
            Or empower your own AI
          </Link>
        </div>
      </section>

      {/* ═══════ 会员 ═══════ */}
      {/* 2026-12-11 站长嫌字多:两张卡以前各是一长串带勾的句子,现在左边三块图标砖,右边直接画出标准档的 AI 额度 */}
      {/* 2026-12-12 标题换成买单逻辑(站长原话的意思:就算我有 AI,它也不可能马上看完上千个视频,不如 $10 赋能它):
          视频数从库里取,价格是标准档 */}
      <section className="pt-16 sm:pt-24">
        <span className="badge-club">Membership</span>
        <h2 className="h-display mt-5 max-w-3xl text-[1.8rem] sm:text-[2.3rem]">
          {priceHead} <em>{priceTail}</em>
        </h2>
        <div className="mt-8 grid gap-4 lg:grid-cols-[1fr_1.15fr]">
          <div className="panel flex flex-col p-7">
            <div className="flex items-baseline gap-2.5">
              <span className="serif text-[2.6rem] leading-none">$0</span>
              <span className="text-[0.82rem] text-t3">no account needed</span>
            </div>
            <div className="mt-7 grid gap-5">
              <Feat icon="read" t={`${SITE.guestVisibleCount} ideas in full`} d="Every section, founder playbooks included" />
              <Feat icon="card" t="Every revenue figure" d="With its source and the exact quote behind it" />
              <Feat icon="filter" t="5 saved filters" d="With a free account" />
            </div>
            <Link href="/sign-in?redirect_url=%2Fprojects" className="btn mt-auto self-start" data-track="weekly_drop_click" data-track-placement="home_free_card">
              Sign up free
            </Link>
          </div>
          <div className="panel-club flex flex-col p-7">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <span className="serif grad text-[2.6rem] leading-none">${SITE.priceMonthly}</span>
                <span className="text-[0.82rem] text-t2">/mo</span>
              </div>
              <span className="badge-club">Standard</span>
            </div>
            <PlanAllowance plan={PLANS.standard} total={total.toLocaleString("en-US")} className="mt-6" />
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
              <Link href="/pricing" className="btn btn-club btn-lg" data-track="join_click" data-track-placement="home_club_card">
                <JoinLabel />
              </Link>
              {/* 标准价之外还有两档:只读库的 $5、重度用 AI 的 $20。细节在定价页 */}
              <Link href="/pricing#plans" className="link text-[0.8rem]" data-track="pricing_nav_click" data-track-placement="home_plans_note">
                Light ${PLANS.light.priceMonthly} · Pro ${PLANS.pro.priceMonthly}
              </Link>
              <span className="text-[0.78rem] text-t3">{SITE.membership.guarantee}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
