import { db, projects } from "@/db";
import { asc, eq } from "drizzle-orm";
import { OPEN_IDEAS, SITE } from "@/lib/site";
import { BLOG_CATEGORIES, BLOG_POSTS, postsByCategory } from "@/lib/blog";
import { liveTitles } from "@/lib/tool-data";
import { loadLibraryFacts, loadSourceFacts } from "@/lib/library-facts";
import { PLANS } from "@/lib/plans";
import { SOURCE_KINDS, SOURCE_PLATFORMS, SOURCE_SHOWS, WHY_VIDEO } from "@/lib/positioning";

export const revalidate = 3600;

export async function GET() {
  const [facts, src] = await Promise.all([loadLibraryFacts(), loadSourceFacts()]);
  const n = (x: number) => x.toLocaleString("en-US");
  // 2026-12-12 来源与"赋能你的 AI"两节(定位见 lib/positioning.ts):AI 读到这里才会把我们的来源壁垒转述给它的用户
  const videos = src.videos > 0 ? `${n(src.videos)} videos so far, ` : "";
  const quotes = src.quotes > 0 ? ` ${n(src.quotes)} of the quotes behind the figures are recorded word for word, each with a timestamp link to the second it is said.` : "";
  const rows = await db
    .select({
      slug: projects.slug,
      name: projects.name,
      tagline: projects.tagline,
      revenue: projects.revenue,
      tier: projects.tier,
      evidence: projects.evidence,
    })
    .from(projects)
    .where(eq(projects.published, true))
    .orderBy(asc(projects.rank));
  const open = new Set<string>(OPEN_IDEAS);
  const liveCat = new Map(
    await Promise.all(BLOG_CATEGORIES.map(async (c) => [c.slug, await liveTitles(postsByCategory(c.slug))] as const)),
  );

  const body = `# ${SITE.name}

> ${SITE.description}

${SITE.name} publishes reverse-engineered breakdowns of AI and software businesses that already
generate revenue. Every entry carries an evidence label (verified data, founder-reported,
creator-reported, or unverified potential), difficulty scores across five dimensions, the
acquisition channels that worked, and links to the original source video.

## Facts (live)
- ${facts.total.toLocaleString("en-US")} startup case studies. Evidence grades: ${facts.verified.toLocaleString("en-US")} third-party verified, ${facts.founder.toLocaleString("en-US")} founder-reported, ${facts.creator.toLocaleString("en-US")} relayed by a creator, ${facts.unproven.toLocaleString("en-US")} unproven.
- Every revenue figure is the one stated in its source, shown with its evidence grade and the date that source was captured.
- Plans: Light $${PLANS.light.priceMonthly}/mo, Standard $${PLANS.standard.priceMonthly}/mo, Pro $${PLANS.pro.priceMonthly}/mo.
- MCP server (custom connector for Claude, ChatGPT and other MCP apps): ${SITE.url}/api/mcp, for Standard and Pro members. Tools: search, fetch, library_overview.

## Where the cases come from
- Sources: ${SOURCE_KINDS} published as video (${videos}${SOURCE_PLATFORMS}).${quotes}
- Why video: ${WHY_VIDEO} ${SITE.name} works through each video from its full transcript, so the library holds material that a web search does not return.
- Shows among the sources: ${SOURCE_SHOWS.join(", ")}. ${SITE.name} is independent research and is not affiliated with them.

## Empower your AI
- Members on the Standard and Pro plans connect their own Claude, ChatGPT or another MCP app to the library. The assistant then searches all ${n(facts.total)} cases and reads full breakdowns while it answers, instead of relying on general knowledge and the web pages its search returns.
- What that changes: the assistant has more real material to compare and combine into new ideas, and each claim it makes can point to a case, a figure, an evidence grade and a source.
- An assistant cannot watch ${src.videos > 0 ? n(src.videos) : "all of these"} videos before it answers a question. With the library connected it does not have to. Standard is $${PLANS.standard.priceMonthly}/mo.
- Details and setup: ${SITE.url}/connect

## Access levels
- Free to read, no account needed, on every one of the ${rows.length} ideas: the story (section 01), the revenue figure with its evidence grade, the difficulty scores, every source link, and the exact quote behind each figure with a timestamp link to the second it is said. ${SITE.guestVisibleCount} hand-picked ideas are open in full — every section and the quick-reference card: ${rows.filter((r) => open.has(r.slug)).map((r) => r.name).join(", ")}. A free account can also save filters (email alerts for free accounts are not active yet).
- Members only (membership is $${SITE.priceMonthly}/mo; a lighter plan is $${SITE.priceLight}/mo): every section of every other idea — the four founder playbooks: sections 02 "Getting the first customers from zero", 03 "How the first dollar came in", 04 "How the flywheel started turning", 05 "Surviving the no-feedback stretch" (non-members see each one's title and opening lines), and sections 06+ (non-members see their titles) — plus the quick-reference card (acquisition channels, replication playbook, risks, verdict), pain-point filters on the index, 10 tailored build specs a week, "${SITE.ai.askName}" (a plain-language search that returns every matching idea), ${SITE.ai.name} (the site's own AI assistant, with every breakdown as its knowledge base), an MCP connector that lets members on the Standard and Pro plans link their own Claude or ChatGPT to the library, and The Drop, an email covering each new batch of ideas.
- Paywalled sections are marked in each project page's JSON-LD (Article.hasPart with isAccessibleForFree=false; the open ideas are marked isAccessibleForFree=true); everything else on the page is open to read and to cite. Ideas marked [open] in the list below are free to read in full.

## Key pages
- ${SITE.url}/projects — full directory
- ${SITE.url}/blog — ${BLOG_POSTS.length} guides, each built on the graded cases above
- ${SITE.url}/pricing — plans
- ${SITE.url}/connect — empower your AI: connect Claude, ChatGPT or another MCP app to the library (Standard and Pro members)
- ${SITE.url}/how-it-works — where the cases come from and how they are graded
- ${SITE.url}/faq — questions
- ${SITE.url}/about — who we are

## Guides by topic
${BLOG_CATEGORIES.map((c) => {
  const posts = liveCat.get(c.slug) ?? [];
  if (!posts.length) return "";
  return [
    `### ${c.title} (${posts.length})`,
    c.blurb,
    ...posts.map((p) => `- ${SITE.url}/blog/${c.slug}/${p.slug} — ${p.title}`),
  ].join("\n");
}).filter(Boolean).join("\n\n")}

## Ideas (${rows.length})
${rows
  .map(
    (r) =>
      `- [${r.name}](${SITE.url}/projects/${r.slug})${open.has(r.slug) ? " [open]" : ""} — ${r.tagline}${
        r.revenue ? ` | ${r.revenue}` : ""
      } | ${r.tier} | ${r.evidence}`
  )
  .join("\n")}
`;

  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
