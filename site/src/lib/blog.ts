/**
 * 博客分类架构。
 *
 * 2026-10-03 收缩:第一轮电商模板的 6 个分类(start-cheap / physical-products / print-on-demand /
 * platform-guides / shop-operations / who-its-for)连同其中的文章已删除或合并,清单见 src/lib/retired-blog.ts。
 * 2026-10-07 第二轮:store-economics(Etsy/Shopify/代发货)与 what-it-really-pays(泛小生意收入)整类下线。
 * 留下的 15 个分类只围绕一件事:有收入证据的创业项目 —— 点子与商业模式、真实收入、用 AI 做产品、
 * 经营与失败。新文章只进这些分类,不要再开开店操作、供货商、人群副业一类的选题。
 *
 * 每个分类页本身就是一个枢纽页(Pillar):有自己的目标关键词、一段真正有用的导读、
 * 链向全部子文章。分类页去吃头部词,文章去吃长尾 —— 不把头部词浪费在裸列表上。
 * 每个分类控制在 ≤20 篇,超出再分页(分页可抓取)。
 */
export const BLOG_CATEGORIES = [
  {
    slug: "startup-ideas",
    title: "Startup Ideas",
    play: "P01",
    /** 枢纽页目标词(与文章长尾不重叠) */
    targetKeyword: "small business ideas",
    blurb:
      "Business models that already print revenue, sorted by how hard they are to copy — not by how good they sound.",
  },
  {
    slug: "digital-products",
    title: "Digital Products & Media",
    play: "P03",
    targetKeyword: "",
    blurb:
      "Newsletters, templates, creator and media businesses: zero marginal cost, infinite competition, and what the ones with receipts actually earn.",
  },
  {
    slug: "revenue-reality",
    title: "Revenue Reality",
    play: "P07",
    targetKeyword: "",
    blurb:
      "What companies like ElevenLabs, Midjourney and Supabase actually report — every public figure graded, and where the numbers stop being trustworthy.",
  },
  {
    slug: "risks-and-rules",
    title: "Why Startups Fail",
    play: "P09",
    targetKeyword: "",
    blurb:
      "Documented failures, including the ones that made money first — what actually killed them, stated before you spend yours.",
  },
  // ── 开发者 / vibe coder / 一人创业者向的九个板块 ──
  // 枢纽词只绑经精确查量验证过的;没有合适词的板块(saas-metrics)老实做索引页,
  // 硬塞一个词会和板块内的文章互抢 SERP。
  {
    slug: "vibe-coding",
    title: "Vibe Coding",
    play: "D01",
    targetKeyword: "vibe coders",
    blurb:
      "Prompting an AI until it works is now a real way to ship a product. Here is what the people doing it actually earn — and where it stops working.",
  },
  {
    slug: "ai-coding-tools",
    title: "AI Coding Tools",
    play: "D02",
    targetKeyword: "claude code",
    blurb:
      "Claude Code, Cursor, Lovable, Bolt, Replit. Ranked not by feature list but by how many shipped products with real revenue came out of each one.",
  },
  {
    slug: "ai-agencies",
    title: "AI Agencies & Agents",
    play: "D03",
    targetKeyword: "ai automation business",
    blurb:
      "What AI service businesses actually charge, deliver, and keep. The retainer numbers nobody puts in their pitch deck.",
  },
  {
    slug: "saas-metrics",
    title: "SaaS Metrics",
    play: "D04",
    targetKeyword: "",
    blurb:
      "MRR, ARR, run rate and pricing models — read against real figures from one-person products, so you can tell a real revenue claim from a dressed-up one.",
  },
  {
    slug: "solo-founders",
    title: "Solo & Bootstrapped",
    play: "D05",
    targetKeyword: "solo entrepreneur",
    blurb:
      "246 of the products indexed here are run by one person. This is the income distribution, including the part where most of them make very little.",
  },
  {
    slug: "build-and-ship",
    title: "Build & Ship",
    play: "D06",
    targetKeyword: "company boilerplate examples",
    blurb:
      "Chrome extensions, no-code builders, concierge MVPs and scope calls — how small products actually got out the door.",
  },
  {
    slug: "side-income",
    title: "Side Income",
    play: "D07",
    targetKeyword: "how to earn side income",
    blurb:
      "Digital products and side projects for people who can already build. Sorted by return on the hours, not by how good the pitch sounds.",
  },
  {
    slug: "launch-and-growth",
    title: "Launch & Growth",
    play: "D08",
    targetKeyword: "content marketing saas",
    blurb:
      "Validation, the first market to win, and the channels that brought first customers — for products with no marketing budget and no audience.",
  },
  {
    slug: "built-with-ai",
    title: "Built With AI",
    play: "D09",
    targetKeyword: "ai coding assistant",
    blurb:
      "Every indexed product grouped by the tool that built it, with its revenue figure and evidence grade attached.",
  },
  // ── 第四轮:按商业模型问"到底赚多少"。这四个板块的枢纽词一律留空 ──
  // 聚类做彻底之后,同簇里已经没有未被文章占用的达标词了。硬塞一个,分类页就会
  // 和自己板块内的文章抢同一批 SERP 位置 —— saas-metrics 上一轮就是这么处理的。
  // 分类页照样按枢纽页建设(导读 + 全量子文章链接 + 面包屑),只是不认领目标词。
  {
    slug: "app-revenue",
    title: "App Revenue",
    play: "E02",
    targetKeyword: "",
    blurb:
      "What apps earn after the store takes its cut — build costs, revenue models, and the disclosed figures behind them.",
  },
  {
    slug: "blogs-and-affiliate",
    title: "Blogs & Affiliate",
    play: "E03",
    targetKeyword: "",
    blurb:
      "Traffic only becomes income through a handful of mechanisms. Here is which one carries the money, and what the sites running it actually report.",
  },
  // 2026-12-09 AEO 底座 v3:按"问题簇"开的分类,装一问一页的 AEO 页(每类 ≤20 篇)
  {
    slug: "idea-check",
    title: "Idea Checks: B2B Software & Services",
    play: "AEO",
    targetKeyword: "has anyone made money with",
    blurb:
      "Has anyone actually made money selling the software or service you're considering? Each check counts the businesses in the ProvenStartups Index that already do it, what they report earning, and how solid that evidence is.",
  },
  {
    slug: "app-idea-check",
    title: "Idea Checks: Apps, Creators & Content",
    play: "AEO",
    targetKeyword: "has anyone made money with an app",
    blurb:
      "Apps, games, templates, courses and creator businesses: each check lists the ones in the ProvenStartups Index that already make money, with reported revenue and evidence grade.",
  },
  {
    slug: "ideas-by-situation",
    title: "Ideas by Situation",
    play: "AEO",
    targetKeyword: "what business can I start",
    blurb:
      "A full-time job, no coding, no appetite for sales calls, a cofounder or none: each page filters the ProvenStartups Index down to the businesses built under that constraint.",
  },
  {
    slug: "first-customers",
    title: "First Customers",
    play: "AEO",
    targetKeyword: "how to get first customers",
    blurb:
      "Which channels brought the first customers to businesses that now make money — measured across the ProvenStartups Channel Index, by business type and team size.",
  },
  {
    slug: "research",
    title: "Research & Data",
    play: "AEO",
    targetKeyword: "startup revenue statistics",
    blurb:
      "Benchmarks and reports built from the ProvenStartups Index: how much small online businesses report earning, how much of it is verified, and what the solo ones have in common.",
  },
  {
    slug: "timing-checks",
    title: "Is It Too Late?",
    play: "AEO",
    targetKeyword: "is it too late to start",
    blurb:
      "Is it too late to build that app, channel or agency in 2026? Each check shows how many businesses in the ProvenStartups Index ride a closing window versus an evergreen demand.",
  },
  // 2026-12-12 站长要的「赋能你的 AI」问题簇:用户问自己的 AI"怎么让你更会想创业点子""你能不能看播客"时,
  // 要有一页正好回答它。两个分类各管一半:怎么让 AI 想得更好 / AI 够不着的来源(视频访谈、播客)。
  // 口径与诚实边界同 lib/positioning.ts:只说视频来源,不说博客新闻是来源;不点名取数工具。
  {
    slug: "ai-startup-ideas",
    title: "Startup Ideas With AI",
    play: "AEO",
    targetKeyword: "",
    blurb:
      "Getting ChatGPT, Claude or Gemini to come up with business ideas that hold up: why the defaults come out generic, and what changes when the AI has real businesses to work from.",
  },
  {
    slug: "founder-interviews-and-ai",
    title: "Founder Interviews & AI",
    play: "AEO",
    targetKeyword: "",
    blurb:
      "The real numbers are often said out loud, on podcasts and founder interviews that web search never reads. What an AI can and cannot pull from video, and how to give it what is in there.",
  },
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

/**
 * AEO 分类枢纽页:每个分类页自己回答一个总括问题(H2 + 导读),首屏放对应工具。
 * 导读里的数字用实时 token([[s.*]]),分类页渲染时替换。
 */
export const CATEGORY_HUBS: Record<string, { question: string; intro: string[]; tool?: string }> = {
  "idea-check": {
    question: "Has anyone made money with a B2B software or service idea like mine?",
    intro: [
      "Usually yes, and the useful question is how many and how much. Each check below filters the ProvenStartups Index to one niche, lists every business in it, and gives the median reported revenue and the share of figures that are third-party verified.",
      "B2B niches tend to show higher revenue per business than consumer ones but fewer solo founders: across the index, the median SaaS business reports [[s.median:saas]] and [[s.soloPct:saas]] of them are run by one person.",
    ],
    tool: "ideacheck",
  },
  "app-idea-check": {
    question: "Has anyone made money with an app or content idea like mine?",
    intro: [
      "Each check below lists the apps, games, templates, courses and creator businesses in the ProvenStartups Index that already do the idea, with reported revenue and evidence grade.",
      "The median consumer app in the index reports [[s.median:consumer-apps]], and the most common channel among them is [[s.ch1:consumer-apps]] ([[s.ch1Pct:consumer-apps]]).",
    ],
    tool: "ideacheck",
  },
  "ideas-by-situation": {
    question: "What business can someone in my situation actually build?",
    intro: [
      "Start from the constraint, not the idea. Each page applies one constraint — time, skill, temperament, team or budget — to the ProvenStartups Index and lists the businesses that were built under it, with what they report earning.",
      "Constraints narrow the field less than people expect: [[s.count:side-project]] businesses in the index were built by one person with little capital and a moderate build, with a median of [[s.median:side-project]].",
    ],
    tool: "ideacheck",
  },
  "first-customers": {
    question: "How do small online businesses get their first customers?",
    intro: [
      "Through a short list of channels that depends mostly on the type of business. Across the ProvenStartups Channel Index the most used channel family is [[s.ch1:all]] ([[s.ch1Pct:all]] of businesses), followed by [[s.ch2:all]] and [[s.ch3:all]].",
      "Each page below takes one channel or one type of business and shows how many businesses in the index used it and what those businesses report earning.",
    ],
    tool: "channelfinder",
  },
  research: {
    question: "How much do small online businesses really make, and how much of it is verified?",
    intro: [
      "The reports below are built from the ProvenStartups Index of [[s.count:all]] small online businesses. Of those that report a monthly figure, the median is [[s.median:all]]; [[s.verified:all]] carry third-party verified revenue.",
      "Every table comes with its method and data date; the numbers update as businesses are added.",
    ],
    tool: "revenuecheck:solo",
  },
  "timing-checks": {
    question: "Is it too late to start this business in 2026?",
    intro: [
      "Each check separates businesses riding a time-limited window from those serving evergreen demand. In the ProvenStartups Index, [[s.windowPct:all]] of businesses depend on a window; their median reported revenue is [[s.median:window]], against [[s.median:evergreen]] for evergreen ones.",
    ],
    tool: "ideacheck",
  },
  "ai-startup-ideas": {
    question: "How do I get my AI to come up with startup ideas that hold up?",
    intro: [
      "Give it real businesses to work from. Asked cold, an assistant answers from memory and lands on the same well-known list everyone else gets. Given cases with revenue figures, channels and failures, it can compare them, recombine parts of them and check its own suggestions against what already happened.",
      "Each page below takes one way people use ChatGPT, Claude or Gemini for business ideas: what works, what does not, and the cases behind the answer. The ProvenStartups Index holds [[s.count:index]] of them, taken from [[src.videos]] founder interviews, podcasts and breakdowns on video.",
    ],
  },
  "founder-interviews-and-ai": {
    question: "Where can my AI find what founders only say on podcasts and in interviews?",
    intro: [
      "Mostly nowhere it can search. Founders tend to give the real numbers out loud, on podcasts, in founder interviews and on YouTube channels, and that talk rarely ends up as a web page. Web search reads pages, so an assistant seldom reaches it.",
      "The pages below cover what an AI can and cannot pull from video, which shows carry the most real figures, and how to hand an assistant what is in them. The ProvenStartups library has worked through [[src.videos]] such videos so far.",
    ],
  },
};

export type BlogImage = {
  url: string;
  alt: string;
  photographer?: string;
  creditUrl?: string;
};

export type BlogPost = {
  slug: string;
  category: BlogCategory["slug"];
  title: string;
  description: string;
  published: string; // ISO date
  updated?: string;
  /** 绑定的关键词(主词在前),用于内部核对,不渲染 */
  keywords?: string[];
  /** Pexels 配图 2-3 张,带摄影师署名 */
  images?: BlogImage[];
  /** 从正文抽出的 FAQ,喂 FAQPage schema */
  faqs?: { q: string; a: string }[];
  body: string; // markdown
  /**
   * 搜索结果里的标题(<title>,不带品牌后缀)。和 H1(title)故意不同:两者各自对准一个主要搜索意图,
   * Google 会按用户的搜索词在 <title>、H1 和下面的意图卡片标题里挑最贴切的一条展示。
   */
  seoTitle?: string;
  /**
   * "按你的问题直接跳转":每张卡对准一组搜索词背后的动机 —— 卡片标题就是那组词该看到的标题,
   * 一句话先给答案,anchor 指向正文里专门回答它的 H2(用 H2 原文,渲染时转成锚点 id)。
   */
  intents?: { title: string; answer: string; anchor: string }[];
  /** 正文里 {{cases}} 处渲染的真实案例卡(项目 slug,数据实时取库) */
  cases?: string[];
  /** 正文里 {{cta}} 处(没有占位则在文末)渲染的、贴合本文意图的下一步 */
  cta?: { title: string; text: string; href: string; label: string };
  /** AEO 底座 v3(2026-12-09):一问一页的结构字段。有它的页面按 AEO 模板渲染(结论块 → 要点 → 元信息行 → 首屏工具 → 正文 → FAQ → 上一问/下一问 → Cite this page) */
  aeo?: AeoMeta;
};

export type AeoMeta = {
  /** H1 = 用户在 AI 里问的原句;没有就用 title */
  question?: string;
  /** H1 下第一块:40–80 词直接答案,品牌以数据来源身份出现,块内无外链(可含 [[s.x:seg]] 实时记号) */
  capsule: string;
  /** Key takeaways 3–5 条,每条独立成立 */
  takeaways: string[];
  /** 元信息行 "Method/Source: …" 的那一句 */
  method: string;
  /** fan-out 清单(主 1–2 条标 main;src = 推演 | grounding | 实测),只做记录与核对,不渲染 */
  fanout?: { q: string; main?: boolean; src?: string }[];
  /** 首屏工具/数据块的占位名(与正文 {{…}} 同一套),渲染在元信息行之下 */
  tool?: string;
  /**
   * 2026-12-10 阅读自然感版式(站长定):首屏只留 H1 → 结论段 → 正文;要点、方法、工具、引用挪到正文之后。
   * 只对改写过的页打开;有流量、不许动的页不设它,渲染保持原样。规则见 CLAUDE.md「AEO 页的阅读自然感」。
   */
  reader?: boolean;
  /** 意图等级与转化路径(记录用) */
  intent?: "A" | "B";
  path?: string;
  /** 所属问题簇与下一问("category/slug");上一问由反向指针算出 */
  cluster?: string;
  next?: string;
  /** Dataset schema:本页用到的带品牌数据集 */
  dataset?: { name: string; description: string };
  /** 推荐/比较类问题:如实的适合谁 / 不适合谁 */
  fit?: { best: string; notFor: string };
};

/**
 * 文章从 src/content/blog/<category>/<slug>.json 读。
 * 不塞进这个数组 —— 200 篇会让单个 TS 文件涨到 1.6MB,构建和编辑都难受。
 */
function loadPosts(): BlogPost[] {
  // 只在 server 端跑;client bundle 里 fs 不存在
  if (typeof window !== "undefined") return [];
  // 这里必须同步读盘(模块顶层就要拿到 BLOG_POSTS),而 import() 是异步的;
  // 又不能用顶层静态 import —— 那会把 fs 打进 client bundle 直接构建失败。
  // 所以 require 是唯一可行解,定向豁免而不是关掉整条规则。
  /* eslint-disable @typescript-eslint/no-require-imports */
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const root = path.join(process.cwd(), "src", "content", "blog");
  if (!fs.existsSync(root)) return [];
  const out: BlogPost[] = [];
  for (const cat of fs.readdirSync(root)) {
    const dir = path.join(root, cat);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".json")) continue;
      try {
        const post = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as BlogPost & {
          bodyFile?: string;
        };
        // Large research assets keep their prose in a sibling Markdown file so the
        // downloadable data, metadata, and article body can each be reviewed cleanly.
        if (post.bodyFile) {
          post.body = fs.readFileSync(path.join(dir, post.bodyFile), "utf8");
        }
        out.push(post);
      } catch {
        // 单篇坏掉不该拖垮整个博客
      }
    }
  }
  return out;
}

export const BLOG_POSTS: BlogPost[] = loadPosts();

export function postsByCategory(cat: string) {
  return BLOG_POSTS.filter((p) => p.category === cat).sort((a, b) =>
    b.published.localeCompare(a.published)
  );
}

/** 问题簇里的上一问:谁的 aeo.next 指向本页 */
export function prevQuestion(cat: string, slug: string) {
  const key = `${cat}/${slug}`;
  return BLOG_POSTS.find((p) => p.aeo?.next === key) ?? null;
}

export function postByKey(key?: string) {
  if (!key) return null;
  const [c, s] = key.split("/");
  return getPost(c, s);
}

export function getPost(cat: string, slug: string) {
  return BLOG_POSTS.find((p) => p.category === cat && p.slug === slug) ?? null;
}

export function categoryBySlug(slug: string) {
  return BLOG_CATEGORIES.find((c) => c.slug === slug) ?? null;
}
