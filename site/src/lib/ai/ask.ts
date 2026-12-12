/**
 * 问库(Ask the library):会员用一句话描述要找什么,列出库里**所有**符合的项目(站长 2026-12-11 定:
 * "不是只能五到十个项目,只要符合要求的全部展示出来")。
 *
 * 流程:① luna 把问题变成条件 + 主题词(lib/ai/library.ts 的 understand)→ ② 条件筛 + 全文检索 →
 * ③ 有主题词时,luna 再看一遍靠前的候选,去掉只是顺口提到、其实不贴题的,并给最贴的几个写一句理由。
 * 纯条件类问题(没有主题词)不走第 ③ 步:条件是精确的,命中即符合;这时有收入数字的排前面。
 * 贴题的不到 3 个时,第 ③ 步顺带挑出"同一主题、但不是要的那种"的(写明差在哪),结果页不至于空着
 * (2026-12-11 实测:"apps for pet owners" 库里没有宠物应用,但有月入 $30K 的宠物礼品店,原来整页是空的)。
 * 一问 $0.0002(纯条件)到 $0.005(要逐个核对三批候选),2026-12-11 实测。结果存在 ai_usage.meta,目录页 ?ask=<public_id> 读它渲染,重看不再花钱。
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { aiUsage, db } from "@/db";
import { loadFilterRows } from "@/lib/filter-rows";
import { respondJson, type JsonSchema } from "./openai";
import {
  FILTER_LABEL,
  cardLine,
  describeQuery,
  fallbackQuery,
  loadChannels,
  searchLibrary,
  trim,
  understand,
  type FilterName,
  type Hit,
  type LibraryQuery,
  type Row,
} from "./library";

export const ASK_MIN = 3;
export const ASK_MAX = 300;
/** 第 ③ 步一批给模型看多少个候选(再多,输出变长、等待变久),最多并行几批。排在这之后的只是正文里顺带提到,不再展示 */
const JUDGE_WINDOW = 60;
// 2026-12-11 从 2 批加到 3 批:"通过冷邮件卖的 SaaS"这类只有软要求的问题,符合的散在 487 个 SaaS 里,只看前 120 个会漏
const JUDGE_BATCHES = 3;
const WHY_MAX = 8;
/** 贴题的少于这个数时,才列"同一主题、但不是要的那种",最多列几个 */
const CLOSE_BELOW = 3;
const CLOSE_MAX = 8;

export type AskResult = {
  v: 1;
  q: string;
  intent: string;
  language: string;
  chips: string[];
  /** 全部符合的项目,按相关度排 */
  slugs: string[];
  /** 满足全部硬条件、但没逐个核对软要求的(软要求见 unchecked);只有条件命中太多、第二步看不完时才有 */
  rest: string[];
  unchecked: string[];
  /** 差一点的:slug + 差在哪 */
  near: { slug: string; misses: string[] }[];
  /** 同一主题、但不是要的那种(贴题的不到 3 个时才有):slug + 一句话说差在哪。2026-12-11 加,老结果没有这个字段 */
  close?: { slug: string; gap: string }[];
  /** 最贴的几个为什么符合(slug → 一句话) */
  why: Record<string, string>;
  /** 条件满足不了时的一句实话 */
  caveat: string;
  /** 库里满足结构化条件的总数(不看主题) */
  filterMatches: number;
};

const JUDGE_SCHEMA: JsonSchema = {
  name: "library_fit",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["fits", "why", "close", "caveat"],
    properties: {
      fits: { type: "array", items: { type: "integer" } },
      why: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["n", "reason"],
          properties: { n: { type: "integer" }, reason: { type: "string" } },
        },
      },
      close: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["n", "gap"],
          properties: { n: { type: "integer" }, gap: { type: "string" } },
        },
      },
      caveat: { type: "string" },
    },
  },
};

