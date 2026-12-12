import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "@/components/HoverLink";
import AiChatDemo from "@/components/AiChatDemo";
import EmpowerGains from "@/components/EmpowerGains";
import Feat from "@/components/Feat";
import Icon from "@/components/Icon";
import PlanButton from "@/components/PlanButton";
import SourceReach from "@/components/SourceReach";
import { loadDemoCases } from "@/lib/demo-cases";
import { loadLibraryFacts, loadSourceFacts } from "@/lib/library-facts";
import { PLANS } from "@/lib/plans";
import { EMPOWER_CTA, SOURCE_KINDS, SOURCE_PLATFORMS, WHY_VIDEO, priceLogic } from "@/lib/positioning";
import { SITE } from "@/lib/site";
import { getViewer, planOf } from "@/lib/viewer";

/**
 * "赋能你的 AI"落地页(2026-12-11 站长定的切入点;12-12 起对外叫 "Empower your AI",地址仍是 /connect)。
 * 要说清楚三件事(定位见 lib/positioning.ts):
 *   1) 人们本来就会问 AI"做什么项目",通用 AI 只有通用答案;把这个库接给它,它才答得出带真数字、带出处的东西。
 *   2) 它自己拿不到:真数字是在访谈、播客里"说"出来的,AI 联网搜索读的是网页。我们把视频逐个过完了(来源对照图)。
 *   3) 赋能不只是多几个点子:材料多了它才想得出新组合,而且每个说法都有案例、数字、出处(三块图标砖)。
 * 首页首屏的主按钮、顶栏的 Empower your AI 都到这里;已经有连接器的会员(Standard / Pro)直接给去账户页设置的按钮。
 * "connect / connector" 只留给真正的设置动作(三步、问答)。
 *
 * 诚实边界:
 *   · 左边"通用回答"那一栏是示意(标了 "The usual answer"),右边的案例和数字是库里的真数据。
 *   · ChatGPT 哪些套餐能加自定义连接器由 OpenAI 定,帮助中心只写了 Business / Enterprise / Edu —— 照实写,不打包票;
 *     这句话放在档位按钮下方,人在付款前就能看到。
 *   · 上限数字从 lib/plans.ts 读;视频数、原话数从库里读(loadSourceFacts)。
 */
// 2026-12-12:问"有没有能让 Claude / ChatGPT 查创业收入案例的 MCP server / connector"的 10 个问题里,GPT 一次都没读到这页 ——
// 它搜的是 "MCP server startup revenue case studies"、"ChatGPT connector startup research",而旧标题只有 "Connect your AI"。
// 标题和描述改用这些词;页面上的大标题仍是给人看的那句。标题不跟着改成 "Empower"(那不是人会搜的词)。
export async function generateMetadata(): Promise<Metadata> {
  const [facts, src] = await Promise.all([loadLibraryFacts(), loadSourceFacts()]);
  const total = facts.total.toLocaleString("en-US");
  const from = src.videos > 0 ? `, taken from ${src.videos.toLocaleString("en-US")} ${SOURCE_KINDS} on video,` : "";
  return {
    title: { absolute: `Startup case study MCP server for Claude & ChatGPT · ${SITE.name}` },
    description: `A remote MCP server (custom connector) that lets Claude, ChatGPT and other MCP apps search ${total} startup case studies${from} with revenue figures, evidence grades and founder playbooks while you chat. One address, nothing to install. In ${SITE.name} Standard ($${PLANS.standard.priceMonthly}/mo) and Pro.`,
    alternates: { canonical: "/connect" },
  };
}

export const revalidate = 300;

// 没接库的 AI 通常会给的那种清单:泛泛的类别,没有数字、没有出处。示意用,页面上标明
const GENERIC = ["Start a dropshipping store", "Build a SaaS product", "Launch a newsletter", "Sell an online course"];

const STEPS = [
  { t: "Pick Standard or Pro", d: "Connecting is part of both." },
  { t: "Paste one address", d: "Add it to your AI app as a custom connector (an MCP server URL)." },
  { t: "Click Allow", d: "Then just ask. Your AI searches and reads on its own." },
];

