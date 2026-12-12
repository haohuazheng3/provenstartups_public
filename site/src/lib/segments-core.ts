import SEGMENT_DEFS from "@/content/aeo/segments.json";

/**
 * AEO 页面的数据切片引擎 —— 纯计算部分(不碰 next/db,本地脚本 scripts/aeo-stats.ts 也直接用它,保证调研口径 = 页面口径)(2026-12 底座 v3)。
 *
 * 一个"切片"= 库里一组项目的定义(关键词 / 类别 / 工具 / 团队规模 / 难度 / 时机 / 国家 / 收入区间 / 证据等级,
 * 外加人工核过的 include / exclude 名单),写在 src/content/aeo/segments.json。
 * 页面正文用 [[s.median:solo-saas]] 这类行内记号、{{seg-stats:solo-saas}} 这类组件占位引用切片,
 * 渲染时从库里现取 —— 正文里的数字与表格永远同源、同一天,不会出现"结论块说 40 个、表格里 43 个"。
 *
 * 速览卡(quick_card)的获客渠道是会员内容:这里只允许出汇总数(某渠道占切片的百分比),
 * 绝不输出"某个项目用了哪个渠道"。
 */

export type SegRow = {
  slug: string;
  name: string;
  tagline: string;
  oneLiner: string | null;
  revenue: string | null;
  revenueMonthlyUsd: number | null;
  evidence: string;
  category: string;
  teamSize: string | null;
  tools: string[];
  country: string | null;
  difficulty: number | null;
  timing: string;
  channels: string[];
  /** 五项难度评分(1 易 – 5 难):tech / acquisition / capital / competition / validation */
  scores: Record<string, number>;
  createdAt: string;
  /** 最近一次采集来源的日期 YYYY-MM-DD(sources[].fetched 的最大值);老快照里没有 */
  captured?: string | null;
};

/** "📣 TikTok organic" → "TikTok organic" */
export function cleanChannel(c: string) {
  return c.replace(/^[^\p{L}\p{N}]+/u, "").trim();
}


// ───────────── 获客渠道大类(ProvenStartups Channel Index 口径) ─────────────
// 速览卡里的渠道是自由文本(2,200 多种写法),按顺序匹配归入 20 个大类;顺序有意义:
// "Instagram ads" 先归付费广告、"YouTube Shorts" 先归短视频、"LinkedIn outbound" 先归冷启动外联。
export const CHANNEL_FAMILIES: [string, RegExp][] = [
  ["Paid ads", /\b(ads?|paid|ppc|sponsored|adwords|retargeting)\b/i],
  ["Short-form video", /tiktok|reels|shorts|short-form|short form|\bugc\b|instagram|douyin|xiaohongshu/i],
  ["YouTube", /youtube/i],
  ["SEO & search", /\bseo\b|\baeo\b|search|google|blog|content marketing|programmatic|\baso\b|app store optim|organic articles|guest posts/i],
  ["Cold outreach", /cold|outbound|outreach|\bdms?\b|direct message|prospecting|door-to-door|door to door/i],
  ["Personal network & warm intros", /founder network|personal network|warm intro|network|existing clients|existing consulting/i],
  ["Direct & founder-led sales", /sales|selling|demo|enterprise|\bcalls?\b|calling|procurement|roadshow/i],
  ["Referrals & word of mouth", /referral|word of mouth|word-of-mouth|\bviral|invite|ambassador|testimonial/i],
  ["Product-led & sharing", /product-led|\bplg\b|sharing|share|badge|embedded|open source|github/i],
  ["Partnerships & resellers", /partner|reseller|agency|agencies|affiliate|white.?label|channel|distribut|integration|wholesale|integrator|association|accelerator/i],
  ["Communities & Reddit", /reddit|communit|forum|discord|slack|facebook group|hacker news|indie hackers|skool|\bgroups?\b/i],
  ["X & build in public", /\bx\b|twitter|build.in.public|building in public|public revenue/i],
  ["LinkedIn", /linkedin/i],
  ["Email & newsletter", /email|newsletter|mailing|substack/i],
  ["Launch sites & directories", /product hunt|launch|appsumo|betalist|director|kickstarter/i],
  ["App stores & marketplaces", /app store|play store|chrome web store|shopify|marketplace|etsy|gumroad|amazon|kdp|wordpress\.org|plugin|template|fiverr|upwork|ebay|poshmark|roblox/i],
  ["Events & conferences", /event|conference|trade (show|fair)|meetup|webinar|workshop|summit|expo/i],
  ["Creators & influencers", /creator|influencer|podcast|sponsorship/i],
  ["PR & press", /\bpr\b|press|media|news|journalist|magazine/i],
  ["Own audience & content", /audience|content|personal brand|founder brand|course|free tool|lead magnet|free|social|pinterest|threads|facebook|video|publishing/i],
];

