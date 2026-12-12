/**
 * 站内 AI 的配额与记账。问库按天、Scout Solar / Galaxy 按周,数字在 lib/plans.ts。
 *
 * 占位再结算:先插一行 pending(并发请求各占各的位,不会超发),模型跑完改 done 并记 token 与花费;
 * 失败改 failed,不计次。pending 超过 10 分钟的视为崩掉的请求,不再占名额。
 * 另有一道全站月度花费上限(AI_MONTHLY_BUDGET_USD,默认 $50):配额算错、被人刷、模型涨价,最多亏到这个数。
 */
import crypto from "crypto";
import { and, eq, sql } from "drizzle-orm";
import { aiUsage, db } from "@/db";
import { type Plan } from "@/lib/plans";

export type AiKind = "ask" | "solar" | "galaxy";

export type QuotaLine = { used: number; limit: number; remaining: number; resetsAt: string; window: "day" | "week" };
export type QuotaSnapshot = Record<AiKind, QuotaLine>;

const PENDING_GRACE = sql`now() - interval '10 minutes'`;

/** UTC 今天 0 点 */
export function dayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** UTC 本周一 0 点 */
export function weekStart(now = new Date()): Date {
  const d = dayStart(now);
  const dow = (d.getUTCDay() + 6) % 7; // 周一 = 0
  return new Date(d.getTime() - dow * 86_400_000);
}

function windowOf(kind: AiKind, now = new Date()) {
  if (kind === "ask") {
    const start = dayStart(now);
    return { start, end: new Date(start.getTime() + 86_400_000), window: "day" as const };
  }
  const start = weekStart(now);
  return { start, end: new Date(start.getTime() + 7 * 86_400_000), window: "week" as const };
}

export function limitFor(plan: Plan, kind: AiKind): number {
  return kind === "ask" ? plan.askPerDay : kind === "solar" ? plan.solarPerWeek : plan.galaxyPerWeek;
}

/** 算数的行:已完成的,加上还在跑的(10 分钟内的 pending) */
const counted = sql`(${aiUsage.status} = 'done' or (${aiUsage.status} = 'pending' and ${aiUsage.createdAt} > ${PENDING_GRACE}))`;

export async function quotaSnapshot(clerkUserId: string, plan: Plan): Promise<QuotaSnapshot> {
  const now = new Date();
  const day = dayStart(now);
  const week = weekStart(now);
  const [row] = await db
    .select({
      ask: sql<number>`count(*) filter (where ${aiUsage.kind} = 'ask' and ${aiUsage.createdAt} >= ${day.toISOString()}::timestamp)::int`,
      solar: sql<number>`count(*) filter (where ${aiUsage.kind} = 'solar')::int`,
      galaxy: sql<number>`count(*) filter (where ${aiUsage.kind} = 'galaxy')::int`,
    })
    .from(aiUsage)
    .where(and(eq(aiUsage.clerkUserId, clerkUserId), sql`${aiUsage.createdAt} >= ${week.toISOString()}::timestamp`, counted));
  const line = (kind: AiKind, used: number): QuotaLine => {
    const w = windowOf(kind, now);
    const limit = limitFor(plan, kind);
    return { used, limit, remaining: Math.max(0, limit - used), resetsAt: w.end.toISOString(), window: w.window };
  };
  return { ask: line("ask", row?.ask ?? 0), solar: line("solar", row?.solar ?? 0), galaxy: line("galaxy", row?.galaxy ?? 0) };
}

function monthlyBudgetMicros(): number {
  const usd = Number(process.env.AI_MONTHLY_BUDGET_USD);
  return Math.round((Number.isFinite(usd) && usd > 0 ? usd : 50) * 1_000_000);
}

/** 本月(UTC)全站 AI 已花多少(百万分之一美元) */
export async function monthSpendMicros(): Promise<number> {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)::bigint` })
    .from(aiUsage)
    .where(sql`${aiUsage.createdAt} >= ${start.toISOString()}::timestamp`);
  return Number(row?.n ?? 0);
}

export type Reservation =
  | { ok: true; id: number; publicId: string }
  | { ok: false; reason: "quota"; quota: QuotaLine }
  | { ok: false; reason: "budget" };

/** 占一个名额。超出配额或全站月度上限时不占,返回原因。 */
export async function reserve(clerkUserId: string, plan: Plan, kind: AiKind, model: string, meta?: Record<string, unknown>): Promise<Reservation> {
  const limit = limitFor(plan, kind);
  const w = windowOf(kind);
  const quotaLine = (used: number): QuotaLine => ({ used, limit, remaining: Math.max(0, limit - used), resetsAt: w.end.toISOString(), window: w.window });
  if (limit <= 0) return { ok: false, reason: "quota", quota: quotaLine(0) };
  if ((await monthSpendMicros()) >= monthlyBudgetMicros()) return { ok: false, reason: "budget" };

  const publicId = crypto.randomBytes(9).toString("base64url");
  const [row] = await db
    .insert(aiUsage)
    .values({ publicId, clerkUserId, kind, model, status: "pending", meta: meta ?? null })
    .returning({ id: aiUsage.id });
  // 插入之后再数"排在我前面(含我)的有几行":并发两条请求里只有先插入的那条过线
  const [c] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.clerkUserId, clerkUserId),
        eq(aiUsage.kind, kind),
        sql`${aiUsage.createdAt} >= ${w.start.toISOString()}::timestamp`,
        sql`${aiUsage.id} <= ${row.id}`,
        counted
      )
    );
  const used = c?.n ?? 1;
  if (used > limit) {
    await db.update(aiUsage).set({ status: "failed", meta: { ...(meta ?? {}), reason: "quota" } }).where(eq(aiUsage.id, row.id));
    return { ok: false, reason: "quota", quota: quotaLine(limit) };
  }
  return { ok: true, id: row.id, publicId };
}

export type Settlement = {
  status: "done" | "failed";
  tokensIn?: number;
  tokensCached?: number;
  tokensOut?: number;
  costMicros?: number;
  ms?: number;
  meta?: Record<string, unknown>;
};

export async function settle(id: number, s: Settlement): Promise<void> {
  await db
    .update(aiUsage)
    .set({
      status: s.status,
      tokensIn: s.tokensIn ?? null,
      tokensCached: s.tokensCached ?? null,
      tokensOut: s.tokensOut ?? null,
      costMicros: s.costMicros ?? null,
      ms: s.ms ?? null,
      ...(s.meta ? { meta: s.meta } : {}),
    })
    .where(eq(aiUsage.id, id));
}