const ASKS = [
  "What could I build solo that reaches $10K a month?",
  "Find cases like my idea and tell me where they struggled.",
  "Combine two cases into an idea I haven't seen anywhere.",
];

/** 问答。前两条回答"它自己找不到吗""只是多知道一点吗"(12-12 的定位),数字从库里取 */
function faqOf(total: string, videos: number) {
  const scale = videos > 0 ? `${videos.toLocaleString("en-US")} videos so far` : "hours of video each";
  return [
    {
      q: "Can't my AI find this on its own?",
      a: `Not most of it. When an AI assistant searches the web it reads pages. The figures in this library were said out loud, in ${SOURCE_KINDS}: ${scale}. No assistant watches those before it answers a question. We worked through each one from its transcript and recorded the figure, who said it and, where it can be pinned to one sentence, the second it is said, so your AI can search all of it at once.`,
    },
    {
      q: "Does this make my AI more creative, or just better informed?",
      a: `Both come from the same thing: more real material. A model on its own draws on the same public web as everyone else's, which is why its ideas sound familiar. With ${total} cases to search, it can compare businesses, take a channel or a pricing model from one and try it on another market, and test a new idea against the ones that failed. And because every case carries a figure, an evidence grade and a source, you can check what it tells you.`,
    },
    {
      q: "Which AI apps work?",
      a: "Claude works on every Claude plan. ChatGPT works on the plans where OpenAI allows custom connectors, which it documents for Business, Enterprise and Edu workspaces. Claude Code and other apps that support MCP connectors work too.",
    },
    {
      q: "What does the MCP server give my AI?",
      a: "Three tools: search the library, fetch a full breakdown with its sources, and get an overview of what the library holds. Every figure it returns carries its evidence grade and source.",
    },
    {
      q: "Where do the cases come from?",
      a: `From ${SOURCE_KINDS} published as video, ${SOURCE_PLATFORMS}. Breakdowns link their source video, and where we have the exact quote behind a revenue figure, a timestamp opens the video at the second it is said. Figures backed by third-party data, such as a Stripe-verified revenue tracker or an app-store estimate, are graded third-party verified; the rest are graded founder-reported, creator-relayed or unproven.`,
    },
    {
      q: "Do I have to download or upload anything?",
      a: "No. Your AI gets one address. It searches the library and reads full breakdowns live, so what it sees is always current.",
    },
    {
      q: "Does it use my Scout or Ask the library allowance?",
      a: "No. The connector has its own daily limits, shown above. Scout and Ask the library are counted separately.",
    },
    {
      q: "Can I disconnect it?",
      a: "Yes, from your account, in one click. Each connected app is listed there.",
    },
  ];
}

