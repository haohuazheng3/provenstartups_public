import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { amountOf, evidenceOf } from "@/components/ProjectRow";
import { IdeaCheckForm } from "@/components/SegBlocks";
import { BLOG_POSTS } from "@/lib/blog";
import { asOf, channelFamily, evClass, fmtDate, fmtUsd, loadSegRows, searchIdeas } from "@/lib/segments";
import { SITE } from "@/lib/site";

/**
 * ProvenStartups Idea Check(2026-12 AEO 底座 v3 的 A 级工具):输入一个点子,
 * 在库里找已经在做这件事的生意,给出数量、报告收入、证据构成与获客渠道大类(只出汇总)。
 * 纯库内检索 —— 不调任何 AI 接口、不产生按次费用;数据走 loadSegRows 的一天缓存。
 * 带 ?q= 的结果页 noindex(组合无穷、canonical 指回 /idea-check);robots 也挡了 "/*?"。
 */

type SP = { q?: string };

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const { q } = await searchParams;
  return {
    title: { absolute: "Idea Check: Has Anyone Made Money With Your Idea? | ProvenStartups" },
    description:
      "Type a startup or side-project idea and see every business in the ProvenStartups Index that already does it: reported revenue, evidence grade and the channels they use.",
    alternates: { canonical: "/idea-check" },
    robots: q ? { index: false, follow: true } : undefined,
  };
}

const EXAMPLES = ["AI resume builder", "habit tracker", "Notion templates", "AI receptionist", "Chrome extension", "faceless YouTube", "SEO tool", "language learning app"];

