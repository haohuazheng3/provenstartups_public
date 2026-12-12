import { unstable_cache } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, projects } from "@/db";
import { cleanChannel, type SegRow } from "./segments-core";

export * from "./segments-core";

/** 切片引擎的数据源:全部已发布项目(一天一取,导入后 revalidateTag("projects") 立即刷新) */
export const loadSegRows = unstable_cache(
  async (): Promise<SegRow[]> => {
    const rows = await db
      .select({
        slug: projects.slug,
        name: projects.name,
        tagline: projects.tagline,
        oneLiner: projects.oneLiner,
        revenue: projects.revenue,
        revenueMonthlyUsd: projects.revenueMonthlyUsd,
        evidence: projects.evidence,
        category: projects.category,
        teamSize: projects.teamSize,
        tools: projects.tools,
        country: projects.country,
        difficulty: projects.difficultyDots,
        timing: projects.timing,
        quickCard: projects.quickCard,
        scores: projects.scores,
        createdAt: projects.createdAt,
        captured: sql<string | null>`(select max(s->>'fetched') from jsonb_array_elements(coalesce(${projects.sources}, '[]'::jsonb)) s)`,
      })
      .from(projects)
      .where(eq(projects.published, true));
    return rows.map(({ quickCard, scores, ...r }) => ({
      ...r,
      scores: scores && typeof scores === "object" ? (scores as Record<string, number>) : {},
      tools: r.tools ?? [],
      channels: (quickCard?.channels ?? []).map(cleanChannel).filter(Boolean),
      createdAt: new Date(r.createdAt).toISOString(),
    }));
  },
  ["seg-rows-v3"],
  { revalidate: 86400, tags: ["projects"] }
);


