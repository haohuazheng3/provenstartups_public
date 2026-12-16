import { db, users, subscriptions } from "@/db";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { stripe } from "./stripe";
import { SITE } from "./site";
import { isPlanId, ourPriceIds, planForPriceId, planRank, type PlanId } from "./plans";

/**
 * 这条订阅现在给哪一档权益。档位以订阅上的**价格 ID** 为准(lib/plans.ts 的 priceIdFor);
 * 认不出价格时回退 metadata.tier,再认不出按 Light(三档上线前的老订阅都是 $5)。
 *
 * 降档的处理:降档时价格立刻换成低档(下期按低档扣),但本期的钱已经按高档付了,
 * 所以在 metadata 里记 keep_tier / keep_until(= 降档时那一期的周期末)。周期没翻篇之前仍给高档。
 */
export function tierOf(sub: Stripe.Subscription): PlanId {
  const item = sub.items?.data?.[0];
  const byPrice = planForPriceId(item?.price?.id);
  const base: PlanId = byPrice ?? (isPlanId(sub.metadata?.tier) ? sub.metadata.tier : "light");
  const keep = sub.metadata?.keep_tier;
  const keepUntil = Number(sub.metadata?.keep_until);
  if (isPlanId(keep) && planRank(keep) > planRank(base) && Number.isFinite(keepUntil)) {
    const periodEnd = item?.current_period_end ?? 0;
    // 续费后 current_period_end 会跳到下一期,比 keep_until 大 —— 这时保留期结束
    if (periodEnd <= keepUntil && keepUntil * 1000 > Date.now()) return keep;
  }
  return base;
}

/** 依据 Stripe 订阅状态写权益(webhook 与 success 主动核验共用;实时读写不缓存) */
export async function applySubscription(
  clerkUserId: string,
  sub: Stripe.Subscription,
  stripeCustomerId?: string | null
) {
  const active = sub.status === "active" || sub.status === "trialing";
  const item = sub.items?.data?.[0];
  const periodEnd = item?.current_period_end
    ? new Date(item.current_period_end * 1000)
    : null;

  await db
    .insert(subscriptions)
    .values({
      clerkUserId,
      stripeSubscriptionId: sub.id,
      status: sub.status,
      currentPeriodEnd: periodEnd,
    })
    .onConflictDoUpdate({
      target: subscriptions.stripeSubscriptionId,
      set: { status: sub.status, currentPeriodEnd: periodEnd, updatedAt: new Date() },
    });

  // 站长账号的档位由库里说了算(2026-12-11 站长要求把自己的账号定为 Pro,而他名下的订阅是 Light):
  // 同步订阅时不改写管理员的 tier,否则下次续费会被订阅上的价格改回去。其余字段照常同步。
  const [who] = await db.select({ isAdmin: users.isAdmin }).from(users).where(eq(users.clerkUserId, clerkUserId)).limit(1);

  await db
    .update(users)
    .set({
      plan: active ? "member" : "free",
      // 档位只在订阅有效时改写;失效后留着旧值无害(plan 已经是 free),重新入会时会被新订阅覆盖
      ...(active && !who?.isAdmin ? { tier: tierOf(sub) } : {}),
      // 取消/过期后权益保留到周期末
      memberUntil: active ? periodEnd : periodEnd && periodEnd > new Date() ? periodEnd : null,
      ...(stripeCustomerId ? { stripeCustomerId } : {}),
    })
    .where(eq(users.clerkUserId, clerkUserId));
}

/**
 * 这条订阅是不是本站的。Stripe 账号是十几个站共用的(坑 22),按邮箱翻客户时会翻到别站的订阅。
 * 优先认 metadata.site,回退认本站价格 ID(和 webhook 的 ownsEvent 同一套规则)。
 */
export function isOurSubscription(sub: Stripe.Subscription): boolean {
  const site = sub.metadata?.site;
  if (site) return site === SITE.domain;
  const ours = ourPriceIds();
  return (sub.items?.data ?? []).some((i) => !!i.price?.id && ours.includes(i.price.id));
}

