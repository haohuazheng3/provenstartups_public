import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { notFound } from "next/navigation";
import { BLOG_CATEGORIES, BLOG_POSTS, getPost, postByKey, postsByCategory, prevQuestion, type BlogPost } from "@/lib/blog";
import Markdown, { slugId } from "@/components/Markdown";
import BlogCases from "@/components/BlogCases";
import BlogOpenIdeas, { withOpenIdeasSlot } from "@/components/BlogOpenIdeas";
import ArrCalculator from "@/components/ArrCalculator";
import { SITE } from "@/lib/site";
import { liveEmbed } from "@/components/ToolLive";
import { hydratePost, isLivePost, liveModified, liveSlots, liveTitles, loadToolRows } from "@/lib/tool-data";
import { segEmbed } from "@/components/SegBlocks";
import { hasSegTokens, loadSegRows, segIdsOf, segSlots, segStats, segText } from "@/lib/segments";
import { hasSrcTokens, loadSourceFacts, srcText } from "@/lib/library-facts";

// "用 X 做的 App"这类实时页:数字和清单来自库,导入后 revalidateTag("projects") 即刷新;再加一天兜底
export const revalidate = 86400;

/** AEO 页里所有可能带记号的文本字段 */
function segFields(p: BlogPost) {
  return [p.title, p.seoTitle, p.description, p.body, p.aeo?.question, p.aeo?.capsule, p.aeo?.method, p.aeo?.tool, ...(p.aeo?.takeaways ?? []), ...(p.faqs ?? []).flatMap((f) => [f.q, f.a])];
}

/** 把一个替换函数作用到所有可能带记号的文本字段上 */
function mapText(post: BlogPost, t: (x: string) => string): BlogPost {
  return {
    ...post,
    title: t(post.title),
    seoTitle: post.seoTitle ? t(post.seoTitle) : post.seoTitle,
    description: t(post.description),
    body: t(post.body),
    faqs: post.faqs?.map((f) => ({ q: t(f.q), a: t(f.a) })),
    aeo: post.aeo && {
      ...post.aeo,
      question: post.aeo.question ? t(post.aeo.question) : post.aeo.question,
      capsule: t(post.aeo.capsule),
      method: t(post.aeo.method),
      takeaways: post.aeo.takeaways.map(t),
    },
  };
}

/** 实时页先把行内记号换成当前数,再交给页面;普通文章原样返回 */
async function resolvePost(category: string, slug: string) {
  const raw = getPost(category, slug);
  if (!raw) return null;
  let post: BlogPost = raw;
  let modified = raw.updated ?? raw.published;
  let live = false;
  if (isLivePost(raw)) {
    const rows = await loadToolRows();
    post = hydratePost(raw, rows);
    modified = liveModified(raw, rows);
    live = true;
  }
  // AEO 切片记号([[s.median:solo-saas]]、{{seg-list:…}}):数字随库实时更新;
  // "最后更新"取文章自身日期与所涉切片里最新入库项目的较晚者 —— 数据真的变了日期才变
  if (hasSegTokens(...segFields(raw))) {
    const rows = await loadSegRows();
    post = mapText(post, (x) => segText(x, rows));
    for (const id of segIdsOf(...segFields(raw))) {
      const n = segStats(rows, id).newest?.slice(0, 10);
      if (n && n > modified) modified = n;
    }
    live = true;
  }
  // 来源记号([[src.videos]] / [[src.quotes]]):来源视频数与原话条数,同样随库更新
  if (hasSrcTokens(...segFields(raw))) {
    const src = await loadSourceFacts();
    post = mapText(post, (x) => srcText(x, src));
    live = true;
  }
  return { post, modified, live };
}

