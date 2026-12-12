/**
 * 站内 AI 的"查库"层:问库、Scout、连接器三处共用。
 *
 * 两步:① luna 把一句人话变成结构化条件(收入区间、团队、类别、难度、证据、工具)+ 英文主题词;
 * ② 条件在内存里筛(全量轻字段行,24h 缓存),主题词走 Postgres 全文检索(projects.search 生成列,
 * 项目名 / 一句话权重最高、拆解正文最低)。条件太严、命中太少时逐级放宽,放宽出来的标成"差一点"。
 * 实测依据:2026-12-11 的 8 问试跑(scratch),精确条件 + 主题词排序比"整库一行一条塞给模型"又准又便宜。
 */
import { inArray, sql } from "drizzle-orm";
import { db, projects } from "@/db";
import { loadFilterRows } from "@/lib/filter-rows";
import { respondJson, type AiResult, type JsonSchema } from "./openai";

export const CATEGORIES = [
  "SaaS",
  "Consumer App",
  "AI Service",
  "Digital Publishing",
  "AI Content",
  "AI E-commerce",
  "AI Website",
  "Ecosystem Tool",
  "Platform Plugin",
  "Simple Tool",
  "Directory Site",
  "Scale Reference",
  "⚠️ Cautionary Tale",
] as const;

/** 受控工具词表(与 lib/filters.ts 的 "Built with" 一致;projects.tools 里就是这些值) */
export const TOOL_KEYS = [
  "claude-code", "cursor", "codex", "lovable", "bolt", "replit", "chatgpt", "gemini", "bubble", "n8n", "zapier",
  "elevenlabs", "supabase", "firebase", "nextjs", "webflow", "framer", "shopify", "shopify-app", "chrome-extension",
  "expo", "youtube", "tiktok",
] as const;

export type LibraryQuery = {
  language: string;
  /** 一句英文,复述会员要什么(结果页上"Understood as"用) */
  intent: string;
  min_monthly_revenue_usd: number | null;
  max_monthly_revenue_usd: number | null;
  team_sizes: ("solo" | "duo" | "team" | "company")[];
  categories: string[];
  exclude_cautionary: boolean;
  timing: "evergreen" | "window" | "any";
  max_difficulty: number | null;
  evidence: "verified_only" | "founder_or_better" | "any";
  tools: string[];
  /** 必须贴题的主题词(同义词并列,任一命中即算贴题);纯条件类问题为空 */
  topic_terms: string[];
  /** 只用来排序的相关词 */
  related_terms: string[];
  /** 结构化字段表达不了的要求("不投广告""每周 10 小时"),交给第二步逐个判断 */
  soft_constraints: string[];
};

export const QUERY_SCHEMA: JsonSchema = {
  name: "library_query",
  schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "language", "intent", "min_monthly_revenue_usd", "max_monthly_revenue_usd", "team_sizes", "categories",
      "exclude_cautionary", "timing", "max_difficulty", "evidence", "tools", "topic_terms", "related_terms", "soft_constraints",
    ],
    properties: {
      language: { type: "string" },
      intent: { type: "string" },
      min_monthly_revenue_usd: { type: ["number", "null"] },
      max_monthly_revenue_usd: { type: ["number", "null"] },
      team_sizes: { type: "array", items: { type: "string", enum: ["solo", "duo", "team", "company"] } },
      categories: { type: "array", items: { type: "string", enum: [...CATEGORIES] } },
      exclude_cautionary: { type: "boolean" },
      timing: { type: "string", enum: ["evergreen", "window", "any"] },
      max_difficulty: { type: ["integer", "null"] },
      evidence: { type: "string", enum: ["verified_only", "founder_or_better", "any"] },
      tools: { type: "array", items: { type: "string", enum: [...TOOL_KEYS] } },
      topic_terms: { type: "array", items: { type: "string" } },
      related_terms: { type: "array", items: { type: "string" } },
      soft_constraints: { type: "array", items: { type: "string" } },
    },
  },
};

