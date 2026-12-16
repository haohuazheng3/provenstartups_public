/**
 * 对所有人整篇开放的 20 个项目(2026-12-09 站长定)。
 *
 * 不是按 rank 取前 20 —— 站长原话:"零星挑一些排名前列的,但不要把排名前二十全公布出来,否则就没有钩子"。
 * 所以排名前 20 里只开 4 个(#6 #7 #13 #14),#1–#5、#8–#12 这些最亮眼的留在会员区当钩子;
 * 其余 16 个从 rank 40–331 里挑:证据硬(Verified / Founder-reported)、类别分散(SaaS、App、服务、
 * 目录站、插件、出版、简单工具)、并且是博客正文链得最多的那批 —— 博客读者点进来就能读到一整篇。
 *
 * 开放 = 每一段都给(02–05 创始人手册也给)+ 速览卡;构建提示词仍归会员。
 * 改名单只改这里:目录页、项目页、定价页样例、博客导流、llms.txt 都从这里读。
 */
export const OPEN_IDEAS = [
  "aeo-service", // #6  SaaS / AEO 服务
  "storyshort", // #7  AI 网站
  "meetoscar", // #13 SaaS
  "habitkit", // #14 消费 App
  "peptide-tracker-app", // #40 消费 App · Verified
  "bank-statement-converter", // #42 简单工具 · Verified
  "payout-class-action-app", // #43 消费 App · Verified
  "cursor-directory", // #46 目录站 · Verified
  "claude-code-seo-local-service", // #51 AI 服务
  "subscribr-yt-scriptwriter", // #65 SaaS · Verified
  "launchfast-amazon-research", // #66 SaaS · Verified
  "ai-coloring-books-kdp", // #70 数字出版 · Verified
  "gravl-ai-gym-workout-app", // #103 消费 App · Verified
  "local-biz-ai-website-flipping", // #147 AI 服务 · Verified
  "prayer-lock-faith-phone-blocker-app", // #157 消费 App · Verified
  "intune-app-packager-boring-saas", // #158 SaaS · Verified
  "website-landlord-rank-and-rent-local-leadgen", // #184 本地线索站
  "profit-ai-spreadsheet-to-shopify-app", // #295 平台插件 · Verified
  "sober-nation-recovery-local-leadgen-directories", // #310 目录站
  "waitly-restaurant-waitlist-saas", // #331 SaaS
] as const;

import { DEFAULT_PLAN, PLANS } from "./plans";

// 非会员能读的开放项目数。权益栏、定价页、FAQ、llms.txt 的文案都从它读,免得改了名单文案没跟上
const GUEST_OPEN = OPEN_IDEAS.length;

/** 定价页"会员读到的是什么"样例取自这一篇的 02 段(开放项目,本来就对所有人公开,不算泄露) */
export const PRICING_SAMPLE_SLUG = "bank-statement-converter";

/**
 * 首屏(和 /connect)示意对话里摆的三个案例(2026-12-12)。挑法:都在 OPEN_IDEAS 里(点进去能整篇读)、
 * 都有带时间点的原话(示意图里画出"这个数字是在视频第几分几秒说的")、来源各不相同 ——
 * 一期 Starter Story 访谈(第三方数据)、一段创始人访谈、一期播客(The Koerner Office)。
 * 之前是按 rank 取前三个,但排名最前的几个都没有带时间点的原话,画不出"从视频里来"这件事。
 * 库里查不到或没有金额的会被跳过,不够三个时用 rank 靠前的补(lib/demo-cases.ts)。
 */
export const DEMO_PICKS = ["bank-statement-converter", "meetoscar", "website-landlord-rank-and-rent-local-leadgen"] as const;

