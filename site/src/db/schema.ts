import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  date,
  primaryKey,
} from "drizzle-orm/pg-core";

// ---------- content ----------
export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    rank: integer("rank").notNull(),
    tier: text("tier").notNull(), // Tier 1 · Copy This Now / Tier 2 · Replicable / Tier 3 · Watch the Space
    category: text("category").notNull(),
    timing: text("timing").notNull(), // 🌲 Evergreen / ⏳ Window of Opportunity
    evidence: text("evidence").notNull(),
    name: text("name").notNull(),
    tagline: text("tagline").notNull(),
    revenue: text("revenue"),
    team: text("team"),
    // 项目实际所在地(从字幕内容判断,不是搜索关键词的语言)。老项目为空。
    region: text("region"),
    difficultyDots: integer("difficulty_dots"),
    oneLiner: text("one_liner"),
    scores: jsonb("scores").$type<{
      tech?: number;
      acquisition?: number;
      capital?: number;
      competition?: number;
      validation?: number;
    }>(),
    potentialStars: integer("potential_stars"),
    deepDive: jsonb("deep_dive").$type<
      { num: string | null; title: string | null; content: string | null }[]
    >(),
    quickCard: jsonb("quick_card").$type<{
      acquisition?: string[] | null;
      playbook?: string[] | null;
      risks?: string[] | null;
      verdict?: string | null;
      channels?: string[] | null;
    }>(),
    credibility: text("credibility"),
    // ── 筛选模块用的归一化字段(2026-09-22,由 scripts/backfill-filters.ts 从文本字段推导)──
    // revenue 原文是 "$23K/mo · 600 users" 这种自由文本,筛"月收入区间"必须有一个数字列。
    // 换算规则见回填脚本;算不出来的留 null,筛选时按"未披露"处理,不冒充 0。
    revenueMonthlyUsd: integer("revenue_monthly_usd"),
    // solo | duo | team | company | unknown —— 从 team 文本归一
    teamSize: text("team_size"),
    // 拆解正文里点名的工具/平台(受控词表),给"用的工具"筛选用
    tools: text("tools").array(),
    // ISO-3166 两位国家码,从 region 推导;无法判断留 null
    country: text("country"),
    buildPrompt: text("build_prompt"),
    seoPrompt: text("seo_prompt"),
    sources: jsonb("sources").$type<
      {
        platform?: string;
        views?: string;
        fetched?: string;
        video_title?: string;
        video_subtitle?: string;
        video_url?: string;
        transcript_chars?: number;
        shared_from?: string;
        has_transcript?: boolean;
        // 说出收入数字的那句原话 + 在视频里的秒数(data/source_quotes.py 产出);字幕全文不再展示
        quotes?: { t: number; text: string; lang?: string }[];
      }[]
    >(),
    // transcripts stored separately (big)
    memberOnly: boolean("member_only").notNull().default(false), // members-only exclusive projects
    published: boolean("published").notNull().default(true),
    origin: text("origin").notNull().default("imported"), // imported | youtube
    notifiedAt: timestamp("notified_at"), // 会员新项目邮件已推送时间(空=未推送)
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("projects_slug_idx").on(t.slug), index("projects_rank_idx").on(t.rank)]
);

export const transcripts = pgTable(
  "transcripts",
  {
    id: serial("id").primaryKey(),
    projectSlug: text("project_slug").notNull(),
    sourceIndex: integer("source_index").notNull(),
    lang: text("lang").notNull().default("zh"),
    content: text("content").notNull(),
  },
  (t) => [uniqueIndex("transcripts_slug_src_idx").on(t.projectSlug, t.sourceIndex)]
);

// ---------- users & billing ----------
export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    email: text("email").notNull(),
    stripeCustomerId: text("stripe_customer_id"),
    plan: text("plan").notNull().default("free"), // free | member
    // 2026-12-11 三档会员:light | standard | pro(lib/plans.ts)。plan 仍是"是不是会员"的开关,tier 只决定配额与连接器
    tier: text("tier"),
    // 三档上线前入会的老会员保留全库导出(当时权益里写着);新会员没有,改用连接器
    legacyExport: boolean("legacy_export").notNull().default(false),
    memberUntil: timestamp("member_until"),
    notifyNewProjects: boolean("notify_new_projects").notNull().default(true),
    isAdmin: boolean("is_admin").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_clerk_idx").on(t.clerkUserId),
    index("users_email_idx").on(t.email),
  ]
);