export const QUERY_INSTRUCTIONS = `You turn a member's request into search parameters for ProvenStartups, a database of about 1,550 real startup case studies (each with revenue, team, category, difficulty, evidence level, and a long written breakdown).

Structured fields — set one ONLY when the request clearly implies it; otherwise leave it null / empty / "any":
- min/max_monthly_revenue_usd: monthly revenue in USD (convert yearly figures to monthly).
- team_sizes: solo, duo, team (small team), company. "One or two people" = ["solo","duo"].
- categories: only when the request names one of the categories itself (for example "SaaS", "consumer apps", "directory sites", "AI services"). A narrower kind of business — newsletters, ebooks, courses, templates, YouTube channels, podcasts, marketplaces, agencies, games, online stores — is NOT a category: leave categories empty and put it in topic_terms. "Scale Reference" = big well-known companies; "⚠️ Cautionary Tale" = failures.
- timing: "evergreen" or "window" (a time-limited opportunity).
- max_difficulty: 1-5. Non-coders, "no code", "weekend build" = 2. Leave null otherwise.
- evidence: "verified_only" = third-party verified revenue; "founder_or_better" = exclude creator-relayed and unproven.
- tools: only tools from the enum that the request names as what the business is BUILT WITH or built ON (for example "Shopify apps" = ["shopify-app"], "Chrome extensions" = ["chrome-extension"]).
- exclude_cautionary: true unless the member asks about failures, mistakes or what went wrong.

Topic:
- topic_terms: short ENGLISH terms (1-3 words each) naming the SUBJECT the case studies must be about, with close synonyms and singular forms, 3-10 terms. Example: "tools for dentists and clinics" -> ["dentist","dental","clinic","medical practice","healthcare"]. Name the subject itself (the audience, industry or thing), always including its plain one-word forms, and leave the product form out: "apps for pet owners" -> ["pet","pet owner","dog","cat","veterinary"], never "pet app". Leave EMPTY when the request is only about constraints (revenue, team size, difficulty, budget, time) and names no subject, and also when the subject is exactly one of the categories or tools above — then set that field instead (for example "SaaS run by one person" -> categories ["SaaS"], topic_terms []; "what failed" -> categories ["⚠️ Cautionary Tale"], topic_terms []; but "newsletter businesses" -> categories [], topic_terms ["newsletter","email newsletter","substack","beehiiv"]).
- related_terms: up to 8 more English terms that help ranking (channels, business model words, adjacent subjects). Never put constraint words such as "solo", "revenue", "profitable", "startup", "business", "money" in either list.
- Translate to English if the request is in another language.
- If the input starts with "Cases named in the request", the member is pointing at those case studies. When they ask for similar ones ("like X", "alternatives to X", "more of these"), build topic_terms from what that business does and for whom — its product type, customer and model, 4-8 broad terms (for a PDF bank-statement-to-Excel converter: "file converter","PDF to Excel","document conversion","data extraction","single-purpose tool") — never from its name.

soft_constraints: requirements the structured fields cannot express, each as a short English phrase (for example "no paid ads", "about 10 hours a week", "under $1,000 to start", "no audience needed", "gets customers through cold email", "sells to businesses"). Every requirement in the request must land somewhere: how the business gets customers (cold email, SEO, TikTok, Reddit, ads), who it sells to (B2B, a profession), a time or money budget, the founder's background — when no structured field holds it and it is not the subject, it goes here, and its key words also go in related_terms (for example "B2B SaaS sold through cold email" -> categories ["SaaS"], soft_constraints ["sells to businesses","gets customers through cold email"], related_terms ["cold email","outbound","B2B"]). Empty when everything is covered by the fields above. Never repeat something a structured field already captures. One exception: when the member says they cannot code or are not technical, add "can be built and run without writing code" (max_difficulty alone does not capture it).

intent: one plain English sentence restating what the member wants.
language: the language the member wrote in, for example "English" or "Simplified Chinese".`;

/** 一句人话 → 结构化条件。上下文(context)给 Scout 追问时用:上一轮聊了什么。 */
export async function understand(question: string, context?: string): Promise<AiResult<LibraryQuery>> {
  const res = await respondJson<LibraryQuery>({
    model: "gpt-6-luna",
    instructions: QUERY_INSTRUCTIONS,
    input: context ? `${context}\n\nNew request: ${question}` : question,
    effort: "low",
    maxOutputTokens: 2000,
    schema: QUERY_SCHEMA,
    timeoutMs: 30_000,
  });
  return { ...res, data: cleanQuery(res.data) };
}