export const SITE = {
  name: "ProvenStartups",
  domain: "provenstartups.com",
  url: process.env.NEXT_PUBLIC_APP_URL || "https://provenstartups.com",
  tagline: "AI startup ideas with revenue receipts",
  // 2026-12-12:描述带上来源壁垒(访谈、播客这类视频,AI 联网搜索不看)。这句进 Organization / WebSite 的 JSON-LD、
  // llms.txt 的开头和各页的默认描述,AI 读到的第一句就是它。定位见 lib/positioning.ts。
  description:
    "A directory of AI business ideas taken from founder interviews, podcasts and creator breakdowns: hours of video that AI search doesn't watch. Each one is graded by the evidence behind its numbers, with revenue figures, playbooks and full source receipts.",
  // 2026-12-11 起三档会员(lib/plans.ts):Light $5 / Standard $10 / Pro $20。
  // 站长定:对外的"会员价"就是标准档的 $10 —— 全站入会按钮、文案里的价格都读 priceMonthly;
  // $5 的 Light 是给"自己一篇篇读、不怎么用 AI"的人做的轻量版,只在定价页和按钮下的小字里出现(priceLight)。
  priceMonthly: PLANS[DEFAULT_PLAN].priceMonthly,
  priceLight: PLANS.light.priceMonthly,
  // 站内 AI 的名字。Scout = 站上自己的 AI,把全部拆解当知识库;两个模型档叫 Solar / Galaxy(lib/plans.ts 的 SCOUT_MODELS)
  ai: {
    name: "Scout",
    // 一句话说清它是什么(悬浮条、定价页、账户页都用这一句,不另写)
    line: "ProvenStartups' own AI, with every startup breakdown in the library as its knowledge base",
    askName: "Ask the library",
  },
  // 会员制文案的唯一事实源(定价页 / 升级卡 / Header / 成功页都从这里读,不允许另写一份)。
  // 2026-12-11 站长定:不再叫 "Unicorn Club",去掉这类名头,就是朴素的会员制;档位名 Light / Standard / Pro。
  membership: {
    // 所有入会按钮的措辞都从这里读,不允许手写
    // 2026-12-11 站长嫌按钮字多:从 "Become a member" 缩成一个词;价格由 JoinLabel 画成按钮里的小标
    cta: "Join",
    badge: "Members",
    // 2026-09-22 改为会员制:游客与免费账号同视野,只有会员看全部。
    // 之前"免费账号解锁全部"三个月里 8 个注册 0 付费 —— 免费给得太多,卖的东西没人见过。
    // 2026-11-06 墙改到段落上:每个项目都公开(01 故事、06 以后、收入、来源与原话),
    // 只有 02–05 四段固定的创始人手册归会员;不再有"前 50 篇全免费"、也不再有会员专供项目。
    // 依据是 8 位付费会员的阅读记录:02 是会员停留最久的一段(22%),03 其次(14%);速览卡、构建提示词各 3%。
    // 2026-11-11 两层墙(站长定):改版后 4 天 0 付费(之前约 1 笔/天),8 位会员里 5 位是在目录页
    // 看到"只开放前 N 个、其余锁着"才付的。所以恢复项目层的锁,只开放前 guestVisibleCount 个;
    // 段落层的锁保留 —— 开放的那 20 个里 02–05 照样锁。
    // 2026-12-09 回到 10 月那种"开放的整篇免费、其余锁"(站长定):11-06 起付费率从约 2.7% 掉到约 0.5%。
    // 开放的 20 个(OPEN_IDEAS,站长挑的,不是 rank 前 20)连 02–05 都给;其余项目照旧 01 全文、02–05 给开头、06 以后只露标题。
    pitch: "Every breakdown, every filter, and an AI that has read all of it. One membership.",
    // 每一档都有的权益(档位之间只差 AI 的次数和连接器,见 lib/plans.ts;定价页的对比表从那里读)
    perks: [
      `All ideas, every section — not just the ${GUEST_OPEN} open ones`,
      "Founder playbooks on every idea: first customers from zero, the first dollar, what turned the flywheel, the silent stretch",
      "Quick-reference card on every idea: acquisition channels, replication playbook, risks & traps, our verdict",
      // 2026-12-11:问库 + Scout 取代"全库导出"成为"把库交给 AI"的方式
      "Ask the library in plain words and get every idea that fits, plus Scout, our own AI with every breakdown as its knowledge base",
      "Empower your own Claude or ChatGPT: connected to the library, it builds its ideas on real cases with sources (Standard and Pro)",
      // 2026-10-14 站长要求:The Drop(新入库一批项目的看点)写进权益栏当钩子。
      // 2026-12-09:导入自 11-10 起暂停、批量也从来不是固定的 50–100,去掉"每 3 天 / 50–100"这类兑现不了的节奏承诺
      // 2026-12-11 站长定:流水线恢复,改成每周一期(每周新增 150–200 个),权益栏写回"每周";批量数字不写进文案
      "The Drop: a weekly email on the newest batch of ideas and what's worth stealing from it",
      "Pain-point filters: verified only, solo-buildable, first revenue in weeks, by country and tool",
      "Build specs: 10 tailored, paste-into-Claude-Code specs a week",
    ],
    // 锁定项目上给预览的段号。1,403 个项目全都有 01–05,02–05 的标题完全一致(2026-11-06 核过库),按段号锁不会漏。
    // 锁定项目:01 全文;这四段非会员只见标题 + 开头两句 + 词形条(见 LockedSection);06 以后只露标题。开放项目全部给。
    lockedSections: ["02", "03", "04", "05"],
    // 定价页/FAQ/llms.txt 里描述这四段的统一说法
    lockedSectionsLabel: "first customers, first dollar, the flywheel, the silent stretch",
    // 2026-09-23 用户决定:全站不承诺退款,任何页面不出现退款字样;只保留"随时一键取消"
    guarantee: "Cancel anytime, in one click",
    // 入会按钮下面的小字:标准价之外还有一个只读书的轻量档
    lightNote: `Reading only? The Light plan is $${PLANS.light.priceMonthly}/mo`,
  },
  // 非会员(游客 = 免费账号 = 爬虫)能整篇读的项目数 = OPEN_IDEAS 的长度(2026-12-09 起是挑选名单,不是 rank 前 N)。
  // 这些项目每一段 + 速览卡都开放;其余项目非会员只读 01 + 收入/证据/来源/原话,02–05 给开头两句,06 以后只露标题。
  guestVisibleCount: GUEST_OPEN,
  adminEmail: "haohuazheng001@gmail.com",
  contactEmail: "contact@provenstartups.com",
  // 构建功能配额:成本账见 docs/plan-2026-09-22-club.md(Sonnet 5 ≈ $0.06/次);三档都一样
  buildsPerWeek: 10,
  buildsPerMonthCap: 40,
} as const;

