/**
 * 会员三档(2026-12-11 站长定)。这是档位、价格、配额的唯一事实源:
 * 定价页、账户页、结账、Stripe 回调、问库 / Scout / 连接器的配额都从这里读,不允许另写一份数字。
 *
 * 定位:Standard($10)是标准会员;Light($5)是给"自己一篇篇读"的人做的轻量版;
 * Standard / Pro 面向用 AI 查库的人(连接自己的 ChatGPT / Claude 只有这两档有)。
 * 不再有"全库导出":以后把库交给 AI 的方式是连接器(老会员保留导出,见 users.legacy_export)。
 *
 * 成本账(2026-12-11 实测,OpenAI 标准价):问库(luna)$0.0002–0.005/次;Scout Solar(sol)$0.025–0.048/条;
 * Scout Galaxy(astra,深度模式:多读案例 + 失败案例 + 完整分析)约 $0.27–0.30/条。
 * 按配额用满(问库取 $0.002、Solar $0.048、Galaxy $0.30)算,每月 AI 成本约:Light $1.0、Standard $3.5、Pro $8.4;
 * 对应扣掉 Stripe 手续费后的净收入 $4.55 / $9.41 / $19.12。连接器不调模型,成本只有函数和数据库查询。
 * 全站每月 AI 总开销另有一道闸:AI_MONTHLY_BUDGET_USD(默认 50),超了问库和 Scout 暂停到下月(lib/ai/usage.ts)。
 */
export const PLAN_IDS = ["light", "standard", "pro"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export type Plan = {
  id: PlanId;
  name: string;
  priceMonthly: number;
  /** 一句话说清这一档是给谁的 */
  blurb: string;
  /** 问库:每天次数(UTC 自然日) */
  askPerDay: number;
  /** Scout Solar / Galaxy:每周次数(UTC 周一 00:00 重置),每发一条消息算一次 */
  solarPerWeek: number;
  galaxyPerWeek: number;
  /** 能否把自己的 ChatGPT / Claude 连到库上(MCP 连接器) */
  connector: boolean;
  /** 连接器每日上限:搜索次数、完整拆解读取次数(防止一条条把全库读走) */
  connectorSearchPerDay: number;
  connectorReadsPerDay: number;
};

export const PLANS: Record<PlanId, Plan> = {
  light: {
    id: "light",
    name: "Light",
    priceMonthly: 5,
    blurb: "For reading the library yourself",
    askPerDay: 10,
    solarPerWeek: 2,
    galaxyPerWeek: 0,
    connector: false,
    connectorSearchPerDay: 0,
    connectorReadsPerDay: 0,
  },
  standard: {
    id: "standard",
    name: "Standard",
    priceMonthly: 10,
    blurb: "The full membership, with your own AI empowered",
    askPerDay: 20,
    solarPerWeek: 5,
    galaxyPerWeek: 1,
    connector: true,
    connectorSearchPerDay: 300,
    connectorReadsPerDay: 60,
  },
  pro: {
    id: "pro",
    name: "Pro",
    priceMonthly: 20,
    blurb: "For heavy AI use, with the highest limits",
    askPerDay: 40,
    solarPerWeek: 10,
    galaxyPerWeek: 3,
    connector: true,
    connectorSearchPerDay: 1000,
    connectorReadsPerDay: 150,
  },
};

/** 站上默认摆出来的那一档:所有"入会"按钮上的价格、定价页居中的卡片 */
export const DEFAULT_PLAN: PlanId = "standard";

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && (PLAN_IDS as readonly string[]).includes(v);
}

export function planRank(id: PlanId): number {
  return PLAN_IDS.indexOf(id);
}

/** Stripe 价格 ID(只在服务端读)。Light 沿用上线以来的 STRIPE_PRICE_ID。 */
export function priceIdFor(id: PlanId): string | null {
  const v =
    id === "light"
      ? process.env.STRIPE_PRICE_ID
      : id === "standard"
        ? process.env.STRIPE_PRICE_ID_STANDARD
        : process.env.STRIPE_PRICE_ID_PRO;
  return v || null;
}

/** 由 Stripe 价格 ID 反查档位(回调写权益时用;认不出返回 null) */
export function planForPriceId(priceId: string | null | undefined): PlanId | null {
  if (!priceId) return null;
  for (const id of PLAN_IDS) if (priceIdFor(id) === priceId) return id;
  return null;
}

/** 本站全部价格 ID(认领"这条订阅是不是本站的"时兜底用) */
export function ourPriceIds(): string[] {
  return PLAN_IDS.map(priceIdFor).filter((v): v is string => !!v);
}

/** Scout 的两个模型档。站上只叫 Solar / Galaxy;背后的模型写在这里。 */
export const SCOUT_MODELS = {
  solar: { id: "solar", name: "Solar", label: "Scout Solar", model: "gpt-6.2-sol", tagline: "Fast and sharp, for everyday questions" },
  galaxy: { id: "galaxy", name: "Galaxy", label: "Scout Galaxy", model: "gpt-6.2-astra", tagline: "The deep read: more cases, the failures too, a full analysis" },
} as const;
export type ScoutModelId = keyof typeof SCOUT_MODELS;

export function isScoutModelId(v: unknown): v is ScoutModelId {
  return v === "solar" || v === "galaxy";
}

export function scoutWeeklyLimit(plan: Plan, model: ScoutModelId): number {
  return model === "solar" ? plan.solarPerWeek : plan.galaxyPerWeek;
}
