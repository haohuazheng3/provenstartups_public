import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { amountOf, evidenceOf } from "@/components/ProjectRow";
import { RevenueCheckForm } from "@/components/SegBlocks";
import { asOf, fmtDate, fmtUsd, loadSegRows, RC_TYPES, revenuePercentile, segRows } from "@/lib/segments";
import { SITE } from "@/lib/site";

/**
 * ProvenStartups Revenue Check(AEO 底座 v3 的 A 级工具):选业务类型 + 填月收入 → 在库里同类、公开了月收入数字的生意中排第几。
 * 纯库内计算,不调任何 AI 接口;带参数的结果页 noindex、canonical 指回 /revenue-check。
 * 收入是来源里说的营收,不是利润;样本只收"已经在赚钱"的项目 —— 两点都在页面上明说。
 */

type SP = { type?: string; mrr?: string };

export const revalidate = 86400;

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const { type, mrr } = await searchParams;
  return {
    title: { absolute: "Is My MRR Good? Revenue Check by Business Type (2026) | ProvenStartups" },
    description:
      "Enter your monthly revenue and business type to see your percentile among small online businesses in the ProvenStartups Index that report a monthly figure.",
    alternates: { canonical: "/revenue-check" },
    robots: type || mrr ? { index: false, follow: true } : undefined,
  };
}

const FAQS = [
  {
    q: "Is $1,000 MRR good for a solo SaaS?",
    a: "It is a real start but below most of the one-person SaaS businesses in the index that report a monthly figure; run the check above with \"SaaS run by one person\" for the exact percentile on today's data.",
  },
  {
    q: "Why are the medians in this check so high?",
    a: "The ProvenStartups Index only records businesses that have revenue on record in a founder interview or creator breakdown, so it is a sample of businesses that already make money. A percentile here compares you with that group, not with every project ever launched.",
  },
  {
    q: "Is this revenue or profit?",
    a: "Revenue. Each figure is the most recent monthly revenue stated in the business's source, graded by how well it is evidenced; costs and profit are not part of the comparison.",
  },
  {
    q: "Which number should I enter if my revenue is annual?",
    a: "Divide annual recurring revenue by 12, or enter your average monthly revenue over the last three months if sales are uneven.",
  },
];

