import { unstable_cache } from "next/cache";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, projects } from "@/db";
import { amountOf, type RowProject } from "@/components/ProjectRow";
import { saidOf, type Said } from "@/lib/positioning";
import { DEMO_PICKS } from "@/lib/site";

/**
 * 示意对话(AiChatDemo)里摆的案例:首页首屏和 /connect 共用,一天一刷。
 * 名单在 lib/site.ts 的 DEMO_PICKS;这里把每个案例"收入数字是在哪期节目、第几分几秒说的"一并算好(said)。
 * 整份 sources 很大,只取时间点和节目名,不带进缓存和页面。
 */
const FIELDS = {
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
  sources: projects.sources,
};

export type DemoCases = { rows: RowProject[]; said: Record<string, Said> };

export const loadDemoCases = unstable_cache(
  async (): Promise<DemoCases> => {
    const picks: string[] = [...DEMO_PICKS];
    const picked = await db
      .select(FIELDS)
      .from(projects)
      .where(and(eq(projects.published, true), inArray(projects.slug, picks)));
    let chosen = picks.map((s) => picked.find((p) => p.slug === s)).filter((p): p is (typeof picked)[number] => !!p && !!amountOf(p.revenue));
    if (chosen.length < 3) {
      // 名单里有下线或没金额的:用 rank 靠前、有金额的补足三个
      const top = await db.select(FIELDS).from(projects).where(eq(projects.published, true)).orderBy(asc(projects.rank)).limit(12);
      chosen = [...chosen, ...top.filter((t) => amountOf(t.revenue) && !chosen.some((c) => c.slug === t.slug))].slice(0, 3);
    }
    const said: Record<string, Said> = {};
    const rows = chosen.map(({ sources, ...row }) => {
      const s = saidOf(sources);
      if (s) said[row.slug] = s;
      return row;
    });
    return { rows, said };
  },
  ["demo-cases-v1", DEMO_PICKS.join(",")],
  { revalidate: 86400, tags: ["projects"] }
);