export function channelFamily(c: string): string | null {
  const t = cleanChannel(c);
  for (const [name, rx] of CHANNEL_FAMILIES) if (rx.test(t)) return name;
  return null;
}

export type SegmentDef = {
  label: string;
  /** 关键词:按整词匹配名称、简介、一句话(任一命中即入选);留空表示不按关键词筛 */
  q?: string[];
  cat?: string[];
  tool?: string[];
  team?: string[];
  maxDiff?: number;
  minDiff?: number;
  timing?: "evergreen" | "window";
  country?: string[];
  minRev?: number;
  maxRev?: number;
  /** verified | founder | creator | unverified */
  ev?: string[];
  /** 五项评分上下限,如 { tech: 2 } = 技术难度 ≤2 */
  maxScore?: Record<string, number>;
  minScore?: Record<string, number>;
  /** 获客渠道大类:至少用到其一 / 一个都不用(按 CHANNEL_FAMILIES 的名字) */
  famAny?: string[];
  famNone?: string[];
  /** 获客渠道原文里含任一关键词(如 "podcast"),小写子串匹配 */
  chq?: string[];
  /** 人工核过要补进来的 / 要剔除的项目 slug */
  include?: string[];
  exclude?: string[];
  /** 默认不含规模参照(大公司)与警示案例;明确要比较时才打开 */
  withScale?: boolean;
  /** 噪声太大的赛道:只取 include 名单里人工核过的项目 */
  onlyInclude?: boolean;
  withCaution?: boolean;
};

export const SEGMENTS = SEGMENT_DEFS as Record<string, SegmentDef>;

/**
 * 按获客渠道定义的切片(用了/没用某渠道)。具名名单会暴露单个项目的渠道,
 * 而渠道属于会员可见的「怎么做」(2026-12-09 锁定边界) —— 这类切片只给聚合数,不列名字。
 */
export function isChannelSegment(id: string): boolean {
  const d = SEGMENTS[id];
  return !!d && !!(d.famAny?.length || d.famNone?.length || d.chq?.length);
}

export function evClass(e: string): "verified" | "founder" | "creator" | "unverified" {
  if (e.startsWith("✅")) return "verified";
  if (e.startsWith("🗣")) return "founder";
  if (e.startsWith("📎")) return "creator";
  return "unverified";
}

const wordCache = new Map<string, RegExp>();
function wordRx(w: string) {
  let rx = wordCache.get(w);
  if (!rx) {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    rx = new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, "i");
    wordCache.set(w, rx);
  }
  return rx;
}

export function matchesKeywords(r: Pick<SegRow, "name" | "tagline">, words: string[]) {
  // 只看名称与简介:一句话(one_liner)里常提到别的品类做比喻,会把不相干的项目拉进来
  const text = `${r.name} ${r.tagline}`;
  return words.some((w) => wordRx(w).test(text));
}

export function segRows(rows: SegRow[], id: string): SegRow[] {
  const d = SEGMENTS[id];
  if (!d) return [];
  return segRowsDef(rows, d);
}

