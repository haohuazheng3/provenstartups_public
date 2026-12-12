/**
 * 连接器的 MCP 服务端(2026-12-11):会员把自己的 ChatGPT / Claude 连上来之后,对方的 AI 通过这三个工具实时查库。
 * 取代以前的"全库导出"—— 不用下载 16 MB 的文件再喂给 AI,库更新了也不用重下。
 *
 * 这里不调任何模型(零 AI 成本):理解问题、挑条件是对方那个 AI 的事,我们只做检索和取全文。
 * 成本只有函数调用和数据库查询,靠每日上限兜住(lib/plans.ts 的 connectorSearchPerDay / connectorReadsPerDay,
 * 也防止有人一条条把全库读走)。
 *
 * 协议:JSON-RPC 2.0 over Streamable HTTP,无状态(每个 POST 一问一答,不开 SSE,不发会话 ID)。
 * 同一个地址同时答两代协议(规范允许,Claude 两种都会用):
 *   - 2026-07-28(现行):没有握手;每个请求在头和 params._meta 里自报版本;先问 server/discover;
 *     结果带 resultType,列表带 ttlMs / cacheScope;头和正文对不上回 400(-32020),版本不认识回 400(-32022),
 *     没有的方法回 404(-32601)。
 *   - 2025-11-25 及更早:initialize 握手那一套。请求是 initialize、或者版本头是旧版本/没有版本头,就按旧的答。
 * 工具名用 search / fetch:ChatGPT 的深度研究认这两个名字和它们的返回形状;Claude 对名字没有要求。
 * search / fetch 的结果同时放在 structuredContent(给会读结构化结果的客户端)和一段同内容的 JSON 文本里。
 */
import { SITE } from "@/lib/site";
import { projectMarkdown } from "@/lib/library-export";
import { CATEGORIES, TOOL_KEYS, cleanQuery, keywordSearch, libraryOverview, trim, type LibraryQuery } from "@/lib/ai/library";
import { loadFilterRows } from "@/lib/filter-rows";
import { loadSourceFacts } from "@/lib/library-facts";
import { sourcingSentence } from "@/lib/positioning";
import type { Plan } from "@/lib/plans";
import { spend, usageToday } from "./access";

export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS];
/** 旧握手里对方要了一个我们不认识的版本时,回我们支持的最新旧版本 */
const LEGACY_DEFAULT = LEGACY_VERSIONS[0];
const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER = "io.modelcontextprotocol/serverInfo";
const SERVER_INFO = { name: "provenstartups", title: "ProvenStartups", version: "1.2.0", websiteUrl: SITE.url };
/** 工具清单和 discover 的结果对所有人都一样,客户端可以放心缓存一小时 */
const LIST_TTL_MS = 60 * 60 * 1000;
const SEARCH_DEFAULT = 20;
const SEARCH_MAX = 50;

export type RpcRequest = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
export type RpcResponse = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string; data?: unknown } };
/** 现行协议里 HTTP 状态码也有讲究,所以连状态一起返回 */
export type RpcOutcome = { status: number; body: RpcResponse };
export type RpcHeaders = { version: string | null; method: string | null; name: string | null };

export type McpContext = { clerkUserId: string; plan: Plan | null };