export const stripeEvents = pgTable(
  "stripe_events",
  {
    id: serial("id").primaryKey(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    processedAt: timestamp("processed_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("stripe_events_event_idx").on(t.eventId)]
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    stripeSubscriptionId: text("stripe_subscription_id").notNull(),
    status: text("status").notNull(),
    currentPeriodEnd: timestamp("current_period_end"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("subs_stripe_idx").on(t.stripeSubscriptionId)]
);

// ---------- observability ----------
export const errorEvents = pgTable(
  "error_events",
  {
    id: serial("id").primaryKey(),
    fingerprint: text("fingerprint").notNull(),
    name: text("name").notNull(),
    message: text("message"),
    stackHead: text("stack_head"),
    route: text("route"),
    side: text("side").notNull(), // server | client | edge
    count: integer("count").notNull().default(1),
    firstSeen: timestamp("first_seen").notNull().defaultNow(),
    lastSeen: timestamp("last_seen").notNull().defaultNow(),
    resolved: boolean("resolved").notNull().default(false),
    sample: jsonb("sample"),
  },
  (t) => [uniqueIndex("errors_fp_idx").on(t.fingerprint)]
);

export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    ts: timestamp("ts").notNull().defaultNow(),
    sessionId: text("session_id"),
    clerkUserId: text("clerk_user_id"),
    name: text("name").notNull(), // pageview | click | signup | login | checkout_start | ...
    path: text("path"),
    referrer: text("referrer"),
    utm: jsonb("utm"),
    props: jsonb("props"),
    isSelf: boolean("is_self").notNull().default(false),
  },
  (t) => [index("events_ts_idx").on(t.ts), index("events_name_idx").on(t.name)]
);

export const inboundEmails = pgTable("inbound_emails", {
  id: serial("id").primaryKey(),
  toAddr: text("to_addr").notNull(),
  fromAddr: text("from_addr"),
  subject: text("subject"),
  bodyText: text("body_text"),
  headers: jsonb("headers"),
  authResults: text("auth_results"),
  receivedAt: timestamp("received_at").notNull().defaultNow(),
});

export const contactMessages = pgTable("contact_messages", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  handled: boolean("handled").notNull().default(false),
});

export const notifyQueue = pgTable("notify_queue", {
  id: serial("id").primaryKey(),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  bodyHtml: text("body_html").notNull(),
  status: text("status").notNull().default("queued"), // queued | sent | failed
  createdAt: timestamp("created_at").notNull().defaultNow(),
  sentAt: timestamp("sent_at"),
  lastError: text("last_error"),
});

/**
 * 会员邮件 The Drop:每周一期(2026-12-11 起),桌面定时任务导入 150–200 个新项目后,把编辑写的内容 POST 到 /api/admin/drops。
 * 一期一行;issue 唯一,同一期不会发两遍。content 是编辑稿(结构见 lib/drop-email.ts 的 DropContent)。
 */