/** 按任意切片定义筛选(工具页用白名单参数临时拼定义) */
export function segRowsDef(rows: SegRow[], d: SegmentDef): SegRow[] {
  const ex = new Set(d.exclude ?? []);
  const inc = new Set(d.include ?? []);
  return rows.filter((r) => {
    if (ex.has(r.slug)) return false;
    if (inc.has(r.slug)) return true;
    if (d.onlyInclude) return false;
    if (!d.withScale && r.category === "Scale Reference") return false;
    if (!d.withCaution && r.category === "⚠️ Cautionary Tale" && !d.cat?.includes(r.category)) return false;
    if (d.q?.length && !matchesKeywords(r, d.q)) return false;
    if (d.cat?.length && !d.cat.includes(r.category)) return false;
    if (d.tool?.length && !d.tool.some((t) => r.tools.includes(t))) return false;
    if (d.team?.length && !d.team.includes(r.teamSize ?? "unknown")) return false;
    if (d.maxDiff != null && (r.difficulty == null || r.difficulty > d.maxDiff)) return false;
    if (d.minDiff != null && (r.difficulty == null || r.difficulty < d.minDiff)) return false;
    if (d.timing === "evergreen" && !r.timing.includes("Evergreen")) return false;
    if (d.timing === "window" && !r.timing.includes("Window")) return false;
    if (d.country?.length && !d.country.includes(r.country ?? "")) return false;
    if (d.minRev != null && (r.revenueMonthlyUsd == null || r.revenueMonthlyUsd < d.minRev)) return false;
    if (d.maxRev != null && (r.revenueMonthlyUsd == null || r.revenueMonthlyUsd > d.maxRev)) return false;
    if (d.ev?.length && !d.ev.includes(evClass(r.evidence))) return false;
    if (d.maxScore) for (const [k, v] of Object.entries(d.maxScore)) if (r.scores[k] == null || r.scores[k] > v) return false;
    if (d.minScore) for (const [k, v] of Object.entries(d.minScore)) if (r.scores[k] == null || r.scores[k] < v) return false;
    if (d.famAny?.length || d.famNone?.length) {
      const fams = new Set(r.channels.map(channelFamily));
      if (d.famAny?.length && !d.famAny.some((f) => fams.has(f))) return false;
      if (d.famNone?.length && d.famNone.some((f) => fams.has(f))) return false;
    }
    if (d.chq?.length) {
      const txt = r.channels.join(" | ").toLowerCase();
      if (!d.chq.some((w) => txt.includes(w))) return false;
    }
    return true;
  });
}

const EV_ORDER = { verified: 0, founder: 1, creator: 2, unverified: 3 } as const;
export function sortSeg(list: SegRow[]) {
  return [...list].sort(
    (a, b) =>
      (b.revenueMonthlyUsd ?? -1) - (a.revenueMonthlyUsd ?? -1) ||
      EV_ORDER[evClass(a.evidence)] - EV_ORDER[evClass(b.evidence)] ||
      a.name.localeCompare(b.name)
  );
}

export const BANDS = [
  { label: "$100K+ /mo", lo: 100_000, hi: Infinity },
  { label: "$10K–$100K /mo", lo: 10_000, hi: 100_000 },
  { label: "$1K–$10K /mo", lo: 1_000, hi: 10_000 },
  { label: "Under $1K /mo", lo: 0, hi: 1_000 },
];

export type SegStats = {
  id: string;
  label: string;
  count: number;
  withRev: number;
  median: number | null;
  p25: number | null;
  p75: number | null;
  max: number | null;
  over10k: number;
  over1k: number;
  under1k: number;
  bands: { label: string; n: number }[];
  ev: Record<"verified" | "founder" | "creator" | "unverified", number>;
  solo: number;
  soloPct: number;
  channels: { name: string; n: number; pct: number }[];
  /** 渠道大类:切片里有多少比例的项目用到该类渠道(一个项目可用多类) */
  families: { name: string; n: number; pct: number }[];
  tools: { name: string; n: number }[];
  categories: { name: string; n: number }[];
  avgDiff: number | null;
  window: number;
  evergreen: number;
  newest: string | null;
};

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo));
}

function topCounts(values: string[], n: number) {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([name, c]) => ({ name, n: c }));
}

