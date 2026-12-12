import Link from "@/components/HoverLink";
import { countryCode } from "@/lib/country";

export type RowProject = {
  slug: string;
  rank: number;
  tier: string;
  category: string;
  timing: string;
  evidence: string;
  name: string;
  tagline: string;
  revenue: string | null;
  team: string | null;
  region: string | null;
  difficultyDots: number | null;
  oneLiner: string | null;
  potentialStars: number | null;
  /** 历史字段。2026-11-06 起没有会员专供项目,列表不再按它显示徽章或锁;库里已全部置 false */
  memberOnly: boolean;
};

/** 证据等级 → 色标 + 可读名。emoji 在 SSR/浏览器间的字素切分不一致,一律查表。 */
const EV: [prefix: string, cls: string, label: string][] = [
  ["✅", "ev-hard", "Third-party verified"],
  ["🗣", "ev-founder", "Founder-reported"],
  ["📎", "ev-creator", "Creator-relayed"],
  ["🔮", "ev-unproven", "Unproven"],
];

export function evidenceOf(evidence: string) {
  const s = evidence.trim();
  const hit = EV.find(([p]) => s.startsWith(p));
  return { cls: hit?.[1] ?? "ev-unproven", label: hit?.[2] ?? "Unknown" };
}

export function tierShort(tier: string) {
  const m = tier.match(/Tier\s*(\d)/i);
  return m ? `T${m[1]}` : tier.split(" · ")[0];
}

/** 目录已经不只有美元 —— 韩元、泰铢、肯尼亚先令、兹罗提都要认得出来。 */
const CURRENCY =
  "\\$|€|£|¥|₩|₹|₺|฿|₦|₪|₫|R\\$|KSh|PLN|NGN|AED|SGD|AUD|CAD|CHF|SEK|NOK|DKK|ZAR|BRL|MXN|INR|JPY|KRW|TRY|THB|VND|IDR|PHP|MYR|TWD|HKD|RMB|CNY";

// 数量级既可能是 "32M" 也可能是 "32 million" —— 两种都收,输出统一成单字母
// 印度口径的 crore(千万)/ lakh(十万)也收:"₹8 crore" 截成 "₹8" 会误导
const MAG = "(?:[KMB]\\b|\\s*(?:thousand|million|billion|bn|crore|lakh)\\b)";

const AMOUNT = new RegExp(
  `(?:≈|~)?\\s*(?:${CURRENCY})\\s?[\\d.,]+\\s*${MAG}?\\+?` +
    `(?:\\s*[-–—]\\s*(?:${CURRENCY})?\\s?[\\d.,]+\\s*${MAG}?)?` +
    `(?:\\s*\\/\\s*(?:mo|month|yr|year|day|wk|week))?`,
  "gi"
);

/** 收入字段开头就声明没有数字的,别把这句话塞进金额列。 */
const NOT_DISCLOSED = /^no\s+revenue|^revenue\s+not\s+disclosed|^amount\s+undisclosed|^undisclosed/i;

/**
 * 收入原文第一段里"正主"金额的位置(去掉括号旁注之后的文本里)。
 * "$0 → ~$300K" 这类成长叙述里,读者要的是箭头右边那个。
 * 取箭头后的第一个而不是整段最后一个 —— 后面往往还跟着成本、净利
 * 或行业区间,那些不是这门生意的收入。
 * 也只认显式箭头:"revenue from one account" 里的 from/to 同样会命中。
 * lib/revenue-label.ts 用这个位置去读金额紧挨着的口径词("MRR"、"total"、"a month")。
 */
export function amountSpan(head: string): { text: string; start: number; end: number } | null {
  const re = new RegExp(AMOUNT.source, "gi");
  const all = [...head.matchAll(re)];
  if (!all.length) return null;
  const arrow = head.search(/→|->|⇒/);
  const m = (arrow >= 0 ? all.find((x) => (x.index ?? 0) >= arrow) : undefined) ?? all[0];
  const start = m.index ?? 0;
  return { text: m[0], start, end: start + m[0].length };
}

/**
 * 行里只放一个干净的金额。
 * 原始串长短悬殊("≈$115K/mo net profit (single month)"),整串铺开就无法上下对齐比较。
 * 叙述成长轨迹时("KSh 200 → KSh 1.5M in 18 months")取终值,读者关心的是它做到了多少。
 */
export function amountOf(revenue: string | null) {
  if (!revenue) return null;
  // 括号里装的是换算值或旁注("(~$180-300)"、"(deal size $1,650 → $12,000)"),
  // 连里面的箭头一起剥掉,否则旁注能顶掉正主。
  const head = revenue.split("·")[0].replace(/\([^)]*\)/g, " ").trim();
  if (NOT_DISCLOSED.test(head)) return null;

  const span = amountSpan(head);
  if (span) {
    return span.text
      .trim()
      .replace(/\s*thousand\b/gi, "K")
      .replace(/\s*(?:million)\b/gi, "M")
      .replace(/\s*(?:billion|bn)\b/gi, "B")
      .replace(/\s+/g, "")
      .replace(/(\d)(crore|lakh)/gi, "$1 $2")
      .replace(/[,.;:]+$/, "");
  }
  return head.length > 14 ? head.slice(0, 14).trimEnd() + "…" : head;
}

