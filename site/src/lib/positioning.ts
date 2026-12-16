import type { IconName } from "@/components/Icon";
import { clock } from "@/lib/video-time";

/**
 * 定位文案的唯一事实源(2026-12-12 站长定)。首页、/connect、定价页、FAQ、/how-it-works、/about、llms.txt、
 * 连接器(MCP)指令里凡是讲"来源"和"赋能你的 AI"的句子都从这里取,不各写一份。
 *
 *   1) 来源壁垒 —— 很多真正的数字和做法只在创始人访谈、播客这类视频里被"说"出来,没有写成网页;
 *      常规 AI 联网搜索读的是网页,回答一个问题之前不会把几小时的视频看一遍。我们把这些视频逐个过完,
 *      记下数字 / 原话 / 时间点,给证据定级。"去了常规 AI 够不着的地方"是核心竞争力,要让人和 AI 都读得到。
 *   2) Empower your AI —— 主按钮和全站的说法从 "Connect your AI" 换成 "Empower your AI"。
 *      赋能有两层:不只是多给 AI 一批验证过的点子,而是让它有更多真材料可以比较、组合,想出更有新意的东西;
 *      并且每个说法都落在一个案例、一个数字、一个出处上,经得起推敲。
 *      "connect / connector" 只留给真正的设置动作(账户页、授权页、三步说明)。
 *   3) 买单逻辑 —— 你的 AI 不可能在回答之前把上千个视频看完;$10 一个月,它不必看。
 *
 * 诚实边界(改文案前先读):
 *   · 截至 2026-12-12,案例来源几乎全是视频(1,312 个里 YouTube 1,255、Bilibili 40、TikTok 11、Douyin 3);
 *     博客、文章、新闻还不是案例来源 —— 站上不能写成"我们也从博客 / 新闻取材"。开放网页现在只出现在对照的那一栏
 *     ("AI 搜索本来就读的东西")。等书面来源真的入库,再改这里和 SourceReach。
 *   · 不点名取数用的工具 / 供应商:那是内部实现细节。页面上讲我们做了什么(逐个过完视频、记下原话和时间点),不讲用什么做的。
 *   · 数量一律从库里取(lib/library-facts.ts 的 loadSourceFacts)。视频里约三分之一是第三方创作者的拆解而不是创始人本人,
 *     所以带数字时写 "videos" 或三类并列,不把全部视频说成"创始人访谈"。
 *   · "AI 不看视频"说的是:联网搜索读的是网页,回答一个问题前不会去看几小时视频 —— 不写成"任何 AI 都读不了视频"。
 *   · 节目名是事实陈述(每个案例页本来就链到来源视频),不是背书:出现节目名的地方都带 SOURCE_DISCLAIMER。
 */

const n = (x: number) => x.toLocaleString("en-US");

/** 主按钮与全站入口的统一叫法 */
export const EMPOWER_CTA = "Empower your AI";

/** 三类来源的统一叫法(带数字的句子里用这一串,不把全部视频都叫成"访谈") */
export const SOURCE_KINDS = "founder interviews, podcast episodes and creator breakdowns";

/** 平台分布(2026-12-12 按 sources[].video_url 核过) */
export const SOURCE_PLATFORMS = "mostly YouTube, plus Bilibili, TikTok and Douyin";

/**
 * 库里确有来源视频的节目(2026-12-12 按 sources[].video_subtitle / video_title 核过,每个都有 12 个以上视频:
 * Starter Story 114、Top Founders with Nathan Latka 106、SaaS Club 47、The Koerner Office 19、
 * My First Million 14、Practical Founders 14、MicroConf 13、UpFlip 12)。加名字前先查库,没有的不写。
 */
export const SOURCE_SHOWS = [
  "Starter Story",
  "Top Founders with Nathan Latka",
  "SaaS Club",
  "My First Million",
  "The Koerner Office",
  "Practical Founders",
  "MicroConf",
  "UpFlip",
] as const;

/** 出现节目名的地方都带这一句 */
export const SOURCE_DISCLAIMER = "Independent research. Not affiliated with the shows named.";

/** 为什么是视频(一句,人和 AI 都读) */
export const WHY_VIDEO =
  "Founders say what they earn, and how they got there, out loud in interviews and podcasts. When an AI assistant searches the web it reads pages, not hours of video.";

/** 一句话交代来源(描述、llms.txt、连接器指令共用) */
export function sourcingSentence(videos: number) {
  const count = videos > 0 ? `${n(videos)} videos so far, ` : "";
  return `The cases are taken from ${SOURCE_KINDS} published as video (${count}${SOURCE_PLATFORMS}), each worked through from its full transcript.`;
}

/** 买单逻辑:两半句,后一半页面上用强调色 */
export function priceLogic(videos: number, price: number, short = false): [string, string] {
  const head =
    videos > 0
      ? `Your AI can't watch ${n(videos)} videos${short ? "." : " before it answers."}`
      : `Your AI can't watch every founder interview${short ? "." : " before it answers."}`;
  return [head, `For $${price} a month, it doesn't have to.`];
}

/** 赋能带来的三样东西(图标砖)。{total} 由页面换成库里的案例数 */
export const EMPOWER_GAINS: { icon: IconName; t: string; d: string }[] = [
  { icon: "layers", t: "More to work with", d: "{total} real cases, not the public lists every AI already has" },
  { icon: "merge", t: "New combinations", d: "A channel from one case, a pricing model from another" },
  { icon: "shield", t: "Ideas that hold up", d: "Every claim comes with a case, a figure and a source" },
];

type SourceLike = { video_subtitle?: string; video_title?: string; quotes?: { t: number }[] }[] | null | undefined;

export type Said = { at: string; show: string };

/** video_subtitle 是一句描述("Starter Story interview (Pat Walls × …)"),不是干净的节目名:认得出的节目给节目名,其余只说是播客还是访谈 */
const SHOW_MATCH: [RegExp, string][] = [
  [/starter story/i, "Starter Story"],
  [/latka/i, "Nathan Latka"],
  [/saas club/i, "SaaS Club"],
  [/my first million/i, "My First Million"],
  [/koerner/i, "The Koerner Office"],
  [/practical founders/i, "Practical Founders"],
  [/microconf/i, "MicroConf"],
  [/upflip/i, "UpFlip"],
];

function showLabel(subtitle: string) {
  for (const [rx, name] of SHOW_MATCH) if (rx.test(subtitle)) return name;
  if (/podcast/i.test(subtitle)) return "podcast";
  if (/interview/i.test(subtitle)) return "founder interview";
  return "";
}

/**
 * 一个案例的收入数字是在哪期节目、第几分几秒说出来的(取第一条带时间点的原话)。
 * 只返回时间点和节目名(都是对所有人公开的证据层);整份 sources 不往页面里带,示意图用不着。
 * t = 0 的不取:那是片头字幕里就带着数字的情况,画成 "said at 0:00" 像个占位符。
 */
export function saidOf(sources: SourceLike): Said | null {
  for (const s of sources ?? []) {
    const q = (s?.quotes ?? []).find((x) => typeof x?.t === "number" && Number.isFinite(x.t) && x.t > 0);
    if (!q) continue;
    return { at: clock(Math.floor(q.t)), show: showLabel((s.video_subtitle ?? "").trim()) };
  }
  return null;
}
