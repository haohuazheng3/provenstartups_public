import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import { SITE } from "@/lib/site";
import { PLANS, SCOUT_MODELS } from "@/lib/plans";
import { loadLibraryFacts, loadSourceFacts } from "@/lib/library-facts";
import { SOURCE_KINDS, SOURCE_PLATFORMS } from "@/lib/positioning";

export const metadata: Metadata = {
  title: "FAQ",
  description: `Common questions about ${SITE.name}: where the ideas come from, how they are verified, what membership includes, how it empowers your own AI, and billing.`,
  alternates: { canonical: "/faq" },
};

// 数字从库里现取,一天一刷
export const revalidate = 86400;

// {videos} / {total}:库里的来源视频数与案例数,渲染时填(见下面的 fill)
const faqs = [
  {
    q: "Are these startup ideas actually verified?",
    a: "Each idea carries an evidence label. ✅ Verified means third-party data (app-store estimates, public filings, tracked revenue). 🗣 Founder-reported means the founder said it on camera. 📎 Creator-reported means an analyst or creator estimated it. 🔮 High potential means unproven — our judgment that the pattern could work, clearly marked as such. We never present a claim as harder than it is.",
  },
  {
    // 2026-12-12:来源就是壁垒(lib/positioning.ts)—— 说清楚是哪类视频、多少个、为什么 AI 自己够不着
    q: "Where does the data come from?",
    a: `From ${SOURCE_KINDS} published as video: {videos} videos so far, ${SOURCE_PLATFORMS}. That is where founders say what they actually earn, and it is material an AI assistant's web search doesn't read: it reads pages, not hours of video. We work through each video from its full transcript. Breakdowns link to their source video — for everyone — and where a figure can be pinned to one sentence, you get the exact quote with a timestamp that jumps to the second it is said, so you can check the claim yourself.`,
  },
  {
    q: "What does “Empower your AI” mean?",
    a: `Connecting your own Claude or ChatGPT to the library, on the Standard and Pro plans. It changes two things. Your AI has more to work with: {total} real cases with their numbers, playbooks and failures, instead of the public lists every assistant already draws on, so it can compare them and combine patterns into ideas that are new. And what it tells you holds up: each claim points to a case, a figure, an evidence grade and a source you can open.`,
  },
  {
    q: "What exactly do I get for free?",
    a: `${SITE.guestVisibleCount} hand-picked ideas are open to read in full: every section, including the four founder playbooks, plus the quick-reference card. Every other idea shows its opening story. On all of them, the revenue figure, its evidence grade, every source link and the exact quote behind each figure (with a timestamp to the second it's said) are open, and you see the titles and opening lines of the four founder playbooks (sections 02–05). Membership ($${SITE.priceMonthly}/mo) opens everything else: every section of every idea, including the founder playbooks, plus the quick-reference cards, the pain-point filters, 10 tailored build specs a week, ${SITE.ai.askName} and ${SITE.ai.name} (our own AI), and The Drop: an email whenever a new batch of ideas lands. A free account lets you save filters for later; email alerts for free accounts are not active yet.`,
  },
  {
    q: "What does membership add?",
    a: `Every idea in full, not just the ${SITE.guestVisibleCount} open ones: every section of every breakdown, including the four founder playbooks — ${SITE.membership.lockedSectionsLabel} — plus the quick-reference cards, the pain-point filters on the index, 10 tailored build specs a week you paste into Claude Code or Codex, ${SITE.ai.askName} (describe what you want in plain words and get every idea that fits), ${SITE.ai.name} (our own AI, with every breakdown as its knowledge base), and The Drop, an email that walks you through each new batch of ideas. On the Standard and Pro plans you can also connect your own Claude or ChatGPT to the library.`,
  },
  {
    q: "What are the plans, and which one should I pick?",
    a: `Standard is the membership, at $${PLANS.standard.priceMonthly} a month. Light ($${PLANS.light.priceMonthly}) opens the same library with a smaller AI allowance, for people who would rather read the breakdowns themselves. Pro ($${PLANS.pro.priceMonthly}) has the highest AI limits. You can switch from your account at any time: moving up starts right away and you pay only the difference; moving down takes effect on your next billing date.`,
  },
  {
    q: `What is ${SITE.ai.name}?`,
    a: `${SITE.ai.name} is ${SITE.ai.line}. It sits in the bar at the bottom of every page. Ask it to find and compare cases, pressure-test your idea against what actually worked, turn a proven playbook into a plan, or come up with new ideas built from patterns that already made money. It links every case it used. It has two models: ${SCOUT_MODELS.solar.name} (${PLANS.light.solarPerWeek}, ${PLANS.standard.solarPerWeek} or ${PLANS.pro.solarPerWeek} messages a week on Light, Standard and Pro) and ${SCOUT_MODELS.galaxy.name}, the deep read: it goes through more cases, including ones that failed, and returns a full analysis with the evidence, the arithmetic and a recommendation (${PLANS.standard.galaxyPerWeek} a week on Standard, ${PLANS.pro.galaxyPerWeek} on Pro).`,
  },
  {
    q: "Can my own AI read the library?",
    a: "Yes, on the Standard and Pro plans. Your account page gives you one address to add as a custom connector in your AI app. You sign in to ProvenStartups once and click Allow; from then on your AI can search the library and read full breakdowns live while you chat, within a daily allowance. You can disconnect it from your account at any time. Claude supports custom connectors on every Claude plan; ChatGPT supports them on the plans where OpenAI allows custom connectors, which it documents for Business, Enterprise and Edu workspaces.",
  },
  {
    q: "Why are most ideas members-only?",
    a: `Because the breakdowns are the product. How a founder got their first customers, their first dollar, what turned the flywheel, and how they got through the silent stretch is worth more than a headline number. ${SITE.guestVisibleCount} hand-picked ideas stay open in full, and every idea's opening story, revenue figure, sources and exact quotes stay public, so you can judge the work before you pay.`,
  },
  {
    q: "How often do you add new ideas?",
    a: "Every week, in a batch of newly found businesses from founder interviews, podcasts and creator breakdowns. Each batch comes with The Drop for members: an email on what is worth stealing from it, plus the full list.",
  },
  {
    q: "Can I cancel?",
    a: "Cancel in one click from your account page — future charges stop immediately and you keep access through the period you paid for.",
  },
  {
    q: "Do I need a password?",
    a: "No. You enter your email, we send a one-time code, you're in. Same flow whether it's your first visit or your hundredth — no separate sign-up and sign-in to think about.",
  },
  {
    q: "Are the revenue numbers audited?",
    a: "No, and we say so on every page. These are founder statements, creator estimates, or third-party approximations. Treat them as directional evidence that a market exists, not as guaranteed outcomes.",
  },
  {
    q: "Is this business advice?",
    a: "No. It's editorial research. Starting a business carries real risk of losing money. Use these breakdowns as inputs to your own judgment.",
  },
];

export default async function FaqPage() {
  const [facts, src] = await Promise.all([loadLibraryFacts(), loadSourceFacts()]);
  const fill = (s: string) =>
    s
      .replace("{videos} videos so far, ", src.videos > 0 ? `${src.videos.toLocaleString("en-US")} videos so far, ` : "")
      .replace("{total}", facts.total.toLocaleString("en-US"));
  const filled = faqs.map((f) => ({ q: f.q, a: fill(f.a) }));
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: filled.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="pt-1 pb-5">
        <span className="label">FAQ</span>
        <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">FAQ</h1>
      </div>
      <div className="mt-6 space-y-3">
        {filled.map((f) => (
          <details key={f.q} className="panel group p-5 sm:p-6">
            <summary className="h-sec cursor-pointer list-none pr-8 text-[1.2rem]">
              {f.q}
              <span className="float-right font-sans text-t4 transition-transform group-open:rotate-180">
                ▾
              </span>
            </summary>
            <p className="mt-3 text-[0.95rem] leading-relaxed text-t2">{f.a}</p>
          </details>
        ))}
      </div>
      <div className="mt-8 text-center">
        <Link href="/contact" className="btn">
          Still have a question?
        </Link>
      </div>
    </div>
  );
}