function Bars({ n, max = 5 }: { n?: number | null; max?: number }) {
  if (n == null) return null;
  return (
    <span className="inline-flex items-center gap-[2px]" title={`Difficulty ${n}/${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span
          key={i}
          className={`h-[9px] w-[2.5px] rounded-full ${i < n ? "bg-t3" : "bg-line"}`}
        />
      ))}
    </span>
  );
}

function LockGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="h-3 w-3 shrink-0 text-t4" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="7" width="10" height="7" rx="2" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

/**
 * 目录与首页共用的一行。
 * `locked`:非会员看到的锁定行(只开放 SITE 的 OPEN_IDEAS 那 20 个挑选项目)——
 * 金额、名称、一句话模糊 + 锁形图标。锁定行照样进详情页(01 故事、收入、来源对所有人公开),不直接甩到定价页。
 * `mark`:不模糊,只在名字旁标一下 —— 首页给非会员标出哪些能整篇免费读("open")、哪些在俱乐部里("locked")。
 */
export default function ProjectRow({
  p,
  index,
  locked = false,
  lockedLabel,
  mark,
  note,
}: {
  p: RowProject;
  index?: number;
  locked?: boolean;
  /** 锁定行的无障碍名(默认"名称 — preview") */
  lockedLabel?: string;
  mark?: "open" | "locked";
  /** 行下面的一句说明(问库结果:为什么符合 / 差在哪) */
  note?: string;
}) {
  const amount = amountOf(p.revenue);
  const ev = evidenceOf(p.evidence);
  const cc = countryCode(p.region);
  const blur = locked ? " locked" : "";

  return (
    <Link
      href={`/projects/${p.slug}`}
      className="row px-4 py-3.5 sm:px-5"
      aria-label={locked ? (lockedLabel ?? `${p.name} — preview`) : p.name}
      {...(locked ? { "data-track": "lock_click", "data-track-slug": p.slug } : {})}
    >
      {index != null && <span className="sr-only">#{index}</span>}
      <div className="grid gap-x-5 gap-y-2 sm:grid-cols-[2.4rem_7.5rem_1fr_auto] sm:items-center">
        {/* 序号:账本的行号。手机端省略 */}
        <span className="mono hidden text-[0.68rem] text-t4 sm:block">{p.rank}</span>

        {/* 金额 —— 等宽、右对齐,一列下来像账本。手机端与梯队同行 */}
        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <span className={`mono money text-[1.05rem] font-semibold leading-none sm:text-[1.08rem]${blur}`}>{amount ?? "—"}</span>
          <span className="chip mono sm:hidden">{tierShort(p.tier)}</span>
        </div>

        {/* 名称 + 一句话 */}
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className={`truncate text-[0.92rem] font-medium leading-snug text-t1${blur}`}>{p.name}</span>
            {(locked || mark === "locked") && <LockGlyph />}
            {mark === "open" && (
              <span className="shrink-0 rounded-full bg-money-soft px-1.5 py-px text-[0.62rem] font-semibold uppercase tracking-[0.06em] text-money">
                Free
              </span>
            )}
          </div>
          <div className={`mt-0.5 truncate text-[0.78rem] leading-snug text-t3${blur}`}>{p.tagline}</div>
          {note && (
            <div className="mt-1.5 flex gap-1.5 text-[0.76rem] leading-snug text-t2">
              <span aria-hidden className="mt-[0.34rem] h-1 w-1 shrink-0 rounded-full bg-brand" />
              <span className="min-w-0">{note}</span>
            </div>
          )}
        </div>

        {/* 桌面端右侧元数据 */}
        <div className="hidden items-center gap-5 sm:flex">
          <span className="flex w-[9.6rem] items-center gap-2">
            {cc && (
              <span className="mono shrink-0 text-[0.66rem] tracking-[0.04em] text-t4" title={p.region ?? ""}>
                {cc}
              </span>
            )}
            <span className="truncate text-[0.76rem] text-t3">{p.category}</span>
          </span>
          <span className={`ev ${ev.cls}`} title={ev.label} />
          <Bars n={p.difficultyDots} />
          <span className="chip mono w-[2.4rem] justify-center">{tierShort(p.tier)}</span>
        </div>

        {/* 手机端底部元数据 */}
        <div className="flex items-center gap-2.5 text-[0.72rem] text-t3 sm:hidden">
          <span className={`ev ${ev.cls}`} title={ev.label} />
          {cc && <span className="mono shrink-0 text-[0.66rem] text-t4">{cc}</span>}
          <span className="truncate">{p.category}</span>
          <span className="ml-auto">
            <Bars n={p.difficultyDots} />
          </span>
        </div>
      </div>
    </Link>
  );
}
