import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { ChannelFinderForm } from "@/components/SegBlocks";
import { asOf, CF_TEAMS, CF_TYPES, familyBreakdown, finderRows, fmtDate, fmtUsd, loadSegRows, revenueValues } from "@/lib/segments";
import { SITE } from "@/lib/site";

/**
 * ProvenStartups Channel Finder(AEO 底座 v3 的 A 级工具):选业务类型 + 团队规模 → 这组生意用过哪些获客渠道大类、
 * 用该渠道的那部分生意收入中位数。只出汇总比例,不出"某个项目用了什么渠道"(那是会员速览卡内容)。
 * 带参数的结果页 noindex。
 */

type SP = { type?: string; team?: string };

export const revalidate = 86400;

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const { type, team } = await searchParams;
  return {
    title: { absolute: "Where to Find First Customers for Your Type of Business (2026) | ProvenStartups" },
    description:
      "Pick your business type and team size to see which acquisition channels small online businesses like yours used, from the ProvenStartups Channel Index.",
    alternates: { canonical: "/channel-finder" },
    robots: type || team ? { index: false, follow: true } : undefined,
  };
}

const FAQS = [
  {
    q: "Which marketing channel should I start with?",
    a: "Start with the channel family most used by businesses of your type and team size in the table above, then check whether its median revenue is in line with the rest; a channel that is common and well paid in your group is the safest first bet.",
  },
  {
    q: "Why do the shares add up to more than 100%?",
    a: "Most businesses describe more than one acquisition channel, and each one counts once per channel family it used.",
  },
  {
    q: "Does a channel's median revenue mean the channel caused that revenue?",
    a: "No. It is the median revenue of the businesses that used the channel, which also reflects their category, team size and age; treat it as a signal of which channels show up in businesses that earn, not as a return on effort.",
  },
];

const COLS = CF_TYPES.filter(([v]) => v !== "all");