const cleanTerms = (v: unknown, max: number): string[] =>
  (Array.isArray(v) ? v : [])
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.replace(/[^\p{L}\p{N}\s.+#&'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40))
    .filter((t) => t.length >= 2)
    .slice(0, max);

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** 模型输出也是不可信输入:只留认识的值 */
export function cleanQuery(q: Partial<LibraryQuery> | null | undefined): LibraryQuery {
  const teams = ["solo", "duo", "team", "company"] as const;
  const diff = num(q?.max_difficulty);
  return {
    language: typeof q?.language === "string" && q.language.trim() ? q.language.trim().slice(0, 40) : "English",
    intent: typeof q?.intent === "string" ? q.intent.trim().slice(0, 300) : "",
    min_monthly_revenue_usd: num(q?.min_monthly_revenue_usd),
    max_monthly_revenue_usd: num(q?.max_monthly_revenue_usd),
    team_sizes: (Array.isArray(q?.team_sizes) ? q.team_sizes : []).filter((t): t is (typeof teams)[number] => (teams as readonly string[]).includes(t)),
    categories: (Array.isArray(q?.categories) ? q.categories : []).filter((c) => (CATEGORIES as readonly string[]).includes(c)),
    exclude_cautionary: q?.exclude_cautionary !== false,
    timing: q?.timing === "evergreen" || q?.timing === "window" ? q.timing : "any",
    max_difficulty: diff ? Math.min(5, Math.max(1, Math.round(diff))) : null,
    evidence: q?.evidence === "verified_only" || q?.evidence === "founder_or_better" ? q.evidence : "any",
    tools: (Array.isArray(q?.tools) ? q.tools : []).filter((t) => (TOOL_KEYS as readonly string[]).includes(t)),
    topic_terms: cleanTerms(q?.topic_terms, 12),
    related_terms: cleanTerms(q?.related_terms, 10),
    soft_constraints: (Array.isArray(q?.soft_constraints) ? q.soft_constraints : [])
      .filter((t): t is string => typeof t === "string")
      .map((t) => t.replace(/\s+/g, " ").trim().slice(0, 80))
      .filter((t) => t.length >= 3)
      .slice(0, 5),
  };
}

/** 没有模型时的兜底:整句当主题词 */
export function fallbackQuery(question: string): LibraryQuery {
  const words = question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w));
  return cleanQuery({ intent: question.slice(0, 300), topic_terms: [...new Set(words)].slice(0, 10) });
}
const STOP = new Set(
  "about with that this what which have from they their them make makes making made money business businesses startup startups project projects idea ideas would could should there where when your into than then only just some more most show find give tell want need looking".split(" ")
);

export type Row = Awaited<ReturnType<typeof loadFilterRows>>[number];
export type FilterName = "rev" | "revmax" | "team" | "cat" | "caution" | "timing" | "diff" | "ev" | "tool";

const FILTERS: Record<FilterName, (q: LibraryQuery, p: Row) => boolean> = {
  rev: (q, p) => q.min_monthly_revenue_usd == null || (p.revenueMonthlyUsd ?? 0) >= q.min_monthly_revenue_usd,
  revmax: (q, p) => q.max_monthly_revenue_usd == null || (p.revenueMonthlyUsd != null && p.revenueMonthlyUsd <= q.max_monthly_revenue_usd),
  team: (q, p) => !q.team_sizes.length || q.team_sizes.includes(p.teamSize as LibraryQuery["team_sizes"][number]),
  cat: (q, p) => !q.categories.length || q.categories.includes(p.category),
  caution: (q, p) => !q.exclude_cautionary || !p.category.includes("Cautionary"),
  timing: (q, p) => q.timing === "any" || p.timing.startsWith(q.timing === "window" ? "⏳" : "🌲"),
  diff: (q, p) => q.max_difficulty == null || p.difficultyDots == null || p.difficultyDots <= q.max_difficulty,
  ev: (q, p) =>
    q.evidence === "any" ||
    (q.evidence === "verified_only" ? p.evidence.startsWith("✅") : p.evidence.startsWith("✅") || p.evidence.startsWith("🗣")),
  tool: (q, p) => !q.tools.length || q.tools.some((t) => p.tools?.includes(t)),
};

