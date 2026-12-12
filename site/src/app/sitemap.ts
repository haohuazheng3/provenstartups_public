import type { MetadataRoute } from "next";
import { db, projects } from "@/db";
import { eq } from "drizzle-orm";
import { SITE } from "@/lib/site";
import { BLOG_CATEGORIES, BLOG_POSTS } from "@/lib/blog";
import { isLivePost, liveModified, loadToolRows } from "@/lib/tool-data";
import { hasSegTokens, loadSegRows, segIdsOf, segStats } from "@/lib/segments";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // 每个项目页都有公开内容(01 故事、收入、来源、原话;前 20 个还有 06 以后)—— 全部进 sitemap(2026-11-11 两层墙后照旧)
  const rows = await db
    .select({ slug: projects.slug, updatedAt: projects.updatedAt })
    .from(projects)
    .where(eq(projects.published, true));

  const staticPages: MetadataRoute.Sitemap = [
    { url: SITE.url, changeFrequency: "daily", priority: 1 },
    { url: `${SITE.url}/projects`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE.url}/pricing`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE.url}/connect`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE.url}/idea-check`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE.url}/revenue-check`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE.url}/channel-finder`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE.url}/how-it-works`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE.url}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/faq`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE.url}/contact`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE.url}/blog`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE.url}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE.url}/terms`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE.url}/refunds`, changeFrequency: "yearly", priority: 0.3 },
  ];

  const blogCats: MetadataRoute.Sitemap = BLOG_CATEGORIES.filter((c) => BLOG_POSTS.some((p) => p.category === c.slug)).map((c) => ({
    url: `${SITE.url}/blog/${c.slug}`,
    changeFrequency: "weekly" as const,
    priority: 0.6,
  }));

  // 文章页。之前漏了这一段 —— 200 篇文章一篇都没进 sitemap,等于白写
  // 实时页(用 X 做的 App 等)的更新日期跟着最新入库的案例走 —— 清单真的变了,告诉 Google 回来抓
  const toolRows = BLOG_POSTS.some(isLivePost) ? await loadToolRows() : [];
  // AEO 切片页同理:所涉切片里最新入库的项目日期(与页面可见的 Last updated 同一算法)
  const segText = (p: (typeof BLOG_POSTS)[number]) =>
    [p.title, p.seoTitle, p.description, p.body, p.aeo?.capsule, p.aeo?.method, p.aeo?.tool, ...(p.aeo?.takeaways ?? [])];
  const segRows = BLOG_POSTS.some((p) => hasSegTokens(...segText(p))) ? await loadSegRows() : [];
  const segModified = (p: (typeof BLOG_POSTS)[number], base: string) => {
    let m = base;
    for (const id of segIdsOf(...segText(p))) {
      const n = segStats(segRows, id).newest?.slice(0, 10);
      if (n && n > m) m = n;
    }
    return m;
  };
  const blogPosts: MetadataRoute.Sitemap = BLOG_POSTS.map((p) => ({
    url: `${SITE.url}/blog/${p.category}/${p.slug}`,
    lastModified: new Date(segModified(p, isLivePost(p) ? liveModified(p, toolRows) : p.updated ?? p.published)),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  const projectPages: MetadataRoute.Sitemap = rows.map((p) => ({
    url: `${SITE.url}/projects/${p.slug}`,
    lastModified: p.updatedAt,
    changeFrequency: "weekly" as const,
    priority: 0.8,
  }));

  return [...staticPages, ...blogCats, ...blogPosts, ...projectPages];
}
