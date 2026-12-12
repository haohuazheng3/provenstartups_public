import Link from "@/components/HoverLink";
import { loadOpenShelf } from "@/lib/filter-rows";
import { amountOf, evidenceOf } from "@/components/ProjectRow";

/**
 * 博客 → 项目页的桥(2026-12-09)。
 *
 * 博客是全站最大的落地入口,可 30 天里从博客读到项目页的人极少,从博客来的付费是 0。
 * 付过钱的人几乎都先读过至少一篇完整拆解,所以这里只推**开放项目**(OPEN_IDEAS,整篇免费):
 * 点进去就是一整篇,而不是一张锁着的页。
 *
 * 挑哪三个:① 文章正文里链到过的开放项目(和文章最相关);② 按博客分类对口的项目类别;③ 按 rank 补满。
 * 已经出现在本文 {{cases}} 案例卡里的不再重复。
 */

// 博客分类 → 对口的项目类别(项目 category 原文)。没列的分类不挑类别,直接按 rank 补
const CATEGORY_AFFINITY: Record<string, string[]> = {
  "app-revenue": ["Consumer App"],
  "saas-metrics": ["SaaS", "Simple Tool"],
  "solo-founders": ["Consumer App", "SaaS", "Simple Tool"],
  "ai-agencies": ["AI Service", "SaaS"],
  "built-with-ai": ["SaaS", "AI Website", "Consumer App", "Platform Plugin"],
  "ai-coding-tools": ["Directory Site", "SaaS", "AI Service"],
  "vibe-coding": ["Simple Tool", "Consumer App", "SaaS"],
  "build-and-ship": ["Platform Plugin", "Simple Tool", "SaaS"],
  "blogs-and-affiliate": ["Directory Site", "AI Service", "Digital Publishing"],
  "digital-products": ["Digital Publishing", "Directory Site"],
  "side-income": ["Digital Publishing", "AI Service", "Simple Tool"],
  "launch-and-growth": ["SaaS", "Consumer App"],
};

const LINK_RX = /\]\(\/projects\/([a-z0-9-]+)/g;

/** 在正文第二个 H2 前插入占位(读完开头和第一节的人最可能继续点);不足两个 H2 的放在文末 */
export function withOpenIdeasSlot(body: string): string {
  if (/^\{\{open-ideas\}\}$/m.test(body)) return body;
  const h2 = [...body.matchAll(/^## /gm)];
  if (h2.length >= 2) {
    const at = h2[1].index!;
    return `${body.slice(0, at)}{{open-ideas}}\n\n${body.slice(at)}`;
  }
  return `${body.trimEnd()}\n\n{{open-ideas}}\n`;
}

export default async function BlogOpenIdeas({
  body,
  category,
  cases = [],
  postSlug,
}: {
  body: string;
  category: string;
  cases?: string[];
  postSlug: string;
}) {
  const { open, total } = await loadOpenShelf();
  if (!open.length) return null;
  const skip = new Set(cases);
  const bySlug = new Map(open.map((o) => [o.slug, o]));
  const picked: typeof open = [];
  const add = (o: (typeof open)[number] | undefined) => {
    if (o && !skip.has(o.slug) && !picked.some((x) => x.slug === o.slug)) picked.push(o);
  };
  for (const m of body.matchAll(LINK_RX)) add(bySlug.get(m[1]));
  for (const cat of CATEGORY_AFFINITY[category] ?? []) for (const o of open) if (o.category === cat) add(o);
  for (const o of open) add(o);
  const three = picked.slice(0, 3);
  if (!three.length) return null;

  return (
    // 不用 h2:这块不该进文章的标题大纲
    <aside className="panel my-9 p-5 sm:p-6" aria-label="Free full breakdowns">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="label text-money">Read one in full · free</span>
        <span className="text-[0.74rem] text-t3">
          Every section, from the first customer to the first dollar · no account needed
        </span>
      </div>
      <div className="mt-3.5 grid gap-2.5 sm:grid-cols-3">
        {three.map((o) => {
          const amt = amountOf(o.revenue);
          const ev = evidenceOf(o.evidence);
          return (
            <Link
              key={o.slug}
              href={`/projects/${o.slug}`}
              data-track="blog_open_idea_click"
              data-track-slug={o.slug}
              data-track-from={postSlug}
              className="flex min-w-0 flex-col rounded-xl border border-line bg-sheet-2 p-4 transition-colors hover:border-brand/40 hover:bg-paper-2"
            >
              <span className="line-clamp-2 text-[0.9rem] font-medium leading-snug text-t1">{o.name}</span>
              {amt && !amt.endsWith("…") && (
                <span className="mono money mt-1.5 text-[0.86rem] font-semibold">{amt}</span>
              )}
              <span className="mt-1.5 line-clamp-2 text-[0.78rem] leading-relaxed text-t3">{o.tagline}</span>
              <span className="mt-auto flex items-center gap-1.5 pt-3 text-[0.72rem] text-t3">
                <span className={`ev ${ev.cls}`} />
                {ev.label}
                <span className="ml-auto font-medium text-brand">Read free →</span>
              </span>
            </Link>
          );
        })}
      </div>
      <p className="mt-3.5 text-[0.76rem] leading-relaxed text-t3">
        {open.length} of the {total.toLocaleString("en-US")} breakdowns are open like this.{" "}
        <Link href="/projects" className="link" data-track="blog_open_idea_index_click" data-track-from={postSlug}>
          See all {open.length}
        </Link>
      </p>
    </aside>
  );
}