export const drops = pgTable("drops", {
  id: serial("id").primaryKey(),
  issue: integer("issue").notNull().unique(),
  subject: text("subject").notNull(),
  content: jsonb("content").notNull(),
  projectSlugs: text("project_slugs").array().notNull(),
  recipients: integer("recipients").notNull().default(0),
  status: text("status").notNull().default("sent"), // sending | sent | failed
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/**
 * 会员的构建记录:配额(每周 SITE.buildsPerWeek、每月 SITE.buildsPerMonthCap)按 clerk_user_id 数行;
 * 结果按 (project_slug, inputs_hash) 缓存 —— 同样的项目+同样的输入不再调用模型、不再计次。
 */
export const builds = pgTable(
  "builds",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    projectSlug: text("project_slug").notNull(),
    inputsHash: text("inputs_hash").notNull(),
    inputs: jsonb("inputs").$type<{ stack?: string; budget?: string; hoursPerWeek?: string; notes?: string }>(),
    output: text("output"),
    model: text("model"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    costCents: integer("cost_cents"),
    status: text("status").notNull().default("done"), // done | failed
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("builds_user_idx").on(t.clerkUserId, t.createdAt),
    index("builds_cache_idx").on(t.projectSlug, t.inputsHash),
  ]
);

/**
 * 保存的筛选(2026-09-29):访客在目录页点"保存这个筛选",登录后落库;
 * notify-new 定时任务每 7 天给每条筛选发一次"新匹配项目"邮件(有新匹配才发)。
 * query 是 normalizeFilterQuery 之后的规范串,(用户, 查询串) 唯一。
 */
export const savedFilters = pgTable(
  "saved_filters",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    query: text("query").notNull(),
    label: text("label").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastSentAt: timestamp("last_sent_at"),
  },
  (t) => [uniqueIndex("saved_filters_user_query_idx").on(t.clerkUserId, t.query)]
);

export const searchDaily = pgTable(
  "search_daily",
  {
    id: serial("id").primaryKey(),
    date: text("date").notNull(),
    query: text("query"),
    page: text("page"),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    ctr: text("ctr"),
    position: text("position"),
  },
  (t) => [index("search_daily_date_idx").on(t.date)]
);

// ---------- site AI: Ask the library / Scout ----------
/**
 * 站内 AI 的每一次调用一行(2026-12-11):问库(ask,luna)、Scout Solar / Galaxy。
 * 配额按 (用户, kind, 时间窗) 数行:先插一行 pending 占位(并发请求不会超发),成功改 done,失败改 failed(不计次)。
 * cost_micros 是百万分之一美元,用来算全站月度花费上限(lib/ai/usage.ts)。
 * 问库的结果(理解成什么条件、命中哪些项目)存在 meta 里,目录页 ?ask=<public_id> 读它渲染。
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    kind: text("kind").notNull(), // ask | solar | galaxy
    model: text("model"),
    status: text("status").notNull().default("pending"), // pending | done | failed
    tokensIn: integer("tokens_in"),
    tokensCached: integer("tokens_cached"),
    tokensOut: integer("tokens_out"),
    costMicros: integer("cost_micros"),
    ms: integer("ms"),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ai_usage_public_idx").on(t.publicId),
    index("ai_usage_user_idx").on(t.clerkUserId, t.kind, t.createdAt),
    index("ai_usage_created_idx").on(t.createdAt),
  ]
);

/** Scout 对话:一条消息一行。追问时服务端按 (用户, conversation_id) 取历史,不信任浏览器传回来的上文。 */
export const scoutMessages = pgTable(
  "scout_messages",
  {
    id: serial("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    role: text("role").notNull(), // user | assistant
    content: text("content").notNull(),
    model: text("model"), // solar | galaxy(assistant 行)
    slugs: text("slugs").array(), // 这一轮给模型看过的项目(assistant 行),追问时用来解析"第二个""上面那个"
    usageId: integer("usage_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("scout_messages_conv_idx").on(t.clerkUserId, t.conversationId, t.id)]
);

// ---------- connector: the member's own ChatGPT / Claude ----------
/** 连接器每日用量:一人一天一行(搜索次数、完整拆解读取次数),upsert 自增。 */
export const connectorUsage = pgTable(
  "connector_usage",
  {
    clerkUserId: text("clerk_user_id").notNull(),
    day: date("day").notNull(),
    searches: integer("searches").notNull().default(0),
    reads: integer("reads").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.clerkUserId, t.day] })]
);

/** OAuth 动态注册的客户端(Claude、ChatGPT 等 MCP 客户端各自来注册;公开客户端,没有 secret,靠 PKCE)。 */
export const oauthClients = pgTable(
  "oauth_clients",
  {
    id: serial("id").primaryKey(),
    clientId: text("client_id").notNull(),
    clientName: text("client_name"),
    redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("oauth_clients_client_idx").on(t.clientId)]
);

/** 授权码:只存哈希,10 分钟有效,用一次即废。 */
export const oauthCodes = pgTable(
  "oauth_codes",
  {
    id: serial("id").primaryKey(),
    codeHash: text("code_hash").notNull(),
    clientId: text("client_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    scope: text("scope"),
    resource: text("resource"),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("oauth_codes_hash_idx").on(t.codeHash)]
);

/** 访问令牌 / 刷新令牌:只存哈希。一行 = 一次授权(某个用户授权给某个客户端),刷新时原地轮换。 */
export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: serial("id").primaryKey(),
    accessHash: text("access_hash").notNull(),
    refreshHash: text("refresh_hash").notNull(),
    clientId: text("client_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    scope: text("scope"),
    accessExpiresAt: timestamp("access_expires_at").notNull(),
    refreshExpiresAt: timestamp("refresh_expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    lastUsedAt: timestamp("last_used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("oauth_tokens_access_idx").on(t.accessHash),
    uniqueIndex("oauth_tokens_refresh_idx").on(t.refreshHash),
    index("oauth_tokens_user_idx").on(t.clerkUserId),
  ]
);