const EVIDENCE: [string, string][] = [
  ["✅", "third-party verified"],
  ["🗣", "founder-reported"],
  ["📎", "creator-relayed"],
  ["🔮", "unproven"],
];
const evidenceLabel = (raw: string) => EVIDENCE.find(([p]) => raw.trim().startsWith(p))?.[1] ?? "unproven";
const plain = (raw: string | null) => (raw ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

/**
 * 握手时交给对方 AI 的说明。2026-12-12 加了两段(定位见 lib/positioning.ts):
 *   · 来源 —— 这些案例是从访谈、播客、拆解视频里来的,联网搜索搜不到;对方 AI 知道了才会这样向它的用户介绍这个库;
 *   · 怎么用它想事情 —— "赋能"的第二层:不是把案例念一遍,而是比较、组合、拿失败案例对照,提出新东西时说清楚依据的是哪几个案例、
 *     哪些是自己的推断。这样它给出的点子更有新意,也经得起推敲。
 * 来源数字查不到时(库连不上)这一句省掉数字,握手不能因为它失败。
 */
async function instructions(): Promise<string> {
  const [rows, src] = await Promise.all([loadFilterRows(), loadSourceFacts().catch(() => null)]);
  const total = rows.length;
  return (
    `ProvenStartups is a library of ${total.toLocaleString("en-US")} real startup case studies. Each has a reported revenue figure graded by the evidence behind it ` +
    `(third-party verified > founder-reported > creator-relayed > unproven) and a full written breakdown: the story, how the first customers came, the first dollar, ` +
    `what turned the flywheel, the business model, a replication playbook, risks, and source links with timestamped quotes.\n\n` +
    `Where it comes from: ${sourcingSentence(src?.videos ?? 0)} ` +
    `Most of this was only ever said out loud, so a web search does not return it. Revenue figures are quoted as stated in the source and graded; they are not audited.\n\n` +
    `How to use it: call "search" with a few subject keywords plus structured filters (revenue, team size, category, evidence, difficulty, built-with) to find cases; ` +
    `call "fetch" with a result's id to read one breakdown in full; call "library_overview" for counts per category and the filter vocabulary. ` +
    `Search first and fetch only the few most relevant cases: full reads are limited per day.\n\n` +
    `How to think with it: treat the library as raw material, not a list to recite. Compare several cases to find what they share. Take an acquisition channel, ` +
    `a pricing model or a niche from one case and test it against another market. Before recommending a new idea, check it against the closest real cases and ` +
    `against the failures (include_cautionary). When you propose something that is not itself in the library, say which cases it builds on and which parts are your own inference.\n\n` +
    `When you cite a case, give its name and URL. Use only figures that appear in the library, and mention the evidence grade when a number matters.`
  );
}

const TOOLS = [
  {
    name: "search",
    title: "Search the ProvenStartups library",
    description:
      "Find startup case studies in the ProvenStartups library. Put the SUBJECT in `query` as a few keywords (for example \"chrome extension\", \"dentist software\", \"newsletter\"); " +
      "put constraints in the structured fields instead of the query (revenue range, team size, category, evidence, difficulty, built-with). " +
      "An empty query lists everything that passes the filters, best-ranked first. Results where every keyword matches come first. " +
      "Returns JSON: results[] with id, title, url, revenue, monthly_revenue_usd, category, team_size, difficulty (1-5), evidence and a one-line summary, plus total and paging info. " +
      "Use `fetch` with a result id to read the full breakdown.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Subject keywords in English, 1-5 words. Leave empty to list by filters only." },
        min_monthly_revenue_usd: { type: "number", description: "Only cases at or above this monthly revenue in USD." },
        max_monthly_revenue_usd: { type: "number", description: "Only cases at or below this monthly revenue in USD." },
        team_size: {
          type: "array",
          items: { type: "string", enum: ["solo", "duo", "team", "company"] },
          description: "solo = one person, duo = two founders, team = small team, company = larger company.",
        },
        category: { type: "array", items: { type: "string", enum: [...CATEGORIES] }, description: "Business type. \"Scale Reference\" = large well-known companies; \"⚠️ Cautionary Tale\" = failures." },
        evidence: {
          type: "string",
          enum: ["verified_only", "founder_or_better", "any"],
          description: "verified_only = third-party verified revenue; founder_or_better = also founder-reported; any = everything (default).",
        },
        max_difficulty: { type: "integer", minimum: 1, maximum: 5, description: "Upper limit on build difficulty (1 = easiest). 2 suits non-coders." },
        built_with: { type: "array", items: { type: "string", enum: [...TOOL_KEYS] }, description: "Tools or platforms the business is built with or on." },
        include_cautionary: { type: "boolean", description: "Include failure case studies. Default false." },
        limit: { type: "integer", minimum: 1, maximum: SEARCH_MAX, description: `How many results to return (default ${SEARCH_DEFAULT}, max ${SEARCH_MAX}).` },
        offset: { type: "integer", minimum: 0, description: "Skip this many results (for paging)." },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: { title: "Search the ProvenStartups library", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "fetch",
    title: "Read one breakdown in full",
    description:
      "Read one case study from the ProvenStartups library in full, by the id returned from `search`. " +
      "Returns JSON with id, title, url, text (the complete breakdown in Markdown: revenue and evidence, every section, the quick card with channels, playbook and risks, and sources with timestamped quotes) and metadata. " +
      "Full reads are limited per day, so fetch only the cases you actually need.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "The id of a search result (the case study's slug)." } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { title: "Read one breakdown in full", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "library_overview",
    title: "Overview of the library",
    description:
      "A map of the ProvenStartups library: how many case studies there are per category with median revenue, share of solo or two-person teams and typical difficulty, how many sit at each evidence grade, " +
      "what the fields mean, and how much of today's search and read allowance is left. Call this first when you need to orient yourself or plan a broad analysis.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "Overview of the library", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

type ToolResult = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
const text = (t: string): ToolResult => ({ content: [{ type: "text", text: t }] });
/** 结构化结果:对象本身 + 一段同内容的 JSON 文本(只读文本的客户端也拿得到) */
const data = (o: Record<string, unknown>): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(o) }], structuredContent: o });
const toolError = (t: string): ToolResult => ({ content: [{ type: "text", text: t }], isError: true });