export function segStats(rows: SegRow[], id: string): SegStats {
  const list = segRows(rows, id);
  const vals = list
    .map((r) => r.revenueMonthlyUsd)
    .filter((v): v is number => typeof v === "number" && v > 0)
    .sort((a, b) => a - b);
  const ev = { verified: 0, founder: 0, creator: 0, unverified: 0 };
  for (const r of list) ev[evClass(r.evidence)]++;
  const solo = list.filter((r) => r.teamSize === "solo").length;
  const diffs = list.map((r) => r.difficulty).filter((d): d is number => typeof d === "number");
  // 中位数至少 5 个样本、四分位至少 8 个,否则不给(样本太少的"中位数"会误导人)
  return {
    id,
    label: SEGMENTS[id]?.label ?? id,
    count: list.length,
    withRev: vals.length,
    median: vals.length >= 5 ? quantile(vals, 0.5) : null,
    p25: vals.length >= 8 ? quantile(vals, 0.25) : null,
    p75: vals.length >= 8 ? quantile(vals, 0.75) : null,
    max: vals.length ? vals[vals.length - 1] : null,
    over10k: vals.filter((v) => v >= 10_000).length,
    over1k: vals.filter((v) => v >= 1_000).length,
    under1k: vals.filter((v) => v < 1_000).length,
    bands: BANDS.map((b) => ({ label: b.label, n: vals.filter((v) => v >= b.lo && v < b.hi).length })),
    ev,
    solo,
    soloPct: list.length ? Math.round((100 * solo) / list.length) : 0,
    channels: topCounts(list.flatMap((r) => [...new Set(r.channels)]), 8).map((c) => ({
      ...c,
      pct: list.length ? Math.round((100 * c.n) / list.length) : 0,
    })),
    families: topCounts(
      list.flatMap((r) => [...new Set(r.channels.map(channelFamily).filter((f): f is string => !!f))]),
      20
    ).map((c) => ({ ...c, pct: list.length ? Math.round((100 * c.n) / list.length) : 0 })),
    tools: topCounts(list.flatMap((r) => r.tools), 6),
    categories: topCounts(list.map((r) => r.category), 4),
    avgDiff: diffs.length ? Math.round((10 * diffs.reduce((a, b) => a + b, 0)) / diffs.length) / 10 : null,
    window: list.filter((r) => r.timing.includes("Window")).length,
    evergreen: list.filter((r) => r.timing.includes("Evergreen")).length,
    newest: list.reduce<string | null>((m, r) => (!m || r.createdAt > m ? r.createdAt : m), null),
  };
}

export function fmtUsd(n: number | null) {
  if (n == null) return "n/a";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return `$${n}`;
}

