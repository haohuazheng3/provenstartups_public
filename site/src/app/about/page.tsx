import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { SITE, SOCIAL } from "@/lib/site";
import { asOf, evClass, fmtDate, loadSegRows } from "@/lib/segments";
import { loadSourceFacts } from "@/lib/library-facts";
import { SOURCE_KINDS, SOURCE_PLATFORMS } from "@/lib/positioning";

// Key facts 里的数字从库里现取,一天一刷
export const revalidate = 86400;

/** 品牌 FAQ:回答"ProvenStartups 是什么/靠不靠谱/多少钱"这类品牌问题(与 /faq 的会员操作问题不重复) */
const BRAND_FAQS = [
  {
    q: "What is ProvenStartups?",
    a: "ProvenStartups is a searchable database of small online businesses that already make money, built from founder interviews, podcasts and creator breakdowns on video. Each entry records the revenue figure, who said it, the exact quote with a timestamp, and an evidence grade, plus how the founder got the first customers.",
  },
  {
    // 2026-12-12:来源就是壁垒(lib/positioning.ts)。{videos} 渲染时换成库里的来源视频数
    q: "Where does ProvenStartups get its ideas?",
    a: `From ${SOURCE_KINDS} published as video: {videos}${SOURCE_PLATFORMS}. Founders say what they earn out loud in interviews and podcasts, and an AI assistant's web search reads pages, not hours of video, so most of this never reaches it. ProvenStartups works through each video from its full transcript and links every entry to its source.`,
  },
  {
    q: "Are the revenue numbers on ProvenStartups verified?",
    a: "Some are. Each figure carries one of four evidence grades: third-party verified (a public dashboard or filing), founder-reported, relayed by a creator, or unverified. Most figures in the index are founder-reported, and the grade says so on every page.",
  },
  {
    q: "How much does ProvenStartups cost?",
    a: `Browsing is free: the revenue, evidence grade, sources and opening story of every idea are open, and ${SITE.guestVisibleCount} ideas are open in full. Membership is $${SITE.priceMonthly} per month and opens every section of every idea, the filters, and ${SITE.ai.name}, an AI with the whole library as its knowledge base. A lighter plan is $${SITE.priceLight} per month.`,
  },
  {
    q: "Is ProvenStartups an AI startup idea generator?",
    a: "No. Nothing in the index is generated. Every entry is a business someone already runs, taken from a recorded interview or breakdown, with the source linked so you can check it.",
  },
];

export const metadata: Metadata = {
  title: "About",
  description: `What ${SITE.name} is, how we verify startup ideas, and why receipts matter.`,
  alternates: { canonical: "/about" },
};