const JUDGE_INSTRUCTIONS = `You are the research assistant of ProvenStartups, a library of real startup case studies. A member asked a question; a search produced the candidate list below (one numbered line per project).

Return:
- fits: the numbers of EVERY candidate that genuinely matches what the member asked for, best match first. Keep all real matches — do not cap the list. Drop candidates that only mention the subject in passing, are about something else, or clearly break a requirement on the "Also required" line (for example the member wants no paid ads and the line's channels are paid ads). When a line simply does not say, keep it. A requirement about how the business gets customers is met when the line's "Channels" list includes that channel, even as one of several; when the line lists its channels and that one is not among them, drop the candidate. Do not drop a candidate for a missing or small revenue figure unless the member set a revenue floor. Lines marked "(near: misses …)" fail a stated constraint: keep them only if they are otherwise on subject.
- why: follow the "Reasons" line. Each reason is one sentence of at most 28 words that cites concrete facts from the candidate's line (revenue, team, channel, difficulty) and ties them to the request.
- close: an empty list unless fewer than 3 candidates fit. Then: up to 8 candidates that are about the member's subject but are not what was asked for (for example the right audience but a different kind of product), closest first, never one already in fits. gap: at most 8 words naming what is different, for example "an online store, not an app".
- If the input has a "Named in the request" line and the member asks for cases similar to it, a fit is a case with the same kind of product, customer or business model; leave the named case itself out of fits and close.
- caveat: one short sentence if part of the request cannot be met or cannot be checked from the candidates (for example nothing reaches the revenue asked for); otherwise an empty string.

Write "reason", "gap" and "caveat" in the language named on the "Answer language" line.`;

type Judged = { fits: number[]; why: { n: number; reason: string }[]; close: { n: number; gap: string }[]; caveat: string };

/**
 * 问题里点了库里某个项目的名字("something like Bank Statement Converter")时,把它是做什么的告诉模型 ——
 * 不然模型只能照名字找,结果只有它自己(2026-12-11 实测)。名字取破折号 / 括号前的那段;
 * 单个词的名字要 8 个字符以上才算(Finch、Streak 这类常用词不算),最多认 2 个。
 */