export function fmtDate(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** 全库"数据截至":最新入库项目的日期 */
export function asOf(rows: SegRow[]) {
  return rows.reduce<string | null>((m, r) => (!m || r.createdAt > m ? r.createdAt : m), null);
}

// ───────────── 行内记号 [[s.metric:segment]] ─────────────
const SEG_TOKEN_RX = /\[\[s\.(\w+)(?:\.([\w-]+))?:([\w-]+)\]\]/g;

export function famSlug(name: string) {
  return name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
const SEG_SLOT_RX = /^\{\{((?:seg-stats|seg-list|seg-bands|seg-channels|seg-compare|seg-evidence|ideacheck|revenuecheck|channelfinder)(?::[\w,.+-]+)?)\}\}$/gm;

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "0%");

export function segText(s: string, rows: SegRow[]) {
  const cache = new Map<string, SegStats>();
  const st = (id: string) => {
    if (!cache.has(id)) cache.set(id, segStats(rows, id));
    return cache.get(id)!;
  };
  return s.replace(SEG_TOKEN_RX, (all, key: string, sub: string | undefined, id: string) => {
    if (!SEGMENTS[id]) return all;
    const x = st(id);
    if (key === "fam" && sub) {
      const f = x.families.find((ff) => famSlug(ff.name) === sub);
      return f ? `${f.pct}%` : "0%";
    }
    if (key === "famN" && sub) {
      const f = x.families.find((ff) => famSlug(ff.name) === sub);
      return String(f?.n ?? 0);
    }
    switch (key) {
      case "count": return x.count.toLocaleString("en-US");
      case "withrev": return String(x.withRev);
      case "median": return x.median == null ? "n/a" : `${fmtUsd(x.median)}/mo`;
      case "p25": return x.p25 == null ? "n/a" : `${fmtUsd(x.p25)}/mo`;
      case "p75": return x.p75 == null ? "n/a" : `${fmtUsd(x.p75)}/mo`;
      case "max": return x.max == null ? "n/a" : `${fmtUsd(x.max)}/mo`;
      case "over10k": return String(x.over10k);
      case "over10kPct": return pct(x.over10k, x.withRev);
      case "over1k": return String(x.over1k);
      case "over1kPct": return pct(x.over1k, x.withRev);
      case "under1k": return String(x.under1k);
      case "under1kPct": return pct(x.under1k, x.withRev);
      case "solo": return String(x.solo);
      case "soloPct": return `${x.soloPct}%`;
      case "verified": return String(x.ev.verified);
      case "verifiedPct": return pct(x.ev.verified, x.count);
      case "founder": return String(x.ev.founder);
      case "founderPct": return pct(x.ev.founder, x.count);
      case "creator": return String(x.ev.creator);
      case "creatorPct": return pct(x.ev.creator, x.count);
      case "unverified": return String(x.ev.unverified);
      case "ch1": return x.families[0]?.name ?? "n/a";
      case "ch1Pct": return x.families[0] ? `${x.families[0].pct}%` : "n/a";
      case "ch2": return x.families[1]?.name ?? "n/a";
      case "ch2Pct": return x.families[1] ? `${x.families[1].pct}%` : "n/a";
      case "ch3": return x.families[2]?.name ?? "n/a";
      case "ch3Pct": return x.families[2] ? `${x.families[2].pct}%` : "n/a";
      case "tool1": return x.tools[0]?.name ?? "n/a";
      case "cat1": return x.categories[0]?.name ?? "n/a";
      case "diff": return x.avgDiff == null ? "n/a" : `${x.avgDiff}/5`;
      case "window": return String(x.window);
      case "windowPct": return pct(x.window, x.count);
      case "evergreenPct": return pct(x.evergreen, x.count);
      case "label": return x.label;
      default: return all;
    }
  });
}

export function hasSegTokens(...texts: (string | undefined | null)[]) {
  return texts.some((t) => {
    if (!t) return false;
    SEG_TOKEN_RX.lastIndex = 0;
    SEG_SLOT_RX.lastIndex = 0;
    return SEG_TOKEN_RX.test(t) || SEG_SLOT_RX.test(t);
  });
}

export function segSlots(body: string) {
  SEG_SLOT_RX.lastIndex = 0;
  return [...body.matchAll(SEG_SLOT_RX)].map((m) => m[1]);
}

/** 页面引用到的全部切片(含首屏工具),用来算"数据截至" */
export function segIdsOf(...texts: (string | undefined | null)[]) {
  const ids = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(SEG_TOKEN_RX)) ids.add(m[3]);
    for (const m of t.matchAll(SEG_SLOT_RX)) {
      const arg = m[1].split(":")[1];
      if (arg) arg.split(/[,+]/).forEach((x) => ids.add(x));
    }
  }
  return [...ids].filter((id) => SEGMENTS[id]);
}

// ───────────── Idea Check 搜索 ─────────────
const STOP = new Set(
  "a an and app apps for of the to with my i is it in on build make money business idea ideas startup saas tool tools that someone anyone has have made using".split(" ")
);

export function searchIdeas(rows: SegRow[], query: string) {
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s+-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .slice(0, 8);
  if (!words.length) return { words, results: [] as (SegRow & { score: number })[] };
  const scored = rows
    .filter((r) => r.category !== "Scale Reference")
    .map((r) => {
      let score = 0;
      for (const w of words) {
        const rx = wordRx(w);
        const stem = w.length > 4 ? wordRx(w.replace(/(s|es|ing|er|ers)$/, "")) : null;
        if (rx.test(r.name)) score += 4;
        if (rx.test(r.tagline) || (stem && stem.test(r.tagline))) score += 3;
        if (r.oneLiner && (rx.test(r.oneLiner) || (stem && stem.test(r.oneLiner)))) score += 2;
        if (rx.test(r.category) || r.tools.includes(w)) score += 1;
      }
      return { ...r, score };
    })
    .filter((r) => r.score >= 3)
    .sort((a, b) => b.score - a.score || (b.revenueMonthlyUsd ?? -1) - (a.revenueMonthlyUsd ?? -1));
  return { words, results: scored };
}