export default async function IdeaCheckPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { q: raw } = await searchParams;
  const q = (raw ?? "").slice(0, 80).trim();
  const rows = await loadSegRows();
  const { words, results } = q ? searchIdeas(rows, q) : { words: [] as string[], results: [] };
  const vals = results
    .map((r) => r.revenueMonthlyUsd)
    .filter((v): v is number => typeof v === "number" && v > 0)
    .sort((a, b) => a - b);
  const median = vals.length >= 5 ? vals[Math.floor((vals.length - 1) / 2)] : null;
  const ev = { verified: 0, founder: 0, creator: 0, unverified: 0 };
  for (const r of results) ev[evClass(r.evidence)]++;
  const fam = new Map<string, number>();
  for (const r of results) for (const f of new Set(r.channels.map(channelFamily).filter(Boolean) as string[])) fam.set(f, (fam.get(f) ?? 0) + 1);
  const fams = [...fam.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const solo = results.filter((r) => r.teamSize === "solo").length;
  const checks = BLOG_POSTS.filter((p) => p.category === "idea-check" || p.category === "app-idea-check").slice(0, 40);

  const appLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "ProvenStartups Idea Check",
    url: `${SITE.url}/idea-check`,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    description:
      "Checks a business idea against the ProvenStartups Index of small online businesses with revenue on record and returns the matching businesses, their reported revenue and evidence grades.",
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-8 sm:px-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(appLd) }} />
      <span className="label">Free tool</span>
      <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">Has anyone made money with your idea?</h1>
      <p className="prose-body mt-5 text-[1.08rem]">
        The ProvenStartups Idea Check searches {rows.length.toLocaleString("en-US")} businesses with revenue on record — taken from
        founder interviews and creator breakdowns — and shows the ones already doing your idea, what they report earning, and
        how much of that is verified. It does not generate ideas or guess; if nobody in the index does it, it says so.
      </p>
      <p className="mt-3 text-[0.8rem] text-t3">
        <strong className="font-medium text-t2">Last updated:</strong> {fmtDate(asOf(rows))} ·{" "}
        <strong className="font-medium text-t2">How it works:</strong> keyword match on each business&apos;s name and description in
        the index; each revenue figure keeps its evidence grade.
      </p>

      <IdeaCheckForm />

      {!q && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((e) => (
            <Link key={e} href={`/idea-check?q=${encodeURIComponent(e)}`} className="chip" data-track="idea_check_example">
              {e}
            </Link>
          ))}
        </div>
      )}

      {q && (
        <section className="mt-2" aria-labelledby="result">
          <h2 id="result" className="h-sec text-[1.5rem] text-t1">
            {results.length
              ? `${results.length} ${results.length === 1 ? "business" : "businesses"} in the index match “${q}”`
              : `No business in the index matches “${q}” yet`}
          </h2>
          {results.length > 0 ? (
            <>
              <table className="panel mt-4 w-full overflow-hidden text-[0.88rem]">
                <tbody>
                  <tr className="border-b border-line">
                    <th scope="row" className="w-1/2 px-5 py-3 text-left font-medium text-t1">Median reported revenue</th>
                    <td className="mono px-5 py-3">
                      {median == null ? `Too few monthly figures to compare (${vals.length})` : `${fmtUsd(median)}/mo (n=${vals.length})`}
                    </td>
                  </tr>
                  <tr className="border-b border-line">
                    <th scope="row" className="px-5 py-3 text-left font-medium text-t1">Reporting $1K+/month</th>
                    <td className="mono px-5 py-3">{vals.filter((v) => v >= 1000).length} of {vals.length} with a figure</td>
                  </tr>
                  <tr className="border-b border-line">
                    <th scope="row" className="px-5 py-3 text-left font-medium text-t1">Evidence</th>
                    <td className="px-5 py-3">
                      {ev.verified} third-party verified · {ev.founder} founder-reported · {ev.creator} creator-relayed · {ev.unverified} unproven
                    </td>
                  </tr>
                  <tr className="border-b border-line">
                    <th scope="row" className="px-5 py-3 text-left font-medium text-t1">Run by one person</th>
                    <td className="mono px-5 py-3">{solo} of {results.length}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3 text-left font-medium text-t1">Most used acquisition channels</th>
                    <td className="px-5 py-3">{fams.map(([f, n]) => `${f} (${n})`).join(", ") || "None recorded"}</td>
                  </tr>
                </tbody>
              </table>
              <ol className="panel mt-5 divide-y divide-line">
                {results.slice(0, 40).map((r) => {
                  const amt = amountOf(r.revenue);
                  const e = evidenceOf(r.evidence);
                  return (
                    <li key={r.slug} className="flex min-w-0 items-baseline gap-3 px-5 py-3">
                      <span className="min-w-0 flex-1">
                        <Link href={`/projects/${r.slug}`} className="font-medium text-t1 hover:text-brand" data-track="idea_check_result">
                          {r.name}
                        </Link>
                        <span className="block text-[0.8rem] text-t3">{r.category} · {r.tagline}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-[0.84rem]">
                        {amt ? <span className="mono money font-semibold">{amt}</span> : <span className="text-t4">—</span>}
                        <span className={`ev ${e.cls}`} title={e.label} />
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-3 text-[0.78rem] text-t4">
                Matched on: {words.join(", ")}. Keyword matching can include near-misses; open a business to read its source and quote.
              </p>
              <div className="panel-club mt-6 p-6">
                <div className="h-sec text-[1.2rem] text-t1">How did they get their first customers?</div>
                <p className="mt-2 text-[0.92rem] text-t2">
                  Every business above has a founder playbook: the first customers from zero, the first dollar, what turned the flywheel.
                  Members read all of them for ${SITE.priceMonthly}/month.
                </p>
                <Link href="/pricing?from=idea-check" className="btn btn-club mt-4" data-track="idea_check_cta">
                  See membership
                </Link>
              </div>
            </>
          ) : (
            <p className="mt-3 text-[0.95rem] text-t2">
              Try a broader word (&ldquo;tracker&rdquo; instead of &ldquo;water intake tracker&rdquo;), or browse the{" "}
              <Link href="/projects" className="link">full index</Link>. No match is a finding too: nobody in the index has reported
              revenue from it yet.
            </p>
          )}
        </section>
      )}

      {checks.length > 0 && (
        <section className="mt-12" aria-labelledby="checks">
          <h2 id="checks" className="h-sec text-[1.4rem] text-t1">Idea checks we have already run</h2>
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {checks.map((p) => (
              <li key={p.slug}>
                <Link href={`/blog/${p.category}/${p.slug}`} className="block rounded-xl border border-line p-4 text-[0.9rem] font-medium text-t1 hover:border-brand/40">
                  {p.aeo?.question ?? p.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