export default async function ConnectPage() {
  // 示意对话里的三个案例是挑过的(lib/site.ts 的 DEMO_PICKS),首页首屏用的是同一组
  const [demo, viewer, src, facts] = await Promise.all([loadDemoCases(), getViewer(), loadSourceFacts(), loadLibraryFacts()]);
  const { rows, said } = demo;
  const total = facts.total;
  const totalText = total.toLocaleString("en-US");
  const plan = planOf(viewer);
  const isMember = viewer.level === "member";
  const hasConnector = !!plan?.connector;
  const address = `${SITE.url.replace(/^https?:\/\//, "")}/api/mcp`;
  const FAQ = faqOf(totalText, src.videos);
  const [priceHead, priceTail] = priceLogic(src.videos, PLANS.standard.priceMonthly);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-8 sm:px-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* ═══════ 头部 ═══════ */}
      <section className="pt-4 sm:pt-8">
        <span className="chip chip-live">
          <Icon name="bolt" className="h-3.5 w-3.5 text-brand" strokeWidth={2} />
          {EMPOWER_CTA}
        </span>
        <h1 className="h-display mt-5 max-w-3xl">
          Your AI knows startups in general. <em>Give it {totalText} real ones.</em>
        </h1>
        <p className="prose-body mt-6 max-w-xl text-[1.05rem]">
          Connect Claude or ChatGPT to our library through its MCP server. It searches the cases and reads full breakdowns while you chat, so
          the ideas it gives you are built on real revenue figures and sources, not the list everyone gets.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
          {hasConnector ? (
            <Link href="/account#connect" className="btn btn-primary btn-lg" data-track="connect_click" data-track-placement="connect_hero_setup">
              <Icon name="plug" className="h-[1.05rem] w-[1.05rem]" strokeWidth={2} />
              Set up your connector
            </Link>
          ) : (
            <>
              <Suspense fallback={<span className="btn btn-club btn-lg opacity-60">Standard</span>}>
                <PlanButton tier="standard" current={isMember ? (plan?.id ?? null) : null} placement="connect_hero" primary large from="/account#connect" />
              </Suspense>
              <span className="text-[0.84rem] text-t3">
                <span className="mono text-t1">${PLANS.standard.priceMonthly}/mo</span> · {SITE.membership.guarantee.toLowerCase()}
              </span>
            </>
          )}
        </div>
      </section>

      {/* ═══════ 对比:没接库 vs 赋能以后(中间一个通电的圆标) ═══════ */}
      <section className="mt-12 grid items-start gap-4 lg:grid-cols-[0.82fr_auto_1.18fr]" aria-label="Before and after">
        <div className="panel-2 min-w-0 p-6">
          <span className="label">The usual answer</span>
          <p className="mt-3 text-[0.95rem] font-semibold text-t1">Any AI, on its own</p>
          <div className="mt-4 grid gap-2">
            {GENERIC.map((g) => (
              <div key={g} className="generic-line">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-t4" />
                {g}
              </div>
            ))}
          </div>
          <p className="mt-4 text-[0.8rem] text-t3">No numbers. No sources. The same list everyone gets.</p>
        </div>
        <span className="boost-badge justify-self-center lg:self-center" aria-hidden="true">
          <Icon name="bolt" strokeWidth={1.4} />
        </span>
        <div className="min-w-0">
          <AiChatDemo
            rows={rows}
            total={total}
            videos={src.videos}
            said={said}
            question="What should I build? Only ideas with real revenue behind them."
          />
        </div>
      </section>

      {/* ═══════ 它自己拿不到:来源对照 ═══════ */}
      <section className="mt-14" aria-labelledby="connect-reach">
        <span className="label">Why it can&apos;t get this alone</span>
        <h2 id="connect-reach" className="h-sec mt-2 text-[1.6rem]">
          Your AI reads the web. <em>The real numbers are said on video.</em>
        </h2>
        <p className="prose-body mt-3 max-w-2xl">{WHY_VIDEO} We worked through the videos, so yours doesn&apos;t have to.</p>
        <SourceReach videos={src.videos} quotes={src.quotes} className="mt-6" />
      </section>

      {/* ═══════ 赋能带来什么:三块图标砖 ═══════ */}
      <section className="panel mt-4 p-6 sm:p-8" aria-labelledby="connect-gains">
        <span className="label">What empowering does</span>
        <h2 id="connect-gains" className="h-sec mt-2 text-[1.35rem]">
          More original ideas. <em>That hold up.</em>
        </h2>
        <EmpowerGains total={total} className="mt-6" />
      </section>

      {/* ═══════ 三步 ═══════ */}
      <section className="mt-14" aria-labelledby="connect-steps">
        <span className="label">How it works</span>
        <h2 id="connect-steps" className="h-sec mt-2 text-[1.6rem]">
          Three steps. <em>About a minute.</em>
        </h2>
        <ol className="mt-6 grid gap-4 lg:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.t} className="panel flex flex-col gap-4 p-6">
              <span className="step-n">{i + 1}</span>
              <div>
                <h3 className="text-[1.02rem] font-semibold tracking-[-0.01em] text-t1">{s.t}</h3>
                <p className="mt-1 text-[0.86rem] text-t2">{s.d}</p>
              </div>
              {i === 1 && <code className="mono mt-auto block truncate rounded-xl bg-sheet-2 px-3 py-2 text-[0.74rem] text-t1">{address}</code>}
              {i === 0 && (
                <div className="mt-auto flex gap-2">
                  <span className="chip chip-brand">Standard ${PLANS.standard.priceMonthly}</span>
                  <span className="chip">Pro ${PLANS.pro.priceMonthly}</span>
                </div>
              )}
              {i === 2 && (
                <div className="mt-auto flex gap-2">
                  <span className="app-tag">Claude</span>
                  <span className="app-tag">ChatGPT</span>
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>

      {/* ═══════ 它能做什么 ═══════ */}
      <section className="panel mt-4 p-6 sm:p-8" aria-labelledby="connect-can">
        <span className="label">What your AI can do</span>
        <h2 id="connect-can" className="sr-only">
          What your AI can do
        </h2>
        <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-3">
          <Feat icon="search" t="Search the library" d="By keyword, revenue, team size, category, evidence" />
          <Feat icon="read" t="Read full breakdowns" d="Playbooks, numbers, risks and source links" />
          <Feat icon="map" t="See the whole map" d="Counts per category, so it knows where to look" />
        </div>
        <div className="hairline my-6" />
        <span className="label">Try asking</span>
        <div className="mt-3 flex flex-wrap gap-2">
          {ASKS.map((a) => (
            <span key={a} className="chip chip-wrap chip-lg">
              {a}
            </span>
          ))}
        </div>
      </section>

      {/* ═══════ 买单逻辑 + 两档的上限 + 按钮 ═══════ */}
      <section className="mt-14" aria-labelledby="connect-plans">
        <h2 id="connect-plans" className="h-sec max-w-3xl text-[1.6rem]">
          {priceHead} <em>{priceTail}</em>
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {(["standard", "pro"] as const).map((id) => {
            const p = PLANS[id];
            const featured = id === "standard";
            return (
              <div key={id} className={`${featured ? "panel-club" : "panel"} flex flex-col p-6 sm:p-7`}>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[1.05rem] font-semibold text-t1">{p.name}</h3>
                  <span className="mono text-[0.86rem] text-t2">${p.priceMonthly}/mo</span>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div>
                    <div className={`serif text-[2.1rem] leading-none ${featured ? "grad" : "text-t1"}`}>{p.connectorSearchPerDay.toLocaleString("en-US")}</div>
                    <div className="label mt-2">searches a day</div>
                  </div>
                  <div>
                    <div className={`serif text-[2.1rem] leading-none ${featured ? "grad" : "text-t1"}`}>{p.connectorReadsPerDay.toLocaleString("en-US")}</div>
                    <div className="label mt-2">full reads a day</div>
                  </div>
                </div>
                <div className="mt-6">
                  {plan?.id === id ? (
                    <Link href="/account#connect" className="btn btn-block btn-lg" data-track="connect_click" data-track-placement={`connect_card_${id}`}>
                      Set up your connector
                    </Link>
                  ) : (
                    <Suspense fallback={<span className="btn btn-block opacity-60">{p.name}</span>}>
                      <PlanButton tier={id} current={isMember ? (plan?.id ?? null) : null} placement={`connect_card_${id}`} primary={featured} large block from="/account#connect" />
                    </Suspense>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-4 px-1 text-[0.8rem] leading-relaxed text-t3">
          Claude: every Claude plan. ChatGPT: the plans where OpenAI allows custom connectors (it documents Business, Enterprise and Edu).{" "}
          <Link href="/pricing#plans" className="link">
            Compare all plans
          </Link>
        </p>
      </section>

      {/* ═══════ 问答 ═══════ */}
      <section className="panel mt-4 px-6 py-3 sm:px-8" aria-labelledby="connect-faq">
        <h2 id="connect-faq" className="sr-only">
          Questions
        </h2>
        {FAQ.map((f, i) => (
          <details key={f.q} className="faq" open={i === 0}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