/**
 * 官方账号。这是唯一事实源 —— footer 的「官方账号」区和 Organization schema 的
 * sameAs 都从这里读,不允许任何页面另写一份 URL。
 *
 * 这些外链是 nofollow 的,目的不是传权重,而是让 Google 与 AI 确认:这些账号与
 * 官网是同一个实体。所以品牌名写法与描述在每个平台必须逐字一致(见 seo.md 品牌资产包)。
 *
 * **只挂品牌官方号。** 站长个人名下的账号(X @zheng_haohua、Medium @haohuazheng001、
 * Quora Haohua-Zheng-1)即使发过本站内容也不放进来 —— sameAs 声明的是"这是同一个
 * 实体",把个人号混进去等于告诉 Google 品牌实体就是这个人,反而稀释品牌实体。
 * 那几个账号照常带 bio 链接与正文链接,只是不进 sameAs。
 */
export const SOCIAL = [
  { name: "LinkedIn", handle: "ProvenStartups", url: "https://www.linkedin.com/company/provenstartups/" },
  { name: "GitHub", handle: "ProvenStartups", url: "https://github.com/ProvenStartups" },
  { name: "Reddit", handle: "u/ProvenStartups", url: "https://www.reddit.com/user/ProvenStartups/" },
  { name: "Pinterest", handle: "ProvenStartups", url: "https://www.pinterest.com/ProvenStartups/" },
] as const;