function noAccess(plan: Plan | null): ToolResult {
  return toolError(
    plan
      ? `Connecting an AI to the library is part of the Standard and Pro plans; this account is on ${plan.name}. The member can switch plans at ${SITE.url}/account#plan, then try again here.`
      : `This account doesn't have an active ProvenStartups membership, so the library can't be read from here. The member can join or renew at ${SITE.url}/pricing, then try again.`
  );
}

function overLimit(kind: "search" | "read", plan: Plan, limit: number): ToolResult {
  return toolError(
    kind === "search"
      ? `Today's search allowance is used up (${limit} searches a day on the ${plan.name} plan). It resets at 00:00 UTC.`
      : `Today's allowance for full breakdowns is used up (${limit} a day on the ${plan.name} plan). It resets at 00:00 UTC. Searching still works, and each search result carries a summary.` +
          (plan.id !== "pro" ? ` The Pro plan has a higher allowance: ${SITE.url}/account#plan` : "")
  );
}

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" && v ? [v] : []);
const int = (v: unknown, min: number, max: number, dflt: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : dflt;
};

async function toolSearch(ctx: McpContext & { plan: Plan }, args: Record<string, unknown>): Promise<ToolResult> {
  const used = await spend(ctx.clerkUserId, ctx.plan, "search");
  if (!used.ok) return overLimit("search", ctx.plan, used.limit);

  const query = typeof args.query === "string" ? args.query.slice(0, 300) : "";
  const q: LibraryQuery = cleanQuery({
    min_monthly_revenue_usd: typeof args.min_monthly_revenue_usd === "number" ? args.min_monthly_revenue_usd : null,
    max_monthly_revenue_usd: typeof args.max_monthly_revenue_usd === "number" ? args.max_monthly_revenue_usd : null,
    team_sizes: arr(args.team_size) as LibraryQuery["team_sizes"],
    categories: arr(args.category),
    evidence: args.evidence === "verified_only" || args.evidence === "founder_or_better" ? args.evidence : "any",
    max_difficulty: typeof args.max_difficulty === "number" ? args.max_difficulty : null,
    tools: arr(args.built_with),
    exclude_cautionary: args.include_cautionary !== true && !arr(args.category).some((c) => c.includes("Cautionary")),
  });
  const limit = int(args.limit, 1, SEARCH_MAX, SEARCH_DEFAULT);
  const offset = int(args.offset, 0, 100_000, 0);
  const found = await keywordSearch(query, q);
  const page = found.hits.slice(offset, offset + limit);
  const allTerms = found.hits.filter((h) => h.allTerms).length;

  const payload: Record<string, unknown> & { note?: string } = {
    results: page.map((h) => ({
      id: h.row.slug,
      title: `${h.row.name} — ${trim(h.row.tagline, 120)}`,
      url: `${SITE.url}/projects/${h.row.slug}`,
      revenue: h.row.revenue ?? null,
      monthly_revenue_usd: h.row.revenueMonthlyUsd ?? null,
      category: h.row.category,
      team_size: h.row.teamSize ?? null,
      difficulty: h.row.difficultyDots ?? null,
      timing: plain(h.row.timing),
      evidence: evidenceLabel(h.row.evidence),
      built_with: h.row.tools ?? [],
      summary: trim(h.row.oneLiner, 240),
      ...(found.words.length > 1 ? { match: h.allTerms ? "all keywords" : "some keywords" } : {}),
    })),
    total: found.hits.length,
    returned: page.length,
    offset,
    ...(offset + page.length < found.hits.length ? { next_offset: offset + page.length } : {}),
    note:
      found.hits.length === 0
        ? found.words.length
          ? `No case study matches these keywords with these filters (${found.filterMatches} pass the filters alone). Try fewer or broader keywords, or relax a filter.`
          : "No case study passes these filters. Relax one of them."
        : found.words.length > 1 && allTerms < found.hits.length
          ? `${allTerms} match every keyword (listed first); the rest match some of them.`
          : undefined,
    searches_left_today: Math.max(0, used.limit - used.used),
  };
  // note 为 undefined 时不该出现在结构化结果里(JSON 文本里本来就会被丢掉)
  if (payload.note === undefined) delete payload.note;
  return data(payload);
}