/** 放宽顺序:先放最"软"的(类别、难度、窗口期),收入下限最后才放 */
const RELAX_ORDER: FilterName[] = ["cat", "tool", "diff", "timing", "team", "revmax", "ev", "rev"];

export const FILTER_LABEL: Record<FilterName, string> = {
  rev: "revenue floor",
  revmax: "revenue ceiling",
  team: "team size",
  cat: "category",
  caution: "cautionary tales",
  timing: "timing",
  diff: "difficulty",
  ev: "evidence level",
  tool: "built with",
};

/**
 * 这个问题里实际启用了哪些条件。
 * 有主题词时,类别和工具不当硬条件用:实测 "Chrome extensions that make money" 会被理解成类别 = Platform Plugin,
 * 把归在 Simple Tool / SaaS 下的真扩展(CSS Scan、Email Extractor)全筛掉。主题词 + 第二步判断已经管住了贴不贴题。
 */
export function activeFilters(q: LibraryQuery): FilterName[] {
  const on: FilterName[] = [];
  const topical = q.topic_terms.length > 0;
  if (q.min_monthly_revenue_usd != null) on.push("rev");
  if (q.max_monthly_revenue_usd != null) on.push("revmax");
  if (q.team_sizes.length) on.push("team");
  if (q.categories.length && !topical) on.push("cat");
  if (q.timing !== "any") on.push("timing");
  if (q.max_difficulty != null) on.push("diff");
  if (q.evidence !== "any") on.push("ev");
  if (q.tools.length && !topical) on.push("tool");
  return on;
}