export function generateStaticParams() {
  return BLOG_POSTS.map((p) => ({ category: p.category, slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string; slug: string }>;
}): Promise<Metadata> {
  const { category, slug } = await params;
  const resolved = await resolvePost(category, slug);
  if (!resolved) return {};
  const { post, modified } = resolved;
  return {
    // seoTitle 是写给搜索结果页的那一行:不带品牌后缀(Google 会在标题上方单独显示站名),
    // 把 60 个字符全留给"扫一眼就知道是不是我要的"那几个词
    title: post.seoTitle ? { absolute: post.seoTitle } : post.title,
    description: post.description,
    alternates: { canonical: `/blog/${category}/${slug}` },
    openGraph: {
      type: "article",
      title: post.seoTitle ?? post.title,
      description: post.description,
      publishedTime: post.published,
      modifiedTime: modified,
    },
  };
}

export default async function PostPage({
  params,
}: {
  params: Promise<{ category: string; slug: string }>;
}) {
  const { category, slug } = await params;
  const resolved = await resolvePost(category, slug);
  if (!resolved) notFound();
  const { post, modified, live } = resolved;
  const cat = BLOG_CATEGORIES.find((c) => c.slug === category)!;
  const categoryPosts = postsByCategory(category);
  const currentIndex = categoryPosts.findIndex((candidate) => candidate.slug === slug);
  const relatedPosts = await liveTitles(
    [...categoryPosts.slice(currentIndex + 1), ...categoryPosts.slice(0, currentIndex)].slice(0, 4),
  );
  const isClaudeCodeGuide = category === "ai-coding-tools" && slug === "claude-code-examples";
  const aeo = post.aeo;
  const h1 = aeo?.question ?? post.title;
  const url = `${SITE.url}/blog/${category}/${slug}`;
  const prev = aeo ? prevQuestion(category, slug) : null;
  const next = aeo ? postByKey(aeo.next) : null;
  const [prevQ, nextQ] = await liveTitles([prev, next].filter((x): x is BlogPost => !!x)).then((ls) => [
    prev ? ls[0] : null,
    next ? ls[prev ? 1 : 0] : null,
  ]);
  // 正文里没有自己的 FAQ 小节时,AEO 页把 faqs 渲染成可见 FAQ(FAQPage schema 与页面可见内容一致)
  const showFaq = !!aeo && (post.faqs?.length ?? 0) > 0 && !/^##+\s*(FAQ|Frequently)/im.test(post.body);
  const toc = aeo
    ? [...post.body.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].replace(/\*\*/g, "").trim()).filter((h) => !/^(FAQ|Frequently)/i.test(h))
    : [];
  const year = modified.slice(0, 4);
  // 阅读自然感版式(2026-12-10):首屏只留 H1 → 结论段 → 正文;要点/工具/方法/引用挪到正文之后。没开开关的页保持原样
  const reader = !!aeo?.reader;
  // 读完正文后的"下一步"只放一个:B 页有 CTA 用 CTA,否则用工具,都没有就不放
  const endBlock = !reader
    ? null
    : aeo?.intent === "B" && post.cta
      ? <ArticleCta cta={post.cta} />
      : aeo?.tool
        ? segEmbed(aeo.tool, { reader: true })
        : post.cta
          ? <ArticleCta cta={post.cta} />
          : null;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: h1,
    ...(post.seoTitle && post.seoTitle !== post.title ? { alternativeHeadline: post.seoTitle } : {}),
    description: post.description,
    datePublished: post.published,
    dateModified: modified,
    author: { "@type": "Organization", name: SITE.name, url: SITE.url },
    publisher: {
      "@type": "Organization",
      name: SITE.name,
      url: SITE.url,
      logo: { "@type": "ImageObject", url: `${SITE.url}/icon.svg` },
    },
    mainEntityOfPage: url,
    ...(post.images?.length ? { image: post.images.map((i) => i.url) } : {}),
    ...(post.keywords?.length ? { keywords: post.keywords.join(", ") } : {}),
  };

  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE.url },
      { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE.url}/blog` },
      { "@type": "ListItem", position: 3, name: cat.title, item: `${SITE.url}/blog/${cat.slug}` },
      {
        "@type": "ListItem",
        position: 4,
        name: post.title,
        item: `${SITE.url}/blog/${category}/${slug}`,
      },
    ],
  };

  const faqLd =
    post.faqs && post.faqs.length >= 3
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: post.faqs.slice(0, 5).map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }
      : null;

  const datasetLd = aeo?.dataset
    ? {
        "@context": "https://schema.org",
        "@type": "Dataset",
        name: aeo.dataset.name,
        description: aeo.dataset.description,
        url,
        isAccessibleForFree: true,
        dateModified: modified,
        creator: { "@type": "Organization", name: SITE.name, url: SITE.url },
        publisher: { "@type": "Organization", name: SITE.name, url: SITE.url },
        license: `${SITE.url}/terms`,
        measurementTechnique: "Revenue figures stated in founder interviews and creator breakdowns, graded by the ProvenStartups Evidence Grade",
      }
    : null;

  const calculatorLd =
    category === "saas-metrics" && slug === "arr-calculator"
      ? {
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "ProvenStartups ARR Calculator",
          url: `${SITE.url}/blog/saas-metrics/arr-calculator`,
          applicationCategory: "BusinessApplication",
          operatingSystem: "Any",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          description:
            "A free browser-based calculator that normalizes monthly and annual SaaS contracts into MRR and ARR while excluding one-time fees.",
        }
      : null;

  return (
    <article className="mx-auto w-full max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
      {faqLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }} />
      )}
      {datasetLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(datasetLd) }} />
      )}
      {calculatorLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(calculatorLd) }}
        />
      )}

      <nav className="mono flex items-center gap-2 text-[0.7rem] uppercase tracking-[0.1em] text-t4">
        <Link href="/" className="hover:text-t1">Home</Link>
        <span>/</span>
        <Link href="/blog" className="hover:text-t1">Blog</Link>
        <span>/</span>
        <Link href={`/blog/${cat.slug}`} className="hover:text-t1">{cat.title}</Link>
      </nav>

      <header className="mt-5 border-b border-line pb-7">
        <h1 className="h-display text-[1.9rem] sm:text-[2.5rem]">{h1}</h1>
        {aeo && reader ? (
          /* 阅读版式:结论段就是文章的开头,后面直接接正文 */
          <p className="prose-body mt-5 text-[1.12rem] leading-[1.7] text-t1" data-aeo="answer">{aeo.capsule}</p>
        ) : aeo ? (
          <>
            {/* 结论块:H1 下第一块,40–80 词,AI 可以整段拿走 */}
            <p className="prose-body mt-5 text-[1.12rem] leading-[1.7] text-t1" data-aeo="answer">{aeo.capsule}</p>
            <div className="mt-6 rounded-xl border border-line bg-sheet-2 p-5">
              <h2 className="label">Key takeaways</h2>
              <ul className="mt-3 flex flex-col gap-2 text-[0.95rem] leading-relaxed text-t2">
                {aeo.takeaways.map((t) => (
                  <li key={t} className="flex gap-2.5">
                    <span className="mono shrink-0 font-bold text-brand">·</span>
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-4 text-[0.8rem] leading-relaxed text-t3">
              <strong className="font-medium text-t2">Last updated:</strong> <time dateTime={modified}>{modified}</time>
              {" · "}
              <strong className="font-medium text-t2">Method/Source:</strong> {aeo.method}
            </p>
          </>
        ) : (
          <p className="prose-body mt-5 text-[1.08rem]">{post.description}</p>
        )}
        <div className="mono mt-6 flex flex-wrap items-center gap-3 text-[0.7rem] uppercase tracking-[0.1em] text-t4">
          <span>{SITE.name}</span>
          <span>·</span>
          <time dateTime={post.published}>Published {post.published}</time>
          {modified !== post.published && (
            <>
              <span>·</span>
              <time dateTime={modified}>Updated {modified}</time>
            </>
          )}
          {live && (
            <>
              <span>·</span>
              <span>Live list</span>
            </>
          )}
        </div>
      </header>

      {!reader && aeo?.tool && segEmbed(aeo.tool)}
      {reader && post.intents && post.intents.length > 0 && (
        <nav className="mt-6 text-[0.92rem]" aria-label="Jump to your question">
          <div className="label">Jump to</div>
          <ul className="mt-2.5 flex flex-col gap-1.5">
            {post.intents.map((it) => (
              <li key={it.anchor}>
                <a href={`#${slugId(it.anchor)}`} data-track="blog_intent_click" className="text-t2 hover:text-brand">
                  {it.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {reader && !(post.intents && post.intents.length > 0) && aeo?.intent === "B" && toc.length >= 4 && (
        <nav className="mt-6 text-[0.92rem]" aria-label="Table of contents">
          <div className="label">On this page</div>
          <ol className="mt-2.5 flex flex-col gap-1.5">
            {toc.map((h, i) => (
              <li key={h} className="flex gap-2.5">
                <span className="mono text-t4">{i + 1}.</span>
                <a href={`#${slugId(h)}`} className="text-t2 hover:text-brand">{h}</a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {!reader && toc.length >= 4 && (
        <nav className="mt-7 rounded-xl border border-line p-5" aria-label="Table of contents">
          <div className="label">On this page</div>
          <ol className="mt-3 flex flex-col gap-1.5 text-[0.9rem]">
            {toc.map((h, i) => (
              <li key={h} className="flex gap-2.5">
                <span className="mono text-t4">{i + 1}.</span>
                <a href={`#${slugId(h)}`} className="text-t2 hover:text-brand">{h}</a>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {/* 按搜索动机分流:同一篇文章回答几类不同的搜索,卡片标题就是那类搜索该看到的标题,
          一句话先给答案,点一下直接跳到对应章节 —— 不让人在长文里找自己的问题 */}
      {!reader && post.intents && post.intents.length > 0 && (
        <nav className="panel mt-7 p-5 sm:p-6" aria-label="Jump to your question">
          <div className="label">Jump to your question</div>
          <ul className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
            {post.intents.map((it) => (
              <li key={it.anchor}>
                <a
                  href={`#${slugId(it.anchor)}`}
                  data-track="blog_intent_click"
                  className="flex h-full flex-col rounded-xl border border-line bg-sheet-2 p-4 transition-colors hover:border-brand/40 hover:bg-paper-2"
                >
                  <span className="text-[0.92rem] font-medium leading-snug text-t1">{it.title}</span>
                  <span className="mt-1.5 text-[0.8rem] leading-relaxed text-t3">{it.answer}</span>
                  <span className="mt-2 text-[0.75rem] font-medium text-brand">Read the answer ↓</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {category === "saas-metrics" && slug === "arr-calculator" && <ArrCalculator />}

      <div className="mt-2">
        <Markdown
          body={reader ? post.body : withOpenIdeasSlot(post.body)}
          images={post.images}
          embeds={{
            cases: post.cases?.length ? <BlogCases slugs={post.cases} /> : null,
            // 博客 → 开放项目(整篇免费)的桥,插在第二个 H2 前
            "open-ideas": <BlogOpenIdeas body={post.body} category={category} cases={post.cases} postSlug={slug} />,
            cta: post.cta && !reader ? <ArticleCta cta={post.cta} /> : null,
            ...Object.fromEntries(liveSlots(post.body).map((slot) => [slot, liveEmbed(slot)])),
            ...Object.fromEntries(segSlots(post.body).map((slot) => [slot, segEmbed(slot, { reader })])),
          }}
        />
      </div>

      {!reader && post.cta && !/^\{\{cta\}\}$/m.test(post.body) && <ArticleCta cta={post.cta} />}

      {reader && aeo && (
        <section className="mt-10 border-t border-line pt-6" aria-labelledby="key-takeaways">
          <h2 id="key-takeaways" className="h-sec text-[1.35rem] text-t1">The short version</h2>
          <ul className="mt-3 flex flex-col gap-2 text-[0.98rem] leading-relaxed text-t2">
            {aeo.takeaways.map((t) => (
              <li key={t} className="flex gap-2.5">
                <span className="shrink-0 font-bold text-brand">·</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {endBlock}

      {reader && showFaq && (
        <section className="mt-10" aria-labelledby="faq">
          <h2 id="faq" className="h-sec mb-2 text-[1.5rem] text-t1">FAQ</h2>
          <div className="flex flex-col divide-y divide-line">
            {post.faqs!.slice(0, 5).map((f) => (
              <div key={f.q} className="py-4">
                <h3 className="text-[1rem] font-semibold text-t1">{f.q}</h3>
                <p className="mt-1.5 text-[0.95rem] leading-relaxed text-t2">{f.a}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {reader && <BlogOpenIdeas body={post.body} category={category} cases={post.cases} postSlug={slug} />}

      {!reader && showFaq && (
        <section className="mt-10" aria-labelledby="faq">
          <h2 id="faq" className="h-sec mb-4 text-[1.7rem] text-t1">FAQ</h2>
          <div className="flex flex-col gap-3">
            {post.faqs!.slice(0, 5).map((f) => (
              <div key={f.q} className="panel p-5">
                <h3 className="text-[1rem] font-semibold text-t1">{f.q}</h3>
                <p className="mt-2 text-[0.95rem] leading-relaxed text-t2">{f.a}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {reader && aeo && (
        <section className="mt-10 border-t border-line pt-5 text-[0.82rem] leading-relaxed text-t3" aria-labelledby="cite-this-page">
          <p>
            <strong className="font-medium text-t2">How we counted:</strong> {aeo.method}
          </p>
          <h2 id="cite-this-page" className="label mt-4">Cite this page</h2>
          <p className="mt-1.5 break-words">
            {SITE.name}, &ldquo;{h1}&rdquo;, updated <time dateTime={modified}>{modified}</time>, {url}
          </p>
          {(prevQ || nextQ) && (
            <nav className="mt-4 flex flex-col gap-1.5 text-[0.9rem]" aria-label="Related questions">
              {prevQ && (
                <Link href={`/blog/${prevQ.category}/${prevQ.slug}`} className="text-t2 hover:text-brand" data-track="aeo_prev">
                  ← {prevQ.aeo?.question ?? prevQ.title}
                </Link>
              )}
              {nextQ && (
                <Link href={`/blog/${nextQ.category}/${nextQ.slug}`} className="text-t2 hover:text-brand" data-track="aeo_next">
                  Next question: {nextQ.aeo?.question ?? nextQ.title} →
                </Link>
              )}
            </nav>
          )}
        </section>
      )}

      {!reader && (prevQ || nextQ) && (
        <nav className="mt-10 grid gap-3 sm:grid-cols-2" aria-label="Related questions">
          {prevQ ? (
            <Link href={`/blog/${prevQ.category}/${prevQ.slug}`} className="rounded-xl border border-line p-4 hover:border-brand/40" data-track="aeo_prev">
              <span className="label">Previous question</span>
              <span className="mt-1.5 block text-[0.92rem] font-medium leading-snug text-t1">{prevQ.aeo?.question ?? prevQ.title}</span>
            </Link>
          ) : <span />}
          {nextQ && (
            <Link href={`/blog/${nextQ.category}/${nextQ.slug}`} className="rounded-xl border border-line p-4 text-right hover:border-brand/40" data-track="aeo_next">
              <span className="label">Next question</span>
              <span className="mt-1.5 block text-[0.92rem] font-medium leading-snug text-t1">{nextQ.aeo?.question ?? nextQ.title}</span>
            </Link>
          )}
        </nav>
      )}

      {aeo && !reader && (
        <section className="mt-10 rounded-xl border border-line bg-sheet-2 p-5" aria-labelledby="cite-this-page">
          <h2 id="cite-this-page" className="label">Cite this page</h2>
          <p className="mono mt-3 break-words text-[0.8rem] leading-relaxed text-t2">
            {SITE.name}. ({year}). {h1}. {url}
          </p>
          <p className="mt-2 break-words text-[0.85rem] leading-relaxed text-t3">
            {SITE.name}, &ldquo;{h1}&rdquo;, updated {modified}, {url}
          </p>
        </section>
      )}

      {relatedPosts.length > 0 && (
        <aside className="panel mt-10 p-6 sm:p-7" aria-labelledby="related-reading">
          <h2 id="related-reading" className="h-sec">
            More in {cat.title}
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {relatedPosts.map((related) => (
              <Link
                key={related.slug}
                href={`/blog/${related.category}/${related.slug}`}
                className="rounded-xl border border-line bg-sheet-2 p-4 transition-colors hover:border-line-2 hover:bg-paper-2"
              >
                <span className="text-sm font-medium leading-snug text-t1">{related.title}</span>
                <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-t3">
                  {related.description}
                </span>
              </Link>
            ))}
          </div>
        </aside>
      )}

      <div className="mt-8 flex items-center justify-between">
        <Link href={`/blog/${cat.slug}`} className="link text-sm">
          ← More in {cat.title}
        </Link>
        <Link
          href={
            isClaudeCodeGuide
              ? "/projects?collection=claude-code-guide&ref=article-footer"
              : "/projects"
          }
          className="btn"
        >
          {isClaudeCodeGuide ? "Compare the 9 cited cases" : "Browse proven ideas"}
        </Link>
      </div>
    </article>
  );
}

/** 贴合本文意图的下一步:读完"有哪些例子"的人,下一步是看到全部例子,而不是一个泛泛的"浏览项目" */
function ArticleCta({ cta }: { cta: { title: string; text: string; href: string; label: string } }) {
  return (
    <aside className="panel-club my-9 p-6 sm:p-7">
      <div className="h-sec text-[1.25rem] text-t1">{cta.title}</div>
      <p className="mt-2.5 text-[0.92rem] leading-relaxed text-t2">{cta.text}</p>
      <Link href={cta.href} className="btn btn-club mt-5" data-track="blog_cta_click">
        {cta.label}
      </Link>
    </aside>
  );
}