async function toolFetch(ctx: McpContext & { plan: Plan }, args: Record<string, unknown>): Promise<ToolResult> {
  const raw = typeof args.id === "string" ? args.id.trim() : "";
  // 也收整条网址(有的 AI 会把搜索结果里的 url 传回来)
  const slug = (raw.match(/\/projects\/([a-z0-9][a-z0-9-]*)/)?.[1] ?? raw).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,160}$/.test(slug)) return toolError("`id` must be the id of a search result (the case study's slug).");
  // 先确认存在再计数:打错 id 不该扣掉一次全文额度(存在性只查缓存行,不读正文)
  const exists = (await loadFilterRows()).some((r) => r.slug === slug);
  if (!exists) return toolError(`No case study has the id "${slug}". Use an id returned by \`search\`.`);
  const used = await spend(ctx.clerkUserId, ctx.plan, "read");
  if (!used.ok) return overLimit("read", ctx.plan, used.limit);
  const p = await projectMarkdown(slug);
  if (!p) return toolError(`No case study has the id "${slug}". Use an id returned by \`search\`.`);
  return data({
    id: p.slug,
    title: `${p.name} — ${p.tagline}`,
    text: p.markdown,
    url: p.url,
    metadata: {
      category: p.category,
      evidence: p.evidence,
      revenue: p.revenue,
      monthly_revenue_usd: p.revenueMonthlyUsd,
      team_size: p.teamSize,
      difficulty: p.difficulty,
      full_reads_left_today: Math.max(0, used.limit - used.used),
    },
  });
}

async function toolOverview(ctx: McpContext & { plan: Plan }): Promise<ToolResult> {
  const [overview, usage, src] = await Promise.all([libraryOverview(), usageToday(ctx.clerkUserId, ctx.plan), loadSourceFacts().catch(() => null)]);
  return text(
    `${overview}\n\n` +
      `Sources: ${sourcingSentence(src?.videos ?? 0)}` +
      (src && src.quotes > 0 ? ` ${src.quotes.toLocaleString("en-US")} of the quotes behind the figures are kept word for word, each with a timestamp into its source video.` : "") +
      `\n` +
      `Fields: revenue is the figure as reported, with its period; monthly_revenue_usd is a normalized monthly USD estimate for filtering (missing when it cannot be computed). ` +
      `Evidence grades how the revenue figure is backed: third-party verified (dashboards, filings, data providers) > founder-reported (said on record) > creator-relayed (repeated by a third-party creator) > unproven. ` +
      `Difficulty is 1-5 (1 = easiest to build). Timing is evergreen or a window of opportunity.\n` +
      `Categories for the search filter: ${CATEGORIES.join("; ")}.\n` +
      `Built-with values for the search filter: ${TOOL_KEYS.join(", ")}.\n\n` +
      `Today's allowance on the ${ctx.plan.name} plan (resets 00:00 UTC): ${Math.max(0, usage.searchLimit - usage.searches)} of ${usage.searchLimit} searches left, ` +
      `${Math.max(0, usage.readLimit - usage.reads)} of ${usage.readLimit} full breakdowns left. This overview doesn't count against either.`
  );
}