const usd = (n: number) => (n >= 1_000_000 ? `$${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `$${+(n / 1000).toFixed(1)}K` : `$${n}`);

/** 人话版条件,结果页的"Understood as"小标签 */
export function describeQuery(q: LibraryQuery): string[] {
  const out: string[] = [];
  if (q.min_monthly_revenue_usd != null && q.max_monthly_revenue_usd != null) out.push(`${usd(q.min_monthly_revenue_usd)}–${usd(q.max_monthly_revenue_usd)}/mo`);
  else if (q.min_monthly_revenue_usd != null) out.push(`${usd(q.min_monthly_revenue_usd)}+/mo`);
  else if (q.max_monthly_revenue_usd != null) out.push(`Under ${usd(q.max_monthly_revenue_usd)}/mo`);
  if (q.team_sizes.length) out.push(q.team_sizes.map((t) => ({ solo: "One person", duo: "Two founders", team: "Small team", company: "Company" })[t]).join(" or "));
  const topical = q.topic_terms.length > 0;
  if (!topical) for (const c of q.categories) out.push(c.replace("⚠️ ", ""));
  if (q.timing !== "any") out.push(q.timing === "window" ? "Window open now" : "Evergreen");
  if (q.max_difficulty != null) out.push(`Difficulty ≤ ${q.max_difficulty}/5`);
  if (q.evidence !== "any") out.push(q.evidence === "verified_only" ? "Third-party verified" : "Founder-reported or verified");
  if (!topical) for (const t of q.tools) out.push(`Built with ${t}`);
  if (topical) out.push(`About: ${q.topic_terms.slice(0, 4).join(", ")}`);
  for (const c of q.soft_constraints) out.push(c.charAt(0).toUpperCase() + c.slice(1));
  return out;
}

type Fts = Map<string, { topic: number; all: number; strong: boolean }>;

/**
 * 全文检索打分。topic = 主题词的得分(>0 才算贴题),all = 主题词 + 相关词的得分(排序用)。
 * 每个词用 phraseto_tsquery(多词按短语、自动词干化),词与词之间是"或"。
 * 权重 {D,C,B,A} = 拆解正文 0.1、速览卡 0.4、一句话/类别 0.7、项目名/副标题 1.0。
 */
async function fts(topic: string[], related: string[]): Promise<Fts> {
  const out: Fts = new Map();
  const all = [...new Set([...topic, ...related])];
  if (!all.length) return out;
  const or = (terms: string[]) => sql.join(terms.map((t) => sql`phraseto_tsquery('english', ${t})`), sql` || `);
  // 两个 tsquery 在 CTE 里各算一次(参数只传一遍);|| 的优先级比 @@ 低,所以整体要括起来
  const res = await db.execute(sql`
    with q as (select (${or(topic.length ? topic : all)}) as topic, (${or(all)}) as allq)
    select p.slug,
           ts_rank('{0.1, 0.4, 0.7, 1.0}', p.search, q.topic, 1) as topic,
           ts_rank('{0.1, 0.4, 0.7, 1.0}', p.search, q.allq, 1) as allr,
           (p.search @@ q.topic) as on_topic,
           (ts_filter(p.search, '{a,b,c}') @@ q.topic) as strong
    from projects p, q
    where p.published = true and p.search @@ q.allq
  `);
  for (const r of res.rows as { slug: string; topic: number; allr: number; on_topic: boolean; strong: boolean }[]) {
    out.set(r.slug, { topic: r.on_topic ? Number(r.topic) : 0, all: Number(r.allr), strong: !!r.on_topic && !!r.strong });
  }
  return out;
}

/** strong = 主题词出现在项目名 / 一句话 / 速览卡里(不只是长正文里顺带提到);没有主题词时恒为 true */
export type Hit = { row: Row; score: number; misses: FilterName[]; strong: boolean };
export type SearchResult = {
  /** 全部条件都满足(且贴题)的,按相关度排 */
  strict: Hit[];
  /** 差一点的:只差一两个较软的条件(strict 不够时才给) */
  near: Hit[];
  /** 沾边的:满足全部条件、主题词没命中,但相关词命中了(只有传了 relatedMax 才给;Scout 用它把参照案例补够) */
  related: Hit[];
  /** 全库里满足结构化条件的有多少(不看主题) */
  filterMatches: number;
  hasTopic: boolean;
};

/**
 * 查库。有主题词时"贴题"是硬条件(主题词必须命中),没有主题词时只按条件筛、按库内排名排。
 * nearWhenBelow:strict 少于这个数时,补充"差一点"的行,最多补到 nearMax。
 */
export async function searchLibrary(
  q: LibraryQuery,
  opts: { nearWhenBelow?: number; nearMax?: number; relatedMax?: number } = {}
): Promise<SearchResult> {
  const { nearWhenBelow = 8, nearMax = 12, relatedMax = 0 } = opts;
  const [rows, scores] = await Promise.all([loadFilterRows(), fts(q.topic_terms, [...q.related_terms, ...q.tools.map((t) => t.replace(/-/g, " "))])]);
  const hasTopic = q.topic_terms.length > 0;
  const on = activeFilters(q);
  const names: FilterName[] = [...on, "caution"];
  const passes = (p: Row, skip: Set<FilterName>) => names.every((f) => skip.has(f) || FILTERS[f](q, p));
  const scoreOf = (p: Row) => scores.get(p.slug);
  const onTopic = (p: Row) => !hasTopic || (scoreOf(p)?.topic ?? 0) > 0;
  const relevance = (p: Row) => {
    const s = scoreOf(p);
    return s ? s.topic * 2 + s.all : 0;
  };
  const sort = (list: Hit[]) => list.sort((a, b) => b.score - a.score || a.row.rank - b.row.rank);

  const none = new Set<FilterName>();
  const filtered = rows.filter((p) => passes(p, none));
  const strong = (p: Row) => !hasTopic || !!scoreOf(p)?.strong;
  const strict = sort(filtered.filter(onTopic).map((row) => ({ row, score: relevance(row), misses: [], strong: strong(row) })));

  const near: Hit[] = [];
  if (strict.length < nearWhenBelow && on.length) {
    const seen = new Set(strict.map((h) => h.row.slug));
    const skip = new Set<FilterName>();
    for (const f of RELAX_ORDER) {
      if (near.length >= nearMax) break;
      if (!on.includes(f)) continue;
      skip.add(f);
      const batch = sort(
        rows
          .filter((p) => !seen.has(p.slug) && onTopic(p) && passes(p, skip))
          .map((row) => ({ row, score: relevance(row), misses: [...skip].filter((x) => !FILTERS[x](q, row)), strong: strong(row) }))
      );
      for (const h of batch) {
        if (near.length >= nearMax) break;
        seen.add(h.row.slug);
        near.push(h);
      }
    }
  }
  let related: Hit[] = [];
  if (relatedMax > 0 && hasTopic) {
    const taken = new Set([...strict, ...near].map((h) => h.row.slug));
    related = sort(
      filtered
        .filter((p) => !taken.has(p.slug) && (scoreOf(p)?.all ?? 0) > 0)
        .map((row) => ({ row, score: scoreOf(row)?.all ?? 0, misses: [], strong: false }))
    ).slice(0, relatedMax);
  }
  return { strict, near, related, filterMatches: filtered.length, hasTopic };
}

// ---------- 关键词检索(连接器用:不调模型,条件由对方的 AI 自己填) ----------

export type KeywordHit = { row: Row; score: number; allTerms: boolean };

/** 一句关键词 → 去掉虚词后的词(最多 12 个) */
export function keywordsOf(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.+#&'-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.'&-]+|[.'&-]+$/g, ""))
    .filter((w) => w.length >= 2 && !STOP.has(w) && !KEYWORD_STOP.has(w));
  return [...new Set(words)].slice(0, 12);
}
const KEYWORD_STOP = new Set("the and for are was were has had not but can all any its our out who how why per via use used using get got".split(" "));

/**
 * 连接器的检索:结构化条件(q,硬条件,类别和工具也算)在内存里筛,关键词走全文检索。
 * 排序:每个词都命中的在前,其次词出现在项目名 / 一句话 / 速览卡里的,再按全文检索得分、库内排名。
 * 没有关键词时只按条件筛,按库内排名排。
 */
export async function keywordSearch(text: string, q: LibraryQuery): Promise<{ hits: KeywordHit[]; filterMatches: number; words: string[] }> {
  const rows = await loadFilterRows();
  const filters: FilterName[] = [...activeFilters({ ...q, topic_terms: [] }), "caution"];
  const filtered = rows.filter((p) => filters.every((f) => FILTERS[f](q, p)));
  const words = keywordsOf(text);
  if (!words.length) {
    return { hits: filtered.map((row) => ({ row, score: 0, allTerms: true })).sort((a, b) => a.row.rank - b.row.rank), filterMatches: filtered.length, words };
  }
  const or = sql.join(words.map((w) => sql`plainto_tsquery('english', ${w})`), sql` || `);
  const res = await db.execute(sql`
    with q as (select (${or}) as anyq, plainto_tsquery('english', ${words.join(" ")}) as allq)
    select p.slug,
           ts_rank('{0.1, 0.4, 0.7, 1.0}', p.search, q.anyq, 1) as r,
           (numnode(q.allq) > 0 and p.search @@ q.allq) as all_terms,
           (ts_filter(p.search, '{a,b,c}') @@ q.anyq) as strong
    from projects p, q
    where p.published = true and p.search @@ q.anyq
  `);
  const by = new Map((res.rows as { slug: string; r: number; all_terms: boolean; strong: boolean }[]).map((r) => [r.slug, r]));
  const hits: (KeywordHit & { strong: boolean })[] = [];
  for (const row of filtered) {
    const m = by.get(row.slug);
    if (m) hits.push({ row, score: Number(m.r), allTerms: !!m.all_terms, strong: !!m.strong });
  }
  hits.sort((a, b) => Number(b.allTerms) - Number(a.allTerms) || Number(b.strong) - Number(a.strong) || b.score - a.score || a.row.rank - b.row.rank);
  return { hits: hits.map(({ row, score, allTerms }) => ({ row, score, allTerms })), filterMatches: filtered.length, words };
}

// ---------- 给模型看的文本 ----------

/** 按码点截断(不把 emoji / 汉字劈成半个) */
export function trim(s: string | null | undefined, n: number): string {
  if (!s) return "";
  const a = Array.from(String(s));
  return a.length > n ? a.slice(0, n - 1).join("") + "…" : a.join("");
}

export type CardExtra = { channels?: string[] | null };

/** 一行一个项目:slug、名字、类别、收入、团队、难度、证据、一句话、渠道 */
export function cardLine(p: Row, extra?: CardExtra, note?: string, label?: string): string {
  const ch = (extra?.channels ?? []).join(", ");
  return (
    `${note ? `(${note}) ` : ""}${label ?? `[${p.slug}]`} ${p.name} — ${trim(p.tagline, 140)} | ${p.category} | Revenue: ${trim(p.revenue ?? "n/a", 90)}` +
    ` | Team: ${p.teamSize ?? "unknown"}${p.team ? ` (${trim(p.team, 40)})` : ""} | Difficulty ${p.difficultyDots ?? "?"}/5 | ${p.timing} | ${p.evidence}` +
    ` | ${trim(p.oneLiner, 180)}${ch ? ` | Channels: ${trim(ch, 120)}` : ""}`
  );
}

/** 一批 slug 的获客渠道(速览卡里的 channels),给一行卡片用 */
export async function loadChannels(slugs: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!slugs.length) return out;
  const rows = await db
    .select({ slug: projects.slug, channels: sql<string[] | null>`${projects.quickCard}->'channels'` })
    .from(projects)
    .where(inArray(projects.slug, slugs));
  for (const r of rows) if (Array.isArray(r.channels)) out.set(r.slug, r.channels);
  return out;
}

export type Detail = {
  slug: string;
  quickCard: NonNullable<typeof projects.$inferSelect.quickCard> | null;
  deepDive: NonNullable<typeof projects.$inferSelect.deepDive> | null;
  credibility: string | null;
};

export async function loadDetails(slugs: string[]): Promise<Map<string, Detail>> {
  const out = new Map<string, Detail>();
  if (!slugs.length) return out;
  const rows = await db
    .select({ slug: projects.slug, quickCard: projects.quickCard, deepDive: projects.deepDive, credibility: projects.credibility })
    .from(projects)
    .where(inArray(projects.slug, slugs));
  for (const r of rows) out.set(r.slug, r);
  return out;
}

/**
 * 一个项目的"详细案例"块(约 1,200 token):一行卡片 + 结论 / 打法 / 风险 + 拆解第 6–10 节各取前 650 字
 * (商业模式、获客、技术实现、可复制性这几节;第 1–5 节是故事和背景,一行卡片里已经有要点)。
 */
export function detailBlock(p: Row, d: Detail | undefined): string {
  const q = d?.quickCard ?? {};
  const sections = (d?.deepDive ?? [])
    .filter((s) => s.num && ["06", "07", "08", "09", "10"].includes(s.num))
    .map((s) => `  ${s.title}: ${trim(s.content, 650)}`)
    .join("\n");
  return (
    `### [${p.slug}] ${p.name}\n${cardLine(p, { channels: q.channels })}\n` +
    `  Verdict: ${trim(q.verdict, 300)}\n  Playbook: ${trim((q.playbook ?? []).join(" / "), 400)}\n  Risks: ${trim((q.risks ?? []).join(" / "), 250)}\n${sections}`
  );
}