/** 收入数字(>0)升序 */
export function revenueValues(list: SegRow[]) {
  return list
    .map((r) => r.revenueMonthlyUsd)
    .filter((v): v is number => typeof v === "number" && v > 0)
    .sort((a, b) => a - b);
}

/**
 * ProvenStartups Revenue Check:某个月收入在一组生意里排第几(只和公开了月收入数字的比)。
 * pct = 严格低于 mrr 的占比;above = 紧挨着高于 mrr 的几家(按收入升序),给"下一档长什么样"。
 */
export function revenuePercentile(list: SegRow[], mrr: number) {
  const vals = revenueValues(list);
  const below = vals.filter((v) => v < mrr).length;
  const withRev = list.filter((r) => typeof r.revenueMonthlyUsd === "number" && r.revenueMonthlyUsd > 0);
  const above = withRev
    .filter((r) => (r.revenueMonthlyUsd as number) > mrr)
    .sort((a, b) => (a.revenueMonthlyUsd as number) - (b.revenueMonthlyUsd as number))
    .slice(0, 6);
  return {
    n: vals.length,
    below,
    pct: vals.length ? Math.round((100 * below) / vals.length) : null,
    p25: vals.length >= 8 ? quantile(vals, 0.25) : null,
    median: vals.length >= 5 ? quantile(vals, 0.5) : null,
    p75: vals.length >= 8 ? quantile(vals, 0.75) : null,
    p90: vals.length >= 10 ? quantile(vals, 0.9) : null,
    above,
  };
}

/** ProvenStartups Channel Index:一组生意里每个渠道大类的使用占比 + 用这个渠道的那部分生意的收入中位数(≥5 个数字才给) */
export function familyBreakdown(list: SegRow[]) {
  const by = new Map<string, SegRow[]>();
  for (const r of list) for (const f of new Set(r.channels.map(channelFamily).filter((x): x is string => !!x))) {
    if (!by.has(f)) by.set(f, []);
    by.get(f)!.push(r);
  }
  return [...by.entries()]
    .map(([name, rs]) => {
      const vals = revenueValues(rs);
      return {
        name,
        n: rs.length,
        pct: list.length ? Math.round((100 * rs.length) / list.length) : 0,
        median: vals.length >= 5 ? quantile(vals, 0.5) : null,
        withRev: vals.length,
      };
    })
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

/** 工具页的类型白名单(参数只认这些,防止任意组合) */
export const RC_TYPES: [string, string][] = [
  ["saas-solo", "SaaS run by one person"],
  ["saas-teams", "SaaS with a team"],
  ["consumer-apps-solo", "App built by one person"],
  ["consumer-apps-teams", "App built by a team"],
  ["ai-services-solo", "AI service or agency run alone"],
  ["ai-services", "AI service or agency, any size"],
  ["digital-publishing-solo", "Content or digital-product business run alone"],
  ["digital-publishing", "Content or digital-product business, any size"],
  ["platform-plugins", "Plugin, extension or add-on"],
  ["simple-tools", "Simple one-purpose web tool"],
  ["solo", "Any one-person business"],
  ["all", "Any small online business"],
];
export const CF_TYPES: [string, string][] = [
  ["saas", "SaaS"],
  ["consumer-apps", "Consumer or mobile app"],
  ["ai-services", "AI service or agency"],
  ["digital-publishing", "Content, newsletter or digital products"],
  ["platform-plugins", "Plugin, extension or add-on"],
  ["simple-tools", "Simple web tool"],
  ["all", "Any online business"],
];
export const CF_TEAMS: [string, string, string[] | undefined][] = [
  ["any", "Any team size", undefined],
  ["solo", "Just me", ["solo"]],
  ["team", "Two or more people", ["duo", "team", "company"]],
];
export function finderRows(rows: SegRow[], type: string, team: string) {
  const base = SEGMENTS[type] ?? SEGMENTS.all;
  const t = CF_TEAMS.find((x) => x[0] === team)?.[2];
  return segRowsDef(rows, { ...base, team: t ?? base.team });
}