export default async function AboutPage() {
  const [rows, src] = await Promise.all([loadSegRows(), loadSourceFacts()]);
  const videosText = src.videos > 0 ? `${src.videos.toLocaleString("en-US")} videos so far, ` : "";
  const brandFaqs = BRAND_FAQS.map((f) => ({ q: f.q, a: f.a.replace("{videos}", videosText) }));
  const businesses = rows.filter((r) => r.category !== "Scale Reference");
  const scaleRefs = rows.length - businesses.length;
  const verified = rows.filter((r) => evClass(r.evidence) === "verified").length;
  const founder = rows.filter((r) => evClass(r.evidence) === "founder").length;
  const solo = businesses.filter((r) => r.teamSize === "solo").length;
  const withTools = businesses.filter((r) => r.tools.length > 0).length;
  const countries = new Set(rows.map((r) => r.country).filter(Boolean)).size;
  const pct = (n: number) => Math.round((100 * n) / rows.length);
  const n = (x: number) => x.toLocaleString("en-US");
  const facts: [string, string][] = [
    ["What it is", "A database of small online businesses with revenue on record, each graded by the evidence behind its numbers"],
    ["Businesses in the index", `${n(rows.length)} (${n(businesses.length)} small businesses, ${n(scaleRefs)} large companies kept as scale references)`],
    ["Evidence grades", `${verified} third-party verified (${pct(verified)}%), ${n(founder)} founder-reported (${pct(founder)}%), the rest creator-relayed or unverified`],
    ["Run by one person", `${solo} of the small businesses`],
    ["Built with a named tool", `${withTools} name the tools they were built with (Claude Code, Cursor, Supabase and others)`],
    ["Countries", `${countries}`],
    [
      "Sources",
      `${src.videos > 0 ? `${src.videos.toLocaleString("en-US")} videos: ` : ""}founder interviews, podcast episodes and creator breakdowns, ${SOURCE_PLATFORMS}; every entry links its source and quotes the exact sentence with a timestamp`,
    ],
    ["Price", `Free to browse; ${SITE.guestVisibleCount} ideas open in full; membership $${SITE.priceMonthly}/month opens everything (a lighter plan is $${SITE.priceLight})`],
    ["Data as of", fmtDate(asOf(rows))],
  ];
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: brandFaqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE.name,
    url: SITE.url,
    logo: `${SITE.url}/icon.svg`,
    email: SITE.contactEmail,
    description: SITE.description,
    // 官方账号。sameAs 让 Google 把这些账号与本域绑成同一实体 —— 这些外链是
    // nofollow 的,价值不在权重而在实体确认。
    sameAs: SOCIAL.map((s) => s.url),
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }} />
      <div className="pt-1 pb-5">
        <span className="label">About</span>
        <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">About {SITE.name}</h1>
        <p className="prose-body mt-5 text-[1.08rem]">
          <strong className="font-medium text-t1">{SITE.name} is a database of small online businesses that already make money</strong>,
          reverse-engineered from founder interviews, podcasts and creator breakdowns. Every revenue figure is graded by the evidence
          behind it and linked to the exact quote that states it, so you can pick your next project from something a real
          person has already proved.
        </p>
      </div>

      <section className="panel mt-2 overflow-hidden" aria-labelledby="key-facts">
        <h2 id="key-facts" className="label border-b border-line px-6 py-3.5">Key facts</h2>
        <table className="w-full text-[0.9rem]">
          <tbody>
            {facts.map(([k, v]) => (
              <tr key={k} className="border-b border-line last:border-0">
                <th scope="row" className="w-[34%] px-6 py-3 text-left align-top font-medium text-t1">{k}</th>
                <td className="px-6 py-3 align-top text-t2">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="panel mt-4 space-y-5 p-7 text-[1.02rem] leading-[1.75] text-t2 sm:p-9">
        <p className="serif text-[1.35rem] leading-[1.4] text-t1">
          Most &quot;startup idea&quot; lists are guesses. Someone brainstorms fifty things that
          sound plausible, publishes them, and you have no way to know if a single one ever made a
          dollar.
        </p>
        <p>
          <strong className="font-medium text-t1">{SITE.name} only publishes ideas that come with receipts.</strong> We dig through
          founder interviews, podcasts, and creator breakdowns — hundreds of hours of video that an AI
          assistant&apos;s web search doesn&apos;t watch — transcribe them, and reverse-engineer what actually worked: the revenue, the team size,
          the acquisition channels, the pricing, the mistakes.
        </p>
        <p>
          Every idea is labeled with its evidence level, from ✅ third-party-verified data down to
          🔮 unverified potential. We&apos;d rather tell you &quot;this one is founder-claimed, not
          audited&quot; than pretend everything is equally solid. The source video is linked on
          every breakdown for anyone to open, with the exact quote and a timestamp to where each figure
          is said, so you can check our work.
        </p>
        <p>
          The goal: when you pick your next project, you start from something a real person already
          proved — then niche down, ship faster, and skip the graveyard of ideas nobody wanted.
        </p>
      </div>

      <section className="mt-10" aria-labelledby="brand-faq">
        <h2 id="brand-faq" className="h-sec text-[1.6rem] text-t1">Questions about {SITE.name}</h2>
        <div className="mt-4 flex flex-col gap-3">
          {brandFaqs.map((f) => (
            <div key={f.q} className="panel p-5">
              <h3 className="text-[1rem] font-semibold text-t1">{f.q}</h3>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-t2">{f.a}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="panel mt-5 flex flex-wrap items-center justify-between gap-3 p-6">
        <p className="text-sm text-t3">Questions? We answer within 2 business days.</p>
        <Link href="/contact" className="btn">
          Contact us
        </Link>
      </div>
    </div>
  );
}
