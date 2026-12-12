/**
 * 连接器的权限与每日用量。
 * 令牌只说明"是哪个账号";能不能查库、一天能查多少,每次调用现查会员档位(lib/plans.ts)。
 */
import { eq, sql } from "drizzle-orm";
import { db, users } from "@/db";
import { PLANS, isPlanId, type Plan } from "@/lib/plans";

/** 这个账号现在的会员档位;不是有效会员返回 null(站长没订阅时按 Pro,和 getViewer 一致) */
export async function planForUser(clerkUserId: string): Promise<Plan | null> {
  const [row] = await db
    .select({ plan: users.plan, memberUntil: users.memberUntil, tier: users.tier, isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.clerkUserId, clerkUserId))
    .limit(1);
  if (!row) return null;
  const active = row.plan === "member" && (!row.memberUntil || row.memberUntil > new Date());
  if (active) return PLANS[isPlanId(row.tier) ? row.tier : "light"];
  return row.isAdmin ? PLANS.pro : null;
}

export type ConnectorKind = "search" | "read";
export type ConnectorUsage = { searches: number; reads: number; searchLimit: number; readLimit: number };

const today = () => new Date().toISOString().slice(0, 10);

export async function usageToday(clerkUserId: string, plan: Plan): Promise<ConnectorUsage> {
  const res = await db.execute(sql`select searches, reads from connector_usage where clerk_user_id = ${clerkUserId} and day = ${today()}::date`);
  const row = res.rows[0] as { searches: number; reads: number } | undefined;
  return {
    searches: Number(row?.searches ?? 0),
    reads: Number(row?.reads ?? 0),
    searchLimit: plan.connectorSearchPerDay,
    readLimit: plan.connectorReadsPerDay,
  };
}

/**
 * 记一次用量并判断是否超限(UTC 自然日)。先加后比:并发时不会两个请求都看到"还剩一次"。
 * 超限的那次也记了数,不影响结果(本来就不放行)。
 */
export async function spend(clerkUserId: string, plan: Plan, kind: ConnectorKind): Promise<{ ok: boolean; used: number; limit: number }> {
  const limit = kind === "search" ? plan.connectorSearchPerDay : plan.connectorReadsPerDay;
  const col = kind === "search" ? sql`searches` : sql`reads`;
  const res = await db.execute(sql`
    insert into connector_usage (clerk_user_id, day, searches, reads)
    values (${clerkUserId}, ${today()}::date, ${kind === "search" ? 1 : 0}, ${kind === "read" ? 1 : 0})
    on conflict (clerk_user_id, day) do update set ${col} = connector_usage.${col} + 1
    returning ${col} as n
  `);
  const used = Number((res.rows[0] as { n: number } | undefined)?.n ?? 1);
  return { ok: used <= limit, used, limit };
}

