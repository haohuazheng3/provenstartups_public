import { unstable_cache } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, projects } from "@/db";
import { PLANS } from "@/lib/plans";
import { SOURCE_KINDS } from "@/lib/positioning";

/**
 * 库的几个"产品事实":多少个案例、各证据等级多少个、最便宜的会员价(2026-12-12)。
 *
 * 为什么要有:问"有没有带收入证据的点子库""最便宜的订阅"的人,GPT 会去读首页、目录页和描述;
 * 一次实测里它把我们的案例数报成了旧的 1,452,另一次直接答了别家 $7/月 —— 它读到的那页没写我们的价格。
 * 首页 / 目录页 / llms.txt 的描述都从这里取数,不手写。
 */
export type LibraryFacts = {
  total: number;
  verified: number;
  founder: number;
  creator: number;
  unproven: number;
  fromPrice: number;
};

export const loadLibraryFacts = unstable_cache(
  async (): Promise<LibraryFacts> => {
    const rows = await db
      .select({ ev: sql<string>`left(${projects.evidence}, 1)`, n: sql<number>`count(*)::int` })
      .from(projects)
      .where(eq(projects.published, true))
      .groupBy(sql`left(${projects.evidence}, 1)`);
    const by = (e: string) => rows.filter((r) => r.ev === e).reduce((a, r) => a + r.n, 0);
    return {
      total: rows.reduce((a, r) => a + r.n, 0),
      verified: by("✅"),
      founder: by("🗣"),
      creator: by("📎"),
      unproven: by("🔮"),
      fromPrice: Math.min(...Object.values(PLANS).map((p) => p.priceMonthly)),
    };
  },
  ["library-facts-v1"],
  { revalidate: 86400, tags: ["projects"] }
);

const n = (x: number) => x.toLocaleString("en-US");

/**
 * 库的"来源事实"(2026-12-12 站长定的定位:壁垒是去了常规 AI 够不着的地方 —— 创始人访谈、播客这类视频)。
 *   videos = 已上线案例引用的不重复来源视频数;quotes = 带时间点的原话条数(说出收入数字的那一句)。
 * 首页 / /connect / /how-it-works / FAQ / 定价页 / llms.txt / 连接器指令都从这里取数,不手写。
 * sources 不是数组的行(理论上没有)按空数组算,免得一行脏数据让整条查询报错。
 */
export type SourceFacts = { videos: number; quotes: number };

export const loadSourceFacts = unstable_cache(
  async (): Promise<SourceFacts> => {
    const res = await db.execute(sql`
      select count(distinct s->>'video_url')::int as videos,
             coalesce(sum(case when jsonb_typeof(s->'quotes') = 'array' then jsonb_array_length(s->'quotes') else 0 end), 0)::int as quotes
      from projects p,
           jsonb_array_elements(case when jsonb_typeof(p.sources) = 'array' then p.sources else '[]'::jsonb end) s
      where p.published = true and coalesce(s->>'video_url', '') <> ''
    `);
    const row = (res.rows[0] ?? {}) as { videos?: number; quotes?: number };
    return { videos: Number(row.videos ?? 0), quotes: Number(row.quotes ?? 0) };
  },
  ["source-facts-v1"],
  { revalidate: 86400, tags: ["projects"] }
);

/**
 * 博客 / AEO 正文里的来源记号(2026-12-12):[[src.videos]] = 来源视频数,[[src.quotes]] = 带时间点的原话条数。
 * 和 [[s.*]] 切片记号一样随库实时更新;只用在正文、结论段、要点、方法句和 FAQ 里,不进标题与描述
 * (列表页、站点地图读的是原始标题,不经过这里)。
 */
const SRC_TOKEN_RX = /\[\[src\.(videos|quotes)\]\]/g;

export function hasSrcTokens(...texts: (string | undefined | null)[]) {
  return texts.some((t) => !!t && /\[\[src\.(videos|quotes)\]\]/.test(t));
}

export function srcText(s: string, f: SourceFacts) {
  return s.replace(SRC_TOKEN_RX, (_all, k: string) => n(k === "videos" ? f.videos : f.quotes));
}

/** 首页描述。2026-12-12 加上来源:案例是从多少个访谈 / 播客 / 拆解视频里来的 */
export function homeDescription(f: LibraryFacts, src?: SourceFacts) {
  const from = src && src.videos > 0 ? `, taken from ${n(src.videos)} ${SOURCE_KINDS} on video` : "";
  return `${n(f.total)} startup case studies with revenue evidence (${n(f.verified)} third-party verified, ${n(f.founder)} founder-reported)${from}. Each has its revenue figure, playbook and the source behind every number. Membership from $${f.fromPrice}/mo.`;
}

/** 目录页描述 */
export function directoryDescription(f: LibraryFacts) {
  return `Search ${n(f.total)} startup ideas by monthly revenue, team size, difficulty and evidence grade (${n(f.verified)} third-party verified, ${n(f.founder)} founder-reported), with the source behind every claim. Membership from $${f.fromPrice}/mo.`;
}