function median(a: number[]): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/** 全库概览(每个类别:数量、收入中位数、一两人团队占比、难度中位数)。纯由缓存行算出来,不查库。 */
export async function libraryOverview(): Promise<string> {
  const rows = await loadFilterRows();
  const lines = [
    `Library: ${rows.length} real startup case studies. Per category — count; median monthly revenue where known; share run by one or two people; median difficulty (1-5):`,
  ];
  const cats = [...new Set(rows.map((r) => r.category))];
  for (const cat of cats) {
    const cs = rows.filter((r) => r.category === cat);
    if (cs.length < 3) continue;
    const rev = cs.map((c) => c.revenueMonthlyUsd).filter((v): v is number => !!v);
    const small = cs.filter((c) => c.teamSize === "solo" || c.teamSize === "duo").length;
    const diff = cs.map((c) => c.difficultyDots).filter((v): v is number => !!v);
    lines.push(
      `- ${cat}: ${cs.length} cases; median $${median(rev) ?? "?"}/mo (${rev.length} with data); ${Math.round((100 * small) / cs.length)}% solo/duo; difficulty ${median(diff) ?? "?"}`
    );
  }
  const ev = (prefix: string) => rows.filter((r) => r.evidence.startsWith(prefix)).length;
  lines.push(
    `Evidence levels: ${ev("✅")} third-party verified, ${ev("🗣")} founder-reported, ${ev("📎")} creator-relayed, ${ev("🔮")} unproven. ` +
      `Tiers: ${rows.filter((r) => r.tier.startsWith("Tier 1")).length} Tier 1 (copy now), ${rows.filter((r) => r.tier.startsWith("Tier 2")).length} Tier 2 (replicable), ${rows.filter((r) => r.tier.startsWith("Tier 3")).length} Tier 3 (watch).`
  );
  return lines.join("\n");
}