export function namedCases(question: string, rows: Row[]): { rows: Row[]; similar: boolean } {
  const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const q = flat(question);
  const out: { row: Row; len: number; similar: boolean }[] = [];
  for (const row of rows) {
    const short = flat(row.name.split(/\s[—–·(|:]|\s-\s|,/)[0]);
    if (short.length < (short.includes(" ") ? 6 : 8)) continue;
    // short 只含字母、数字和空格(flat 之后),可以直接拼进正则;前后不能紧挨着英文字母或数字(中文可以紧挨着)
    const m = new RegExp("(?<![a-z0-9])" + short + "(?![a-z0-9])").exec(q);
    if (m) out.push({ row, len: short.length, similar: CUE_BEFORE.test(q.slice(0, m.index).trimEnd()) });
  }
  const top = out.sort((x, y) => y.len - x.len).slice(0, 2);
  return { rows: top.map((o) => o.row), similar: top.length > 0 && (CUE_ANY.test(q) || top.some((o) => o.similar)) };
}

/**
 * 问的是"像它的别的项目"(不列它自己),还是它本身(它排第一)。
 * like 只在紧挨着名字前面时才算("something like X");"I'd like to know how X got users"问的是 X 本身。
 */
const CUE_BEFORE = /(?:^| )(?:like|such as|same as|comparable to|vs|versus)(?: the| an| a)?$|像$/;
const CUE_ANY = /\b(?:similar|alternatives?|competitors?|clones?)\b|类似|相似|同类|竞品|替代/;

const namedLine = (p: Row) => "- " + p.name + " — " + trim(p.tagline, 140) + " | " + p.category + " | " + trim(p.oneLiner, 180);

export type AskRun = { result: AskResult; costMicros: number; tokensIn: number; tokensOut: number; ms: number };

export async function runAsk(question: string): Promise<AskRun> {
  const t0 = Date.now();
  let cost = 0;
  let tin = 0;
  let tout = 0;

  const { rows: named, similar } = namedCases(question, await loadFilterRows());
  const namedText = named.map(namedLine).join("\n");
  let query: LibraryQuery;
  try {
    const u = await understand(question, named.length ? "Cases named in the request:\n" + namedText : undefined);
    query = u.data;
    cost += u.costMicros;
    tin += u.usage.input;
    tout += u.usage.output;
  } catch {
    // 模型不通时退回"整句当主题词":结果粗一些,但不至于白板
    query = fallbackQuery(question);
  }

  const found = await searchLibrary(query);
  // 主题词出现在项目名 / 一句话 / 速览卡里的排前面,只在正文里提到的排后面
  let strict = [...found.strict].sort((a, b) => Number(b.strong) - Number(a.strong));
  let near = found.near;
  let rest: Hit[] = [];
  const why: Record<string, string> = {};
  let caveat = "";
  let close: { slug: string; gap: string }[] = [];
  /** 第 ③ 步排过序了吗(排过就照模型的顺序) */
  let ranked = false;
  const soft = query.soft_constraints;

  // 第 ③ 步:有主题词(要判断贴不贴题)或有结构化字段表达不了的软要求(要逐个看)时才跑。
  // 候选按 JUDGE_WINDOW 一批、最多 JUDGE_BATCHES 批并行看(等待时间不随批数增加)。
  if ((found.hasTopic || soft.length > 0) && strict.length + near.length > 0) {
    const pool: Hit[] = [...strict, ...near].slice(0, JUDGE_WINDOW * JUDGE_BATCHES);
    const batches: Hit[][] = [];
    for (let i = 0; i < pool.length; i += JUDGE_WINDOW) batches.push(pool.slice(i, i + JUDGE_WINDOW));
    const channels = await loadChannels(pool.map((h) => h.row.slug));
    const judgeBatch = async (batch: Hit[], bi: number) => {
      // 候选用序号指代(不用 slug):输出短得多,等待时间少三成
      const lines = batch.map((h, i) =>
        cardLine(h.row, { channels: channels.get(h.row.slug) }, h.misses.length ? `near: misses ${h.misses.map((m) => FILTER_LABEL[m]).join(", ")}` : undefined, `#${i + 1}`)
      );
      return respondJson<Judged>({
        model: "gpt-6-luna",
        instructions: JUDGE_INSTRUCTIONS,
        input:
          `Answer language: ${query.language}\nMember request: ${question}\n` +
          (soft.length ? `Also required: ${soft.join("; ")}\n` : "") +
          (named.length
            ? (similar ? "Named in the request (the member already knows these and wants similar ones):\n" : "Named in the request:\n") + namedText + "\n"
            : "") +
          `Reasons: ${bi === 0 ? `give a reason for the best ${WHY_MAX} of the candidates you keep (fewer if fewer fit)` : "none — return why as an empty list"}\n` +
          `\nCandidates (${lines.length}):\n${lines.join("\n")}`,
        effort: "low", // 实测 none 快三倍,但会把"没写明"的也删掉(139 个里只留 33 个,low 留 84 个)
        maxOutputTokens: 4000,
        schema: JUDGE_SCHEMA,
        timeoutMs: 45_000,
      });
    };
    const settled = await Promise.allSettled(batches.map(judgeBatch));
    const judgedSlugs = new Set<string>(); // 模型看过的
    const order = new Map<string, number>(); // 模型认可的,值 = 排名
    const closeBy = new Map<string, string>(); // 同一主题、但不是要的那种:slug → 差在哪
    settled.forEach((r, bi) => {
      if (r.status !== "fulfilled") return;
      const j = r.value;
      cost += j.costMicros;
      tin += j.usage.input;
      tout += j.usage.output;
      const batch = batches[bi];
      for (const h of batch) judgedSlugs.add(h.row.slug);
      const slugAt = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= batch.length ? batch[n - 1].row.slug : null);
      let k = 0;
      for (const n of j.data.fits ?? []) {
        const slug = slugAt(n);
        if (slug && !order.has(slug)) order.set(slug, bi * 1000 + k++);
      }
      for (const w of j.data.why ?? []) {
        const slug = slugAt(w?.n);
        if (slug && order.has(slug) && typeof w.reason === "string" && Object.keys(why).length < WHY_MAX) why[slug] = w.reason.trim().slice(0, 300);
      }
      for (const c of j.data.close ?? []) {
        const slug = slugAt(c?.n);
        if (slug && typeof c.gap === "string" && c.gap.trim() && !closeBy.has(slug)) closeBy.set(slug, c.gap.trim().slice(0, 80));
      }
    });
    // 实话只取最靠前那一批的:后面几批候选本来就不贴,它们的"没有一个符合"说的是自己那一批,
    // 放到整页上就和前面列出的结果打架(2026-12-11 实测:列了 18 个靠 Reddit 起量的应用,下面却写"没有一个提到 Reddit")
    const lead = settled.find((r) => r.status === "fulfilled");
    if (lead?.status === "fulfilled" && typeof lead.value.data.caveat === "string") caveat = lead.value.data.caveat.trim().slice(0, 300);
    ranked = judgedSlugs.size > 0;
    const kept = (list: Hit[]) => list.filter((h) => order.has(h.row.slug)).sort((a, b) => order.get(a.row.slug)! - order.get(b.row.slug)!);
    const unjudged = strict.filter((h) => !judgedSlugs.has(h.row.slug));
    strict = kept(strict);
    near = kept(near);
    if (found.hasTopic) {
      // 有主题词时,没看过的(排在两批之后)不展示。只有一批都没调用成功时,退回"主题词出现在项目名 / 一句话 / 速览卡里"这条硬标准,免得白板
      if (!judgedSlugs.size) strict = unjudged.filter((h) => h.strong).slice(0, JUDGE_WINDOW);
    } else {
      // 纯条件 + 软要求:没看过的也满足全部硬条件,只是软要求没逐个核对 —— 单独列出来并说明
      rest = unjudged;
    }
    if (strict.length < CLOSE_BELOW) {
      close = [...closeBy]
        .filter(([slug]) => !order.has(slug))
        .slice(0, CLOSE_MAX)
        .map(([slug, gap]) => ({ slug, gap }));
    }
  }
  // 没经过第 ③ 步排序的(纯条件类问题):有收入数字的排前面。站的卖点是"带凭据的点子",没披露收入的不该占着前几行
  // (2026-12-11 实测:"chrome extensions making money" 前三个都没有收入数字)。两段内部顺序不变。
  if (!ranked) {
    const known = (h: Hit) => h.row.revenueMonthlyUsd != null;
    strict = [...strict.filter(known), ...strict.filter((h) => !known(h))];
  }
  // 点了名的项目:问"像它的"时不列它自己;只写了名字(或在问它)时,它自己排第一
  if (named.length) {
    const namedSlugs = new Set(named.map((r) => r.slug));
    const drop = (list: Hit[]) => list.filter((h) => !namedSlugs.has(h.row.slug));
    strict = drop(strict);
    near = drop(near);
    rest = drop(rest);
    close = close.filter((c) => !namedSlugs.has(c.slug));
    if (!similar) strict = [...named.map((row): Hit => ({ row, score: 0, misses: [], strong: true })), ...strict];
  }

  const result: AskResult = {
    v: 1,
    q: question,
    intent: query.intent,
    language: query.language,
    chips: describeQuery(query),
    slugs: strict.map((h) => h.row.slug),
    rest: rest.map((h) => h.row.slug),
    unchecked: rest.length ? soft : [],
    near: near.map((h) => ({ slug: h.row.slug, misses: h.misses.map((m: FilterName) => FILTER_LABEL[m]) })),
    ...(close.length ? { close } : {}),
    why,
    caveat,
    filterMatches: found.filterMatches,
  };
  return { result, costMicros: cost, tokensIn: tin, tokensOut: tout, ms: Date.now() - t0 };
}

