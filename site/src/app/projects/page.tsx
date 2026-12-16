import JoinLabel from "@/components/JoinLabel";
import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { Fragment, Suspense } from "react";
import { isOpenIdea, loadFilterRows } from "@/lib/filter-rows";

import ProjectRow, { type RowProject } from "@/components/ProjectRow";
import { getViewer, planOf } from "@/lib/viewer";
import { loadAsk, recentAsks } from "@/lib/ai/ask";
import { quotaSnapshot } from "@/lib/ai/usage";
import FilterPanel from "@/components/FilterPanel";
import SaveFilterButton from "@/components/SaveFilterButton";
import SavedFilterAutoSave from "@/components/SavedFilterAutoSave";
import { readFilters, applyFilters, countActive, filterCounts } from "@/lib/filters";
import {
  STRIP_EVIDENCE,
  STRIP_TIERS,
  STRIP_TIMING,
  applyStripFilters,
  describeFilterQuery,
  normalizeFilterQuery,
} from "@/lib/list-filters";
import { SITE } from "@/lib/site";
import { directoryDescription, loadLibraryFacts } from "@/lib/library-facts";
import Icon from "@/components/Icon";
import { EMPOWER_CTA } from "@/lib/positioning";

// 描述里的案例数、证据分布、起步价从库里实时取(lib/library-facts.ts),不手写
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Startup Ideas With Revenue Evidence",
    description: directoryDescription(await loadLibraryFacts()),
    alternates: { canonical: "/projects" },
  };
}

// 根 layout 的 Header 读 auth,所以每个路由都是动态渲染 —— revalidate 在这里
// 不生效(实测 x-vercel-cache 恒为 MISS)。真正省数据库的是下面 loadRows 的
// 跨请求缓存:这一页每次要拉全部 406 行(约 67KB),而爬虫会反复来。
export const revalidate = 300;

/** 列表数据与访客身份无关,按 slug 之外的东西不变,可以放心跨请求缓存。 */
const loadRows = loadFilterRows;

// 免费筛选条的取值与判定在 lib/list-filters.ts —— "保存筛选"和每周匹配邮件用的是同一套
const TIERS = STRIP_TIERS;
const EVIDENCE = STRIP_EVIDENCE;
const TIMING = STRIP_TIMING;

const COLLECTIONS = {
  "claude-code-guide": {
    title: "Claude Code revenue cases",
    description:
      "The nine cases compared in our Claude Code guide, kept in the same order so you can inspect each revenue claim, evidence grade, and full breakdown.",
    slugs: [
      "aeo-service",
      "loic-creator",
      "cursor",
      "app-factory",
      "ai-directory-site",
      "payout-class-action-app",
      "claude-code-seo-local-service",
      "ai-venture-studio",
      "subscribr-yt-scriptwriter",
    ],
  },
} as const;

type SP = {
  [extra: string]: string | undefined;
  tier?: string;
  evidence?: string;
  timing?: string;
  category?: string;
  collection?: string;
  ref?: string;
  /** 问库结果的 ID(/api/ask 返回的),只有本人能看 */
  ask?: string;
};

function projectsHref(sp: SP) {
  const qs = new URLSearchParams(
    Object.entries(sp).filter(([, val]) => val) as [string, string][]
  ).toString();
  return qs ? `/projects?${qs}` : "/projects";
}

