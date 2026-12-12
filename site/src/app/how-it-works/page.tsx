import type { Metadata } from "next";
import Link from "@/components/HoverLink";
import Icon from "@/components/Icon";
import SourceReach from "@/components/SourceReach";
import { loadLibraryFacts, loadSourceFacts } from "@/lib/library-facts";
import { EMPOWER_CTA, SOURCE_KINDS, SOURCE_PLATFORMS, WHY_VIDEO } from "@/lib/positioning";
import { PLANS } from "@/lib/plans";
import { SITE } from "@/lib/site";

// 数字从库里现取,一天一刷
export const revalidate = 86400;

const n = (x: number) => x.toLocaleString("en-US");

// 2026-12-12:这页是"你们的点子从哪来"的正式答案(定位见 lib/positioning.ts)。
// 标题和描述带上人会搜的词(startup ideas from founder interviews / podcasts)和库里的真数,AI 读到这页就能转述我们的来源。
export async function generateMetadata(): Promise<Metadata> {
  const [facts, src] = await Promise.all([loadLibraryFacts(), loadSourceFacts()]);
  return {
    title: "How it works: startup ideas from founder interviews and podcasts",
    description: `Where the ${n(facts.total)} startup case studies in ${SITE.name} come from: ${src.videos > 0 ? `${n(src.videos)} ` : ""}${SOURCE_KINDS} on video, worked through from the full transcript. Every revenue figure carries an evidence grade, and where it can be pinned to one sentence, the exact quote and its timestamp.`,
    alternates: { canonical: "/how-it-works" },
  };
}

const steps = [
  {
    n: "01",
    title: "Source",
    body: "We go where founders say their numbers out loud: interviews, podcast episodes and creator breakdowns on YouTube and other video platforms. It is hours of footage per business, and it is exactly what an AI assistant's web search doesn't read.",
  },
  {
    n: "02",
    title: "Transcribe & dissect",
    body: "Every video is worked through from its full transcript, line by line: revenue claims, team size, tech stack, costs, acquisition channels, timelines, failures. No paraphrasing from memory — the transcript is the source of truth, and where a figure can be pinned to one sentence, that sentence is kept with the second it is said.",
  },
  {
    n: "03",
    title: "Grade the evidence",
    body: "Each idea gets an evidence label: ✅ verified with third-party data, 🗣 founder-reported, 📎 creator-reported, or 🔮 unverified potential. Revenue numbers are never presented as audited when they aren't.",
  },
  {
    n: "04",
    title: "Score & rank",
    body: "Five difficulty dimensions — build, acquisition, capital, competition, validation speed — plus an upside score. Ranked by what a solo, AI-assisted builder can realistically copy now, not by fame.",
  },
  {
    n: "05",
    title: "Package the playbook",
    body: "Every breakdown carries four fixed founder playbooks — first customers, first dollar, the flywheel, the no-feedback stretch — plus a replication card and, for members, tailored build specs you paste straight into Claude Code or Codex.",
  },
];

export default async function HowItWorksPage() {
  const [facts, src] = await Promise.all([loadLibraryFacts(), loadSourceFacts()]);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-8 sm:px-6 sm:pt-12">
      <div className="pt-1 pb-5">
        <span className="label">How it works</span>
        <h1 className="h-display mt-3 text-[1.9rem] sm:text-[2.5rem]">How {SITE.name} finds and grades startup ideas</h1>
        {/* 首段是可以被整句引用的答案:来源是什么、多少个、为什么是视频、我们做了什么 */}
        <p className="prose-body mt-5 text-[1.05rem]">
          <strong className="font-medium text-t1">{SITE.name} takes its startup ideas from video</strong>:{" "}
          {src.videos > 0 ? `${n(src.videos)} ` : ""}
          {SOURCE_KINDS} so far, {SOURCE_PLATFORMS}. {WHY_VIDEO} We work through each video from its full transcript, record the figure (with
          the exact quote and its timestamp wherever it can be pinned to one sentence), and grade the evidence behind it. The library holds {n(facts.total)} case studies today.
        </p>
      </div>

      <SourceReach videos={src.videos} quotes={src.quotes} className="mt-2" />

      <div className="mt-8 space-y-4">
        {steps.map((s) => (
          <div key={s.n} className="panel p-6 sm:p-7">
            <h2 className="flex items-baseline gap-3">
              <span className="serif text-[1.7rem] leading-none text-brand/30">{s.n}</span>
              <span className="h-sec text-[1.35rem]">{s.title}</span>
            </h2>
            <p className="mt-3 text-[0.95rem] leading-relaxed text-t2">{s.body}</p>
          </div>
        ))}
      </div>

      {/* 这些材料对"你的 AI"意味着什么 —— 接到 /connect */}
      <div className="panel-club mt-4 p-6 sm:p-7">
        <h2 className="h-sec text-[1.35rem]">
          What this gives your AI. <em>More to build on.</em>
        </h2>
        <p className="mt-3 text-[0.95rem] leading-relaxed text-t2">
          An assistant on its own can&apos;t watch {src.videos > 0 ? n(src.videos) : "all those"} videos before it answers. On the Standard ($
          {PLANS.standard.priceMonthly}/mo) and Pro plans you connect Claude or ChatGPT to the library, so it searches every breakdown while you
          chat, builds its ideas on real cases, and can point to the source behind each claim.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link href="/connect" className="btn btn-primary" data-track="connect_click" data-track-placement="how_it_works">
            <Icon name="bolt" />
            {EMPOWER_CTA}
          </Link>
          <Link href="/projects" className="btn">
            Browse the ideas
          </Link>
        </div>
      </div>
    </div>
  );
}