export default async function ChannelFinderPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const rows = await loadSegRows();
  const type = CF_TYPES.some(([v]) => v === sp.type) ? (sp.type as string) : null;
  const team = CF_TEAMS.some(([v]) => v === sp.team) ? (sp.team as string) : "any";
  const date = fmtDate(asOf(rows));

  const picked = type ? finderRows(rows, type, team) : null;
  const pickedFams = picked ? familyBreakdown(picked).slice(0, 12) : [];
  const pickedVals = picked ? revenueValues(picked) : [];
  const typeLabel = CF_TYPES.find(([v]) => v === type)?.[1] ?? "";
  const teamLabel = CF_TEAMS.find(([v]) => v === team)?.[1] ?? "";

  // 首屏矩阵:各业务类型 × 渠道大类(用全库前 10 个大类)
  const allRows = finderRows(rows, "all", "any");
  const topFams = familyBreakdown(allRows).slice(0, 10).map((f) => f.name);
  const matrix = COLS.map(([id, l]) => {
    const list = finderRows(rows, id, "any");
    const fb = new Map(familyBreakdown(list).map((f) => [f.name, f.pct]));
    return { id, l, n: list.length, top: familyBreakdown(list)[0], cells: topFams.map((f) => fb.get(f) ?? 0) };
  });
  const saas = matrix.find((m) => m.id === "saas")!;
  const apps = matrix.find((m) => m.id === "consumer-apps")!;
  const ai = matrix.find((m) => m.id === "ai-services")!;

  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "ProvenStartups Channel Finder",
      url: `${SITE.url}/channel-finder`,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: "Shows which acquisition channel families small online businesses of a given type and team size used, from the ProvenStartups Channel Index.",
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
      <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">Where do businesses like mine find their first customers?</h1>
      <p className="prose-body mt-5 text-[1.08rem]" data-aeo="answer">
        It depends on the type of business more than on anything else. In the ProvenStartups Channel Index, the most used channel
        for SaaS is {saas.top?.name}, used by {saas.top?.pct}% of them; consumer apps lean on {apps.top?.name}, and AI services and
        agencies on {ai.top?.name}. Pick your type and team size below to see the full channel mix for businesses like yours.
      </p>
      <p className="mt-3 text-[0.8rem] text-t3">
        <strong className="font-medium text-t2">Last updated:</strong> {date} · <strong className="font-medium text-t2">How it works:</strong>{" "}
        acquisition channels described in each business&apos;s founder interview or creator breakdown, grouped into 20 channel families.
      </p>

      <ChannelFinderForm type={type ?? "saas"} team={team} />

      {picked && (
        <section aria-labelledby="result">
          <h2 id="result" className="h-sec text-[1.5rem] text-t1">
            {picked.length
              ? `Channels used by ${picked.length} businesses in the index: ${typeLabel}, ${teamLabel.toLowerCase()}`
              : `No businesses of this type (${typeLabel}) with that team size in the index yet`}
          </h2>
          {picked.length > 0 && (
            <>
              <div className="panel scroll-x mt-4">
                <table className="w-full min-w-[520px] text-[0.86rem]">
                  <thead>
                    <tr className="border-b border-line bg-sheet-2 text-left">
                      <th className="px-5 py-2.5 font-medium text-t1">Channel family</th>
                      <th className="px-5 py-2.5 text-right font-medium text-t1">Businesses</th>
                      <th className="px-5 py-2.5 text-right font-medium text-t1">Share</th>
                      <th className="px-5 py-2.5 text-right font-medium text-t1">Median revenue of those businesses</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pickedFams.map((f) => (
                      <tr key={f.name} className="border-b border-line last:border-0">
                        <td className="px-5 py-2.5 text-t2">{f.name}</td>
                        <td className="mono px-5 py-2.5 text-right">{f.n}</td>
                        <td className="mono px-5 py-2.5 text-right text-t3">{f.pct}%</td>
                        <td className="mono px-5 py-2.5 text-right text-t3">{f.median == null ? "—" : `${fmtUsd(f.median)}/mo`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t border-line px-5 py-3 text-[0.74rem] leading-relaxed text-t4">
                  {pickedVals.length} of the {picked.length} businesses report a monthly revenue figure. Shares add up to more than
                  100% because most businesses use several channels. Data as of {date}.
                </p>
              </div>
              <div className="panel-club mt-6 p-6">
                <div className="h-sec text-[1.2rem] text-t1">How exactly did each of them use the channel?</div>
                <p className="mt-2 text-[0.92rem] text-t2">
                  The share tells you where to look; the playbook tells you what to do there. Members see each business&apos;s channel
                  breakdown and first-customer story for ${SITE.priceMonthly}/month.
                </p>
                <Link href="/pricing?from=channel-finder" className="btn btn-club mt-4" data-track="channel_finder_cta">
                  See membership
                </Link>
              </div>
            </>
          )}
        </section>
      )}

      <section className="mt-12" aria-labelledby="matrix">
        <h2 id="matrix" className="h-sec text-[1.4rem] text-t1">Channel mix by business type</h2>
        <p className="prose-body mt-3">Share of businesses of each type that describe using each of the ten most common channel families.</p>
        <div className="panel scroll-x mt-4">
          <table className="w-full min-w-[760px] text-[0.8rem]">
            <thead>
              <tr className="border-b border-line bg-sheet-2 text-left">
                <th className="px-3 py-2.5 font-medium text-t1">Channel family</th>
                {matrix.map((m) => (
                  <th key={m.id} className="px-3 py-2.5 text-right font-medium text-t1">
                    {m.l} <span className="font-normal text-t4">(n={m.n})</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {topFams.map((f, i) => (
                <tr key={f} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-t2">{f}</td>
                  {matrix.map((m) => (
                    <td key={m.id} className="mono px-3 py-2 text-right text-t3">{m.cells[i]}%</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-[0.74rem] leading-relaxed text-t4">
            Source: ProvenStartups Channel Index, built from the acquisition channels described in founder interviews and creator
            breakdowns, grouped into 20 families. Large companies kept as scale references and cautionary cases are excluded. Data as
            of {date}.
          </p>
        </div>
      </section>

      <section className="mt-12" aria-labelledby="faq">
        <h2 id="faq" className="h-sec text-[1.4rem] text-t1">Questions about the Channel Finder</h2>
        <dl className="mt-4 space-y-5">
          {FAQS.map((f) => (
            <div key={f.q}>
              <dt className="font-semibold text-t1">{f.q}</dt>
              <dd className="prose-body mt-1.5">{f.a}</dd>
            </div>
          ))}
        </dl>
        <p className="prose-body mt-8">
          Related: <Link href="/blog/first-customers" className="link">First Customers</Link> ·{" "}
          <Link href="/revenue-check" className="link">Revenue Check</Link> · <Link href="/idea-check" className="link">Idea Check</Link>
        </p>
      </section>
    </div>
  );
}