function filterHref(sp: SP, k: keyof SP, v: string) {
  const next: SP = { ...sp };
  if (next[k] === v) delete next[k];
  else next[k] = v;
  return projectsHref(next);
}

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const viewer = await getViewer();

  const all = await loadRows();

  const categories = Array.from(new Set(all.map((p) => p.category))).sort();
  const collection =
    sp.collection && sp.collection in COLLECTIONS
      ? COLLECTIONS[sp.collection as keyof typeof COLLECTIONS]
      : null;

  const projectsBySlug = collection ? new Map(all.map((p) => [p.slug, p])) : null;
  let list = collection
    ? collection.slugs.flatMap((slug) => {
        const project = projectsBySlug?.get(slug);
        return project ? [project] : [];
      })
    : all;
  list = applyStripFilters(list, sp);
  // ?sort=new:按入库先后倒排(新项目 rank 最大)。The Drop 邮件里"本期其余 N 个"链到这里
  const newestFirst = sp.sort === "new";
  if (newestFirst) list = [...list].sort((a, b) => b.rank - a.rank);
  const isMember = viewer.level === "member";
  // 问库(会员):今天还剩几次、最近问过什么;带 ?ask=<id> 时读出那一次的结果
  const plan = planOf(viewer);
  const memberId = isMember && plan ? viewer.clerkUserId : null;
  const [askQuotaAll, askRecent, ask] = memberId
    ? await Promise.all([
        quotaSnapshot(memberId, plan!),
        recentAsks(memberId),
        sp.ask ? loadAsk(sp.ask, memberId, viewer.isAdmin) : Promise.resolve(null),
      ])
    : [null, [], null];
  const askQuota = askQuotaAll ? { remaining: askQuotaAll.ask.remaining, limit: askQuotaAll.ask.limit } : null;
  // 非会员能整篇读的开放项目:SITE 的 OPEN_IDEAS 挑选名单(2026-12-09 起不再是 rank 前 N),和当前排序/筛选无关
  const openInIndex = all.filter((p) => isOpenIdea(p.slug)).length;
  // 会员筛选(URL 参数),非会员忽略参数 —— 面板对他们只是陈列
  const memberFilters = isMember ? readFilters(sp as Record<string, string | undefined>) : {};
  if (countActive(memberFilters)) list = applyFilters(list, memberFilters);
  const hasFilter = !!(sp.tier || sp.evidence || sp.timing || sp.category) || countActive(memberFilters) > 0;

  // 非会员带着俱乐部筛选进来(保存筛选后登录回跳、别人分享的链接):不筛列表,但告诉他这个筛选命中多少
  const clubOnly = isMember ? {} : readFilters(sp as Record<string, string | undefined>);
  for (const k of ["evidence", "tier", "timing"] as const) delete clubOnly[k]; // 这三个免费筛选条已经生效
  const clubOnlyActive = countActive(clubOnly) > 0;
  const clubOnlyMatches = clubOnlyActive ? applyFilters(list, clubOnly).length : 0;

  // "保存这个筛选":规范化后的查询串(免费筛选条 + 痛点筛选),没有筛选时不出现。
  // 结果区的文案只描述真正作用在列表上的那部分(非会员 = 免费筛选条)。
  const saveQuery = normalizeFilterQuery(sp as Record<string, string | undefined>);
  const appliedLabel = describeFilterQuery(
    normalizeFilterQuery(
      isMember ? (sp as Record<string, string | undefined>) : { tier: sp.tier, evidence: sp.evidence, timing: sp.timing, category: sp.category }
    )
  );

  // 项目层的锁(2026-12-09 回到 10 月那版):非会员只开放 20 个挑选项目(整篇),其余是锁定行。
  // 8 位早期会员里 5 位是在目录页看到"只开放一部分、其余锁着"后付的 —— 这一层就是那块货架。
  // 开放项目散落在 rank 6–331 之间,按 rank 混排会让 № 列跳号、锁定预览一上来就占满。所以非会员视图分两组:
  // 先是当前筛选/排序下的开放行,再是 6 行锁定预览(当前顺序里最靠前的锁定行 —— 默认就是 rank #1 起的那几个,钩子),
  // 剩下的折成结尾的一句话,不把 1,000 多行模糊行全渲染出来。
  // 合集页(博客"Compare the N cited cases"链过来的)不分组也不截断:文章里点名的案例一个不少、顺序不变,锁定的照样是锁定行。
  const lockedForViewer = (p: RowProject) => !isMember && !isOpenIdea(p.slug);
  const grouped = !isMember && !collection;
  const openRows = grouped ? list.filter((p) => !lockedForViewer(p)) : [];
  const previewRows = grouped ? list.filter(lockedForViewer).slice(0, 6) : [];
  const lockedPreviewCount = previewRows.length;
  const displayedList = grouped ? [...openRows, ...previewRows] : list;
  const hiddenCount = list.length - displayedList.length;
  const openCount = isMember ? list.length : list.filter((p) => !lockedForViewer(p)).length;
  const clubCount = list.length - openCount;
  const clubTotal = Math.max(0, all.length - openInIndex);
  const currentProjectsHref = projectsHref(sp);
  const joinHref = `/pricing?from=${encodeURIComponent(currentProjectsHref)}`;

  // ═══════ 问库结果页:/projects?ask=<id> ═══════
  // 列出全部符合的项目(站长 2026-12-11:"只要符合要求的全部展示出来"),最贴的几个带一句理由;
  // 条件满足不了时,另列"差一点"的并写明差在哪。
  if (ask) {
    const bySlug = new Map(all.map((p) => [p.slug, p]));
    const matches = ask.slugs.flatMap((slug) => bySlug.get(slug) ?? []);
    const rest = ask.rest.flatMap((slug) => bySlug.get(slug) ?? []);
    const near = ask.near.flatMap((n) => {
      const p = bySlug.get(n.slug);
      return p ? [{ p, misses: n.misses }] : [];
    });
    const close = (ask.close ?? []).flatMap((c) => {
      const p = bySlug.get(c.slug);
      return p ? [{ p, gap: c.gap }] : [];
    });
    const shown = matches.length + rest.length;
    const almost = near.length + close.length;
    // 标题里只数逐个核对过的;"也通过筛选、但软要求没核对"的在下面单列一组,不算进"符合"
    // (2026-12-11 实测:核对出 6 个符合,标题却写 373 个)。一个都没核对出来时才数那一组。
    const fits = matches.length || rest.length;
    return (
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <div className="max-w-3xl pt-9 pb-5 sm:pt-12">
          <span className="label">{SITE.ai.askName}</span>
          <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">
            {shown > 0 ? (
              <>
                {fits} {fits === 1 ? "idea fits" : "ideas fit"} <em>your question</em>
              </>
            ) : almost > 0 ? (
              <>
                Nothing fits exactly. <em>{almost === 1 ? "1 comes close" : almost + " come close"}</em>
              </>
            ) : (
              <>
                Nothing in the library <em>fits that yet</em>
              </>
            )}
          </h1>
          <p className="mt-3 text-[0.98rem] leading-relaxed text-t1">&ldquo;{ask.q}&rdquo;</p>
          {ask.chips.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="label pr-1">Understood as</span>
              {ask.chips.map((c) => (
                <span key={c} className="chip chip-lg chip-wrap chip-brand">
                  {c}
                </span>
              ))}
            </div>
          )}
          {ask.caveat && <p className="mt-3 max-w-2xl text-[0.86rem] leading-relaxed text-t2">{ask.caveat}</p>}
        </div>

        <div className="mb-3">
          <FilterPanel
            base="/projects"
            filters={{}}
            isMember
            counts={filterCounts(all)}
            total={all.length}
            askQuota={askQuota}
            askValue={ask.q}
            askRecent={askRecent}
          />
        </div>

        <div className="panel overflow-hidden">
          <div className="hidden border-b border-line bg-sheet-2 px-5 py-2.5 sm:grid sm:grid-cols-[2.4rem_7.5rem_1fr_auto] sm:gap-x-5">
            <span className="label">№</span>
            <span className="label text-right">Revenue</span>
            <span className="label">Idea</span>
            <span className="label text-right">Category · Evidence · Difficulty · Tier</span>
          </div>
          {matches.length > 0 && (
            <div className="border-b border-line bg-sheet-2 px-4 py-2 sm:px-5">
              <span className="label text-money">Fits your question · {matches.length}</span>
            </div>
          )}
          {matches.map((p, i) => (
            <ProjectRow key={p.slug} p={p} index={i + 1} note={ask.why[p.slug]} />
          ))}
          {rest.length > 0 && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-sheet-2 px-4 py-2 sm:px-5">
              <span className="label">Also passes your filters · {rest.length}</span>
              <span className="text-[0.72rem] text-t3">Not checked one by one for: {ask.unchecked.join(", ")}</span>
            </div>
          )}
          {rest.map((p, i) => (
            <ProjectRow key={p.slug} p={p} index={matches.length + i + 1} />
          ))}
          {near.length > 0 && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-sheet-2 px-4 py-2 sm:px-5">
              <span className="label">Close, but misses something · {near.length}</span>
              <span className="text-[0.72rem] text-t3">On subject, but outside one of your limits</span>
            </div>
          )}
          {near.map(({ p, misses }, i) => (
            <ProjectRow key={p.slug} p={p} index={shown + i + 1} note={`Misses your ${misses.join(" and ")}`} />
          ))}
          {close.length > 0 && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-sheet-2 px-4 py-2 sm:px-5">
              <span className="label">Closest in the library · {close.length}</span>
              <span className="text-[0.72rem] text-t3">Same subject, not quite what you asked for</span>
            </div>
          )}
          {close.map(({ p, gap }, i) => (
            <ProjectRow key={p.slug} p={p} index={shown + near.length + i + 1} note={gap} />
          ))}
          {shown + almost === 0 && (
            <div className="flex flex-col items-center gap-3 px-5 py-16 text-center">
              <p className="max-w-md text-[0.9rem] leading-relaxed text-t2">
                No breakdown matches that. Try fewer limits, or describe the business in other words.
              </p>
              <Link href="/projects" className="btn">
                Back to all {all.length.toLocaleString("en-US")} ideas
              </Link>
            </div>
          )}
        </div>
        {shown + almost > 0 && (
          <p className="mt-3 px-1 text-[0.78rem] leading-relaxed text-t3">
            {SITE.ai.askName} reads the whole library, then lists every breakdown that fits. Opening this result again does not count as a new
            question.{" "}
            <Link href="/projects" className="link">
              Back to all ideas
            </Link>
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      {/* ═══════ 页头 ═══════ */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-9 pb-5 sm:pt-12">
        <div className="max-w-3xl">
          <span className="label">Index</span>
          <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">
            {collection ? (
              <>
                {list.length} {collection.title}
              </>
            ) : hasFilter ? (
              <>
                {list.length} <em>of {all.length.toLocaleString("en-US")}</em> ideas
              </>
            ) : (
              <>
                {all.length.toLocaleString("en-US")} startup ideas <em>with revenue receipts</em>
              </>
            )}
          </h1>
          <p className="mt-3 max-w-2xl text-[0.9rem] leading-relaxed text-t3">
            {collection
              ? collection.description
              : "Compare revenue, evidence quality, difficulty, timing, and category before opening the full breakdown and source receipts."}
          </p>
          {!isMember && (
            <p className="mt-2 max-w-2xl text-[0.84rem] leading-relaxed text-t3">
              <span className="font-medium text-t1">{openInIndex} hand-picked ideas are open to read in full.</span> The other{" "}
              <span className="mono text-t1">{clubTotal.toLocaleString("en-US")}</span>, including most of the top-ranked ones, open with
              membership.
            </p>
          )}
        </div>
        {/* 带着俱乐部筛选进来时,下面的提示条自带这两个按钮,页头不再重复一遍 */}
        {!clubOnlyActive && (
          <div className="flex flex-wrap items-start gap-2.5">
            {hasFilter && saveQuery && (
              <SaveFilterButton query={saveQuery} placement="index_header" {...(isMember ? { text: "Save this filter" } : {})} />
            )}
            {!isMember && (
              <Link href={joinHref} className="btn btn-club" data-track="join_click" data-track-placement="index_header">
                <JoinLabel />
              </Link>
            )}
            {/* 2026-10-11 首个会员用自动化逐页读完 1,004 个项目 —— 给会员的 AI 一条更省事的路 */}
            {isMember && (
              <Link
                href={newestFirst ? projectsHref({ ...sp, sort: undefined }) : projectsHref({ ...sp, sort: "new" })}
                className={`btn ${newestFirst ? "chip-on" : ""}`}
                data-track="sort_new_click"
              >
                {newestFirst ? "✓ Newest first" : "Newest first"}
              </Link>
            )}
            {/* 2026-12-11:新会员没有全库导出了(改成连接自己的 AI);三档上线前的老会员保留 */}
            {isMember && viewer.legacyExport && (
              <Link href="/account#export" className="btn" data-track="export_nav_click" data-track-placement="index_header">
                Export for your AI
              </Link>
            )}
            {isMember && !viewer.legacyExport && plan?.connector && (
              <Link href="/account#connect" className="btn" data-track="connect_nav_click" data-track-placement="index_header">
                <Icon name="bolt" className="h-3.5 w-3.5 text-brand" strokeWidth={2} />
                {EMPOWER_CTA}
              </Link>
            )}
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        <SavedFilterAutoSave />
      </Suspense>

      {clubOnlyActive && (
        <div className="panel-club mb-3 flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <p className="max-w-2xl text-[0.88rem] leading-relaxed text-t2">
            <span className="serif text-[1.1rem] text-brand">{describeFilterQuery(normalizeFilterQuery(clubOnly as Record<string, string>))}</span>{" "}
            matches <span className="mono text-t1">{clubOnlyMatches}</span>{" "}
            {hasFilter ? `of these ${list.length} ideas` : "ideas in the index"}. Pain-point filters are for members: they see the
            filtered list. Everyone can save this filter for later. Email alerts are not active yet.
          </p>
          <div className="flex flex-wrap items-start gap-2.5">
            <SaveFilterButton query={saveQuery} placement="club_filter_notice" />
            <Link href={joinHref} className="btn btn-club" data-track="join_click" data-track-placement="club_filter_notice">
              <JoinLabel />
            </Link>
          </div>
        </div>
      )}

      {/* ═══════ 会员筛选面板 ═══════ */}
      <div className="mb-3">
        <FilterPanel
          base="/projects"
          filters={memberFilters}
          isMember={isMember}
          resultCount={list.length}
          counts={filterCounts(all)}
          total={all.length}
          askQuota={askQuota}
          askRecent={askRecent}
        />
      </div>
      {/* ═══════ 筛选条 ═══════ */}
      <div className="panel mb-3 flex items-center gap-2 overflow-visible px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <span className="label shrink-0 pr-1">Tier</span>
          {TIERS.map((t) => (
            <Link
              key={t.key}
              href={filterHref(sp, "tier", t.key)}
              className={`chip mono shrink-0 ${sp.tier === t.key ? "chip-on" : ""}`}
            >
              {t.label}
            </Link>
          ))}

          <span className="mx-1 h-4 w-px shrink-0 bg-line" />
          <span className="label shrink-0 pr-1">Evidence</span>
          {EVIDENCE.map((e) => (
            <Link
              key={e.key}
              href={filterHref(sp, "evidence", e.key)}
              className={`chip shrink-0 ${sp.evidence === e.key ? "chip-on" : ""}`}
            >
              <span className={`ev ${e.cls}`} />
              {e.label}
            </Link>
          ))}

          <span className="mx-1 hidden h-4 w-px shrink-0 bg-line sm:block" />
          {TIMING.map((t) => (
            <Link
              key={t.key}
              href={filterHref(sp, "timing", t.key)}
              className={`chip hidden shrink-0 sm:inline-flex ${
                sp.timing === t.key ? "chip-on" : ""
              }`}
            >
              {t.label}
            </Link>
          ))}

          {hasFilter && (
            <Link
              href={
                collection
                  ? projectsHref({ collection: sp.collection, ref: sp.ref })
                  : "/projects"
              }
              className="chip shrink-0 text-t3"
            >
              Clear
            </Link>
          )}
        </div>

        <details className="relative shrink-0">
          <summary className={`chip cursor-pointer list-none ${sp.category ? "chip-on" : ""}`}>
            {sp.category ?? "Category"} ↓
          </summary>
          <div className="panel absolute right-0 top-8 z-30 flex max-h-80 w-56 flex-col gap-1 overflow-y-auto p-2">
            {categories.map((c) => (
              <Link
                key={c}
                href={filterHref(sp, "category", c)}
                className={`chip ${sp.category === c ? "chip-on" : ""}`}
              >
                {c}
              </Link>
            ))}
          </div>
        </details>
      </div>

      {/* ═══════ 数据表 ═══════ */}
      <div className="panel overflow-hidden">
        <div className="hidden border-b border-line bg-sheet-2 px-5 py-2.5 sm:grid sm:grid-cols-[2.4rem_7.5rem_1fr_auto] sm:gap-x-5">
          <span className="label">№</span>
          <span className="label text-right">Revenue</span>
          <span className="label">Idea</span>
          <span className="label text-right">Category · Evidence · Difficulty · Tier</span>
        </div>

        {displayedList.map((p, i) => (
          <Fragment key={p.slug}>
            {/* 分组标题:开放行在上,锁定预览在下 */}
            {grouped && i === 0 && openRows.length > 0 && (
              <div className="border-b border-line bg-sheet-2 px-4 py-2 sm:px-5">
                <span className="label text-money">Open to read in full · {openRows.length}</span>
              </div>
            )}
            {grouped && i === openRows.length && previewRows.length > 0 && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-sheet-2 px-4 py-2 sm:px-5">
                <span className="label">For members{sp.sort === "new" ? "" : " · ranked highest"}</span>
                <span className="text-[0.72rem] text-t3">Opening story free · the full breakdown with membership</span>
              </div>
            )}
            <ProjectRow
              p={p}
              index={i + 1}
              locked={lockedForViewer(p)}
              lockedLabel={`${p.name} — preview. The full breakdown is for members`}
            />
          </Fragment>
        ))}

        {list.length === 0 && (
          <div className="flex flex-col items-center gap-3 px-5 py-16 text-center">
            <p className="text-[0.86rem] text-t3">Nothing matches those filters.</p>
            <Link href="/projects" className="btn">
              Clear filters
            </Link>
          </div>
        )}
      </div>

      {/* ═══════ 结果底部:按当前筛选说话 ═══════ */}
      {!isMember && list.length > 0 && (
        <div className="panel-club mt-3 px-5 py-6 sm:px-7">
          {hasFilter ? (
            <>
              <p className="serif text-[1.5rem] leading-[1.15] text-t1">
                {clubCount > 0 ? (
                  <>
                    {clubCount} more {clubCount === 1 ? "idea matches" : "ideas match"} <em>{appliedLabel}</em> for members
                  </>
                ) : (
                  <>
                    {list.length} {list.length === 1 ? "idea matches" : "ideas match"} <em>{appliedLabel}</em>
                  </>
                )}
              </p>
              <p className="mt-2 max-w-2xl text-[0.86rem] leading-relaxed text-t2">
                {clubCount > 0
                  ? `${openCount} of the ${list.length} matches ${openCount === 1 ? "is" : "are"} open to read in full. Members open the rest — every section, including the four founder playbooks: ${SITE.membership.lockedSectionsLabel}.`
                  : `All ${list.length} are among the open ideas, free to read in full. Members open the other ${clubTotal.toLocaleString("en-US")}, plus the pain-point filters and 10 build specs a week.`}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <Link href={joinHref} className="btn btn-club" data-track="join_click" data-track-placement="index_results_end">
                  <JoinLabel />
                </Link>
                {saveQuery && <SaveFilterButton query={saveQuery} placement="index_results_end" />}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-[0.88rem] leading-relaxed text-t2">
                {hiddenCount > 0
                  ? `Showing the ${openCount} open ideas plus ${lockedPreviewCount} previews. ${hiddenCount.toLocaleString("en-US")} more ideas — every section of every breakdown, the founder playbooks, the filters and the build specs — open with membership. ${SITE.membership.guarantee}.`
                  : `Membership opens every idea in full, including the four founder playbooks — ${SITE.membership.lockedSectionsLabel} — plus pain-point filters, quick-reference cards and 10 build specs a week. ${SITE.membership.guarantee}.`}
              </p>
              <Link href={joinHref} className="btn btn-club" data-track="join_click" data-track-placement="index_results_end">
                <JoinLabel />
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