/** 这位会员名下本站的有效订阅(换档、账户页用)。没有返回 null。 */
export async function findOurSubscription(clerkUserId: string, stripeCustomerId: string | null | undefined): Promise<Stripe.Subscription | null> {
  if (!stripeCustomerId) return null;
  const subs = await stripe().subscriptions.list({ customer: stripeCustomerId, status: "all", limit: 20 });
  return (
    subs.data.find(
      (s) => (s.status === "active" || s.status === "trialing") && isOurSubscription(s) && (!s.metadata?.clerkUserId || s.metadata.clerkUserId === clerkUserId)
    ) ?? null
  );
}

/** 现在按哪一档扣款(不看降档保留期;认不出价格的老订阅按 metadata,再不行按 Light) */
export function billedTierOf(sub: Stripe.Subscription): PlanId {
  return planForPriceId(sub.items?.data?.[0]?.price?.id) ?? (isPlanId(sub.metadata?.tier) ? sub.metadata.tier : "light");
}

export type SubscriptionSummary = {
  /** 现在享受的档位(降档保留期内仍是原来的高档) */
  effective: PlanId;
  /** 下一期起按哪一档扣款 */
  billed: PlanId;
  periodEnd: Date | null;
  /** 已取消、到期不续 */
  ending: boolean;
};

/** 账户页:订阅现状。查 Stripe 一次;查不到或出错返回 null(页面退回只显示库里的档位)。 */
export async function subscriptionSummary(clerkUserId: string, stripeCustomerId: string | null | undefined): Promise<SubscriptionSummary | null> {
  const sub = await findOurSubscription(clerkUserId, stripeCustomerId);
  if (!sub) return null;
  const end = sub.items?.data?.[0]?.current_period_end;
  return {
    effective: tierOf(sub),
    billed: billedTierOf(sub),
    periodEnd: end ? new Date(end * 1000) : null,
    ending: !!sub.cancel_at_period_end || !!sub.cancel_at,
  };
}

/**
 * 先付款、后建号(2026-12-09):游客结账时订阅上还没有 clerkUserId。等这个人登录后,把订阅认领到他的账号 ——
 * 写本地权益,并把 clerkUserId 写回 Stripe 订阅的 metadata(之后的续费 / 取消 webhook 靠它找人)。
 * 已经属于别的账号的订阅一律不动,返回 false。
 *
 * 写 metadata 会触发一条 customer.subscription.updated,webhook 再按 clerkUserId 写一遍权益,结果相同,无害。
 */
export async function claimSubscription(
  clerkUserId: string,
  sub: Stripe.Subscription,
  stripeCustomerId: string | null
): Promise<boolean> {
  if (!isOurSubscription(sub)) return false;
  const owner = sub.metadata?.clerkUserId;
  if (owner && owner !== clerkUserId) return false;
  const claimed = owner
    ? sub
    : await stripe().subscriptions.update(sub.id, { metadata: { ...sub.metadata, clerkUserId } });
  await applySubscription(clerkUserId, claimed, stripeCustomerId);
  return true;
}

/**
 * 按邮箱认领:游客付完款没当场登录就走了,之后用付款邮箱登录时在这里补上。
 * 只认本站的、还没归属任何账号、仍然有效的订阅。调用点:新账号第一次出现(getViewer)、免费账号打开 /account。
 * Stripe 的 customers.list 按邮箱是**区分大小写**的,所以原样和小写各查一次。
 */
export async function claimByEmail(clerkUserId: string, email: string): Promise<number> {
  const raw = email.trim();
  if (!raw) return 0;
  const variants = [...new Set([raw, raw.toLowerCase()])];
  let claimed = 0;
  const seen = new Set<string>();
  for (const v of variants) {
    const customers = await stripe().customers.list({ email: v, limit: 10 });
    for (const c of customers.data) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      const subs = await stripe().subscriptions.list({ customer: c.id, status: "all", limit: 10 });
      for (const sub of subs.data) {
        if (sub.status !== "active" && sub.status !== "trialing") continue;
        if (sub.metadata?.clerkUserId || !isOurSubscription(sub)) continue;
        if (await claimSubscription(clerkUserId, sub, c.id)) claimed += 1;
      }
    }
  }
  return claimed;
}
