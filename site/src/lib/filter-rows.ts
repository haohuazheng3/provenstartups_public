import { unstable_cache } from "next/cache";
import { db, projects } from "@/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { OPEN_IDEAS } from "./site";

/**
 * 项目页用的小清单:非会员可整篇读的开放项目(SITE 里的 OPEN_IDEAS 挑选名单,按 rank 排;锁定页下方的推荐栏、
 * 定价页、博客导流都用它)+ 全库总数(文案里的"俱乐部里另外 N 个")。只有 20 行,不去拉整张目录。
 * 跨请求缓存 24h,tag "projects"。
 * 2026-11-06 一度取消(全部公开),2026-11-11 恢复为 rank 前 20,2026-12-09 改为挑选名单(不再是 rank 前 N)。
 * 名单里的项目下架了就自然少一个,不会拿别的项目补位。
 */
export const loadOpenShelf = unstable_cache(
  async () => {
    const [open, counted] = await Promise.all([
      db
        .select({
          slug: projects.slug,
          name: projects.name,
          tagline: projects.tagline,
          revenue: projects.revenue,
          category: projects.category,
          evidence: projects.evidence,
          tools: projects.tools,
          rank: projects.rank,
        })
        .from(projects)
        .where(and(eq(projects.published, true), inArray(projects.slug, [...OPEN_IDEAS])))
        .orderBy(asc(projects.rank)),
      db.select({ n: sql<number>`count(*)::int` }).from(projects).where(eq(projects.published, true)),
    ]);
    return { open, total: counted[0]?.n ?? 0 };
  },
  // 名单一改就换键:unstable_cache 的数据跨部署保留(坑 45),不换键会继续吐旧名单
  ["open-shelf-v4", ...OPEN_IDEAS],
  { revalidate: 86400, tags: ["projects"] }
);

/** 某个 slug 是不是开放项目(纯函数,不查库;目录页、首页、合集页判断锁定行用) */
const OPEN_SET = new Set<string>(OPEN_IDEAS);
export function isOpenIdea(slug: string): boolean {
  return OPEN_SET.has(slug);
}

/**
 * 筛选面板与目录页共用的全量行(轻字段,不含拆解正文)。
 * 跨请求缓存 24h,tag "projects" —— 导入脚本跑完调 /api/admin/revalidate 即刻失效。
 */
export const loadFilterRows = unstable_cache(
  async () =>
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
        revenueMonthlyUsd: projects.revenueMonthlyUsd,
        teamSize: projects.teamSize,
        tools: projects.tools,
        country: projects.country,
        scores: projects.scores,
      })
      .from(projects)
      .where(eq(projects.published, true))
      .orderBy(asc(projects.rank)),
  ["projects-list-v2"],
  { revalidate: 86400, tags: ["projects"] }
);