function isAskResult(v: unknown): v is AskResult {
  return !!v && typeof v === "object" && (v as AskResult).v === 1 && Array.isArray((v as AskResult).slugs);
}

/** 读一条已保存的问库结果。只有本人(或站长)能读。 */
export async function loadAsk(publicId: string, clerkUserId: string, isAdmin: boolean): Promise<AskResult | null> {
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(publicId)) return null;
  const [row] = await db
    .select({ clerkUserId: aiUsage.clerkUserId, meta: aiUsage.meta })
    .from(aiUsage)
    .where(and(eq(aiUsage.publicId, publicId), eq(aiUsage.kind, "ask"), eq(aiUsage.status, "done")))
    .limit(1);
  if (!row || (row.clerkUserId !== clerkUserId && !isAdmin)) return null;
  return isAskResult(row.meta) ? row.meta : null;
}

/** 最近问过的几条(输入框下面的"Recent"),不含结果本身 */
export async function recentAsks(clerkUserId: string, limit = 5): Promise<{ id: string; q: string; count: number }[]> {
  const rows = await db
    .select({
      id: aiUsage.publicId,
      q: sql<string>`${aiUsage.meta}->>'q'`,
      count: sql<number>`coalesce(jsonb_array_length(${aiUsage.meta}->'slugs'), 0)::int`,
    })
    .from(aiUsage)
    .where(and(eq(aiUsage.clerkUserId, clerkUserId), eq(aiUsage.kind, "ask"), eq(aiUsage.status, "done")))
    .orderBy(desc(aiUsage.id))
    .limit(limit * 2);
  const seen = new Set<string>();
  const out: { id: string; q: string; count: number }[] = [];
  for (const r of rows) {
    const key = (r.q ?? "").trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ id: r.id, q: r.q, count: r.count });
    if (out.length >= limit) break;
  }
  return out;
}