export default async function RevenueCheckPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const rows = await loadSegRows();
  const type = RC_TYPES.some(([v]) => v === sp.type) ? (sp.type as string) : null;
  const mrr = Math.min(Math.max(Math.round(Number(sp.mrr) || 0), 0), 100_000_000);
  const label = RC_TYPES.find(([v]) => v === type)?.[1] ?? "";
  const result = type && mrr > 0 ? revenuePercentile(segRows(rows, type), mrr) : null;
  const bench = RC_TYPES.map(([id, l]) => ({ id, l, ...revenuePercentile(segRows(rows, id), 0) }));
  const all = bench.find((b) => b.id === "all")!;
  const saasSolo = bench.find((b) => b.id === "saas-solo")!;
  const date = fmtDate(asOf(rows));

  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "ProvenStartups Revenue Check",
      url: `${SITE.url}/revenue-check`,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: "Ranks a monthly revenue figure against small online businesses of the same type in the ProvenStartups Index.",
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-8 sm:px-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <span className="label">Free tool</span>
      <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">Is my monthly revenue good for my type of business?</h1>
      <p className="prose-body mt-5 text-[1.08rem]" data-aeo="answer">
        Across the {all.n.toLocaleString("en-US")} small online businesses in the ProvenStartups Index that report a monthly revenue
        figure, the median is {fmtUsd(all.median)} a month; for SaaS run by one person it is {fmtUsd(saasSolo.median)} (n=
        {saasSolo.n}). Because the index only holds businesses that already make money, a result above the median puts you
        ahead of proven peers, not of every launch. Enter your own number to get your percentile.
      </p>
      <p className="mt-3 text-[0.8rem] text-t3">
        <strong className="font-medium text-t2">Last updated:</strong> {date} · <strong className="font-medium text-t2">How it works:</strong>{" "}
        share of businesses of the chosen type in the index whose latest reported monthly revenue is below yours.
      </p>

      <RevenueCheckForm type={type ?? "saas-solo"} />

      {result && (
        <section aria-labelledby="result">
          <h2 id="result" className="h-sec text-[1.5rem] text-t1">
            {result.n === 0
              ? `No business of this type (${label}) reports a monthly figure in the index yet`
              : `${fmtUsd(mrr)} a month is higher than ${result.pct}% of the ${result.n} businesses of this type (${label}) that report a monthly figure`}
          </h2>
          {result.n > 0 && (
            <>
              <table className="panel mt-4 w-full overflow-hidden text-[0.88rem]">
                <tbody>
                  {[
                    ["Bottom quarter ends at (25th percentile)", result.p25],
                    ["Median", result.median],
                    ["Top quarter starts at (75th percentile)", result.p75],
                    ["Top tenth starts at (90th percentile)", result.p90],
                  ].map(([l, v]) => (
                    <tr key={l as string} className="border-b border-line last:border-0">
                      <th scope="row" className="w-1/2 px-5 py-3 text-left font-medium text-t1">{l}</th>
                      <td className="mono px-5 py-3">{v == null ? "Too few figures" : `${fmtUsd(v as number)}/mo`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.above.length > 0 && (
                <>
                  <h3 className="mt-8 text-[1.1rem] font-semibold text-t1">The next businesses of this type above you</h3>
                  <ol className="panel mt-3 divide-y divide-line">
                    {result.above.map((r) => {
                      const e = evidenceOf(r.evidence);
                      return (
                        <li key={r.slug} className="flex min-w-0 items-baseline gap-3 px-5 py-3">
                          <span className="min-w-0 flex-1">
                            <Link href={`/projects/${r.slug}`} className="font-medium text-t1 hover:text-brand" data-track="revenue_check_result">
                              {r.name}
                            </Link>
                            <span className="block text-[0.8rem] text-t3">{r.tagline}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2 text-[0.84rem]">
                            <span className="mono money font-semibold">{amountOf(r.revenue) ?? `${fmtUsd(r.revenueMonthlyUsd)}/mo`}</span>
                            <span className={`ev ${e.cls}`} title={e.label} />
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </>
              )}
              <div className="panel-club mt-6 p-6">
                <div className="h-sec text-[1.2rem] text-t1">What did they do to get from your number to theirs?</div>
                <p className="mt-2 text-[0.92rem] text-t2">
                  Each business above has a founder playbook: the first customers, the channel that worked, the pricing change that
                  moved revenue. Members read all of them for ${SITE.priceMonthly}/month.
                </p>
                <Link href="/pricing?from=revenue-check" className="btn btn-club mt-4" data-track="revenue_check_cta">
                  See membership
                </Link>
              </div>
            </>
          )}
        </section>
      )}

      <section className="mt-12" aria-labelledby="bench">
        <h2 id="bench" className="h-sec text-[1.4rem] text-t1">Revenue benchmarks by business type</h2>
        <p className="prose-body mt-3">
          Monthly revenue percentiles for each business type the check supports, from the latest figure each business reported.
        </p>
        <div className="panel scroll-x mt-4">
          <table className="w-full min-w-[640px] text-[0.85rem]">
            <thead>
              <tr className="border-b border-line bg-sheet-2 text-left">
                <th className="px-4 py-2.5 font-medium text-t1">Business type</th>
                <th className="px-4 py-2.5 text-right font-medium text-t1">With a figure</th>
                <th className="px-4 py-2.5 text-right font-medium text-t1">25th pct</th>
                <th className="px-4 py-2.5 text-right font-medium text-t1">Median</th>
                <th className="px-4 py-2.5 text-right font-medium text-t1">75th pct</th>
                <th className="px-4 py-2.5 text-right font-medium text-t1">90th pct</th>
              </tr>
            </thead>
            <tbody>
              {bench.map((b) => (
                <tr key={b.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2.5 text-t2">{b.l}</td>
                  <td className="mono px-4 py-2.5 text-right">{b.n}</td>
                  {[b.p25, b.median, b.p75, b.p90].map((v, i) => (
                    <td key={i} className="mono px-4 py-2.5 text-right text-t3">{v == null ? "—" : fmtUsd(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-[0.74rem] leading-relaxed text-t4">
            Source: ProvenStartups Index; each figure is the most recent monthly revenue stated in a founder interview or creator
            breakdown, graded by how well it is evidenced. Only businesses with a stated monthly figure are counted; large
            companies kept as scale references and cautionary cases are excluded. Data as of {date}.
          </p>
        </div>
      </section>

      <section className="mt-12" aria-labelledby="faq">
        <h2 id="faq" className="h-sec text-[1.4rem] text-t1">Questions about the Revenue Check</h2>
        <dl className="mt-4 space-y-5">
          {FAQS.map((f) => (
            <div key={f.q}>
              <dt className="font-semibold text-t1">{f.q}</dt>
              <dd className="prose-body mt-1.5">{f.a}</dd>
            </div>
          ))}
        </dl>
        <p className="prose-body mt-8">
          Related: <Link href="/blog/research" className="link">Research &amp; Data</Link> ·{" "}
          <Link href="/idea-check" className="link">Idea Check</Link> · <Link href="/channel-finder" className="link">Channel Finder</Link>
        </p>
      </section>
    </div>
  );
}
