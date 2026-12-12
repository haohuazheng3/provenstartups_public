import { amountOf, amountSpan } from "@/components/ProjectRow";

/**
 * 金额的口径与采集时间(2026-12-12)。
 *
 * 为什么要有:GPT 回答"谁在赚钱"时会列一张"产品 · 金额 · 时间 · 证据"的表,并引用把这一行现成递给它的页面
 * (实测见 docs/gpt-search-questions-2026-12-12.md)。我们的表只有 "$3,930" 这样的光数字 ——
 * 读者和 AI 都分不清它是月收入还是累计总额,也不知道是什么时候的数。
 *
 * 口径只在原文写得很明白时才标("MRR"、"total"、"/mo"…),判断不了就不标:标错比不标更糟。
 */

/**
 * 收入原文第一段里写明的口径;判断不了返回 null。
 * 只看金额紧挨着的词:后面到第一个分隔符(; , + → "up from" …)为止的一小段,再看前面几个词。
 * 整段里别处出现的 "MRR" 往往说的是另一个数("$28K total revenue last month; $12K MRR")。
 */
export function revenueBasis(revenue: string | null): string | null {
  if (!revenue) return null;
  const head = revenue.split("·")[0].replace(/\([^)]*\)/g, " ").trim();
  const span = amountSpan(head);
  if (!span) return null;
  // 金额本身已带 /mo、/yr 等单位就不再重复
  if (/\/\s*(?:mo|month|yr|year|day|wk|week)$/i.test(span.text.trim())) return null;
  const rest = head.slice(span.end);
  const stop = rest.search(/[;,+→]|\s(?:up|down) from\b|\s(?:and|vs\.?|versus|from|after|before|while|but)\s|\s[-–—]\s/i);
  const after = (stop >= 0 ? rest.slice(0, stop) : rest).slice(0, 60).toLowerCase();
  const before = head.slice(Math.max(0, span.start - 24), span.start).toLowerCase();
  const near = `${before} | ${after}`;
  if (/\b(?:last|one|a single|single|the peak|peak|best|its best) month\b|\bin (?:a|one) month\b/.test(after)) return "in one month";
  if (/\bmrr\b/.test(near)) return "MRR";
  if (/\barr\b|annual recurring/.test(near)) return "ARR";
  if (/run[- ]rate/.test(after)) return "run rate";
  if (/\b(?:lifetime|cumulative|all[- ]time|to date|so far|in total|total)\b|\b(?:in|over) (?:under|almost|nearly|about) a year\b/.test(after)) return "total";
  if (/\b(?:in|over|within) (?:the |its )?(?:first )?(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|eighteen) (?:days?|weeks?|months?|years?)\b/.test(after)) return "total";
  if (/\b(?:monthly|a month|per month|each month|every month)\b/.test(after)) return "/mo";
  if (/\b(?:annual|annually|per year|yearly|a year(?! (?:earlier|ago|before|later))|in (?:one|a) year)\b/.test(after)) return "/yr";
  return null;
}

/** 表格里显示的金额:"$232,237 MRR"、"$3,930 total";没有数字返回 null */
export function amountLabel(revenue: string | null): string | null {
  const amt = amountOf(revenue);
  if (!amt || amt.endsWith("…")) return null;
  // amountOf 找不到金额时会退回原文开头("20 customers"、"7-figure ARR"),那种不加口径
  const basis = /\d/.test(amt) && !/[a-z]{3,}/i.test(amt.replace(/crore|lakh/gi, "")) ? revenueBasis(revenue) : null;
  if (!basis) return amt;
  return basis.startsWith("/") ? `${amt}${basis}` : `${amt} ${basis}`;
}

type SourceLike = { fetched?: string | null } | null | undefined;

/** 最近一次采集来源的日期(YYYY-MM-DD);没有就 null */
export function capturedOf(sources: SourceLike[] | null | undefined): string | null {
  let best: string | null = null;
  for (const s of sources ?? []) {
    const f = s?.fetched ? String(s.fetched).slice(0, 10) : null;
    if (f && /^\d{4}-\d{2}-\d{2}$/.test(f) && (!best || f > best)) best = f;
  }
  return best;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-04" → "Nov 2026" */
export function monthOf(iso: string | null | undefined): string | null {
  if (!iso || !/^\d{4}-\d{2}/.test(iso)) return null;
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

/** "2026-11-04" → "Nov 4, 2026" */
export function dayOf(iso: string | null | undefined): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
}

/** 证据等级的一句话写法,用在描述和正文里 */
export function evidencePhrase(evidence: string): string {
  const s = evidence.trim();
  if (s.startsWith("✅")) return "third-party verified";
  if (s.startsWith("🗣")) return /corroborated/i.test(s) ? "founder-reported, independently corroborated" : "founder-reported";
  if (s.startsWith("📎")) return "relayed by a creator, not the founder";
  return "unverified";
}