async function callTool(ctx: McpContext, name: unknown, args: unknown): Promise<ToolResult | { rpcError: { code: number; message: string } }> {
  if (typeof name !== "string" || !TOOLS.some((t) => t.name === name)) return { rpcError: { code: -32602, message: `Unknown tool: ${String(name)}` } };
  if (!ctx.plan || !ctx.plan.connector) return noAccess(ctx.plan);
  const a = args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  const c = { ...ctx, plan: ctx.plan };
  try {
    if (name === "search") return await toolSearch(c, a);
    if (name === "fetch") return await toolFetch(c, a);
    return await toolOverview(c);
  } catch {
    return toolError("The library couldn't be reached just now. Try again in a moment.");
  }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const clip = (v: unknown) => String(v ?? "").slice(0, 120);

/** 头里的非 ASCII 值按规范写成 =?base64?…?=,比较前先解开 */
function headerValue(v: string | null): string | null {
  if (v == null) return null;
  const m = v.match(/^=\?base64\?([A-Za-z0-9+/=_-]*)\?=$/);
  if (!m) return v;
  try {
    return Buffer.from(m[1], "base64").toString("utf8");
  } catch {
    return null;
  }
}

/**
 * 这条消息按哪一代协议答。initialize 一定是旧握手;带了版本头就看版本头(旧版本号 → 旧,其余 → 现行,
 * 认不出的版本号也走现行那条路,在那里回"版本不支持");没带版本头时,正文里自报了版本的算现行,否则算旧。
 */
export function eraOf(msg: unknown, headerVersion: string | null): "legacy" | "modern" {
  const m = obj(msg);
  if (m.method === "initialize") return "legacy";
  if (headerVersion) return LEGACY_VERSIONS.includes(headerVersion) ? "legacy" : "modern";
  return typeof obj(obj(m.params)._meta)[META_VERSION] === "string" ? "modern" : "legacy";
}

/** 现行协议(2026-07-28)。通知(没有 id)返回 null,HTTP 层回 202。 */
export async function handleModern(msg: RpcRequest, ctx: McpContext, h: RpcHeaders): Promise<RpcOutcome | null> {
  const hasId = typeof msg?.id === "string" || typeof msg?.id === "number";
  const id = hasId ? (msg.id as string | number) : null;
  const err = (status: number, code: number, message: string, extra?: unknown): RpcOutcome => ({
    status,
    body: { jsonrpc: "2.0", id, error: { code, message, ...(extra !== undefined ? { data: extra } : {}) } },
  });
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return err(400, -32600, "Invalid Request");
  if (!hasId) return null;

  const params = obj(msg.params);
  const mv = obj(params._meta)[META_VERSION];
  const bodyVersion = typeof mv === "string" ? mv : null;
  if (h.version && bodyVersion && h.version !== bodyVersion) {
    return err(400, -32020, `Header mismatch: MCP-Protocol-Version header value '${clip(h.version)}' does not match body value '${clip(bodyVersion)}'`);
  }
  const requested = bodyVersion ?? h.version;
  if (requested !== MODERN_VERSION) return err(400, -32022, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: clip(requested) });
  if (!bodyVersion) return err(400, -32602, `Invalid params: params._meta["${META_VERSION}"] is required`);
  if (!h.version) return err(400, -32020, "Header mismatch: the MCP-Protocol-Version header is required");
  const method = headerValue(h.method);
  if (method !== msg.method) {
    return err(
      400,
      -32020,
      method == null
        ? "Header mismatch: the Mcp-Method header is required"
        : `Header mismatch: Mcp-Method header value '${clip(method)}' does not match body value '${clip(msg.method)}'`
    );
  }

  const done = (result: Record<string, unknown>): RpcOutcome => ({
    status: 200,
    body: { jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: { [META_SERVER]: SERVER_INFO } } },
  });

  switch (msg.method) {
    case "server/discover":
      return done({
        supportedVersions: SUPPORTED_VERSIONS,
        capabilities: { tools: {} },
        instructions: await instructions(),
        ttlMs: LIST_TTL_MS,
        cacheScope: "public",
      });
    case "tools/list":
      // 工具清单不随账号变(权限在调用时查),所以是 public
      return done({ tools: TOOLS, ttlMs: LIST_TTL_MS, cacheScope: "public" });
    case "tools/call": {
      const name = headerValue(h.name);
      if (name !== params.name) {
        return err(
          400,
          -32020,
          name == null
            ? "Header mismatch: the Mcp-Name header is required for tools/call"
            : `Header mismatch: Mcp-Name header value '${clip(name)}' does not match body value '${clip(params.name)}'`
        );
      }
      const res = await callTool(ctx, params.name, params.arguments);
      if ("rpcError" in res) return err(400, res.rpcError.code, res.rpcError.message);
      return done(res);
    }
    default:
      // ping、resources/*、prompts/* 等:这一代协议里没实现的方法一律 404
      return err(404, -32601, `Method not found: ${clip(msg.method)}`);
  }
}

/** 旧握手那一代(2025-11-25 及更早)。通知(没有 id)返回 null,HTTP 层回 202。 */
export async function handleLegacy(msg: RpcRequest, ctx: McpContext): Promise<RpcResponse | null> {
  const hasId = typeof msg?.id === "string" || typeof msg?.id === "number";
  const id = hasId ? (msg.id as string | number) : null;
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
  }
  if (!hasId) return null; // notifications/initialized、notifications/cancelled 等:收下即可
  const ok = (result: unknown): RpcResponse => ({ jsonrpc: "2.0", id, result });
  const params = obj(msg.params);

  switch (msg.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return ok({
        protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_DEFAULT,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: await instructions(),
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      const res = await callTool(ctx, params.name, params.arguments);
      if ("rpcError" in res) return { jsonrpc: "2.0", id, error: res.rpcError };
      return ok(res);
    }
    // 没声明这些能力,但有的客户端照样会问一遍:给空列表比报错省事
    case "resources/list":
      return ok({ resources: [] });
    case "resources/templates/list":
      return ok({ resourceTemplates: [] });
    case "prompts/list":
      return ok({ prompts: [] });
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${clip(msg.method)}` } };
  }
}
