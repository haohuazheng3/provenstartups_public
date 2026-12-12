import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { stripe } from "@/lib/stripe";
import { captureError } from "@/lib/errors";
import { applySubscription, billedTierOf, findOurSubscription, tierOf } from "@/lib/membership";
import { PLANS, isPlanId, planRank, priceIdFor } from "@/lib/plans";

/**
 * 会员换档(2026-12-11)。只改订阅上的价格,不新开订阅。
 *
 * 升档:立刻生效,当场按剩余天数补差价(proration always_invoice);扣款不成功时订阅不变
 *   (payment_behavior pending_if_incomplete),返回账单链接让会员自己去付,付完由 webhook 生效。
 * 降档:价格立刻换成低档(下一期起按低档扣),本期已经按高档付过,所以高档权益保留到本期结束
 *   —— 记在订阅 metadata 的 keep_tier / keep_until 里,由 lib/membership.ts 的 tierOf 读。
 */
export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "bad_origin" }, { status: 403 });
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ error: "auth_required" }, { status: 401 });

    const body = (await req.json().catch(() => null)) as { tier?: unknown } | null;
    if (!isPlanId(body?.tier)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const target = body.tier;
    const price = priceIdFor(target);
    if (!price) return NextResponse.json({ error: "plan_unavailable" }, { status: 503 });

    const [user] = await db.select().from(users).where(eq(users.clerkUserId, userId)).limit(1);
    if (!user?.stripeCustomerId) return NextResponse.json({ error: "no_subscription" }, { status: 400 });

    const sub = await findOurSubscription(userId, user.stripeCustomerId);
    if (!sub) return NextResponse.json({ error: "no_subscription" }, { status: 400 });
    const item = sub.items.data[0];
    if (!item) return NextResponse.json({ error: "no_subscription" }, { status: 400 });

    const billed = billedTierOf(sub); // 现在按哪一档扣款
    if (billed === target) {
      return NextResponse.json({ ok: true, unchanged: true, tier: tierOf(sub) });
    }

    if (planRank(target) > planRank(billed)) {
      // ── 升档 ── pending_if_incomplete 只允许带"待定更新"支持的参数,所以 metadata 另起一次调用改
      const updated = await stripe().subscriptions.update(sub.id, {
        items: [{ id: item.id, price }],
        proration_behavior: "always_invoice",
        payment_behavior: "pending_if_incomplete",
        expand: ["latest_invoice"],
      });
      if (updated.pending_update) {
        const inv = updated.latest_invoice;
        const url = inv && typeof inv !== "string" ? inv.hosted_invoice_url : null;
        return NextResponse.json({ ok: false, needs_payment: true, url: url ?? null });
      }
      const keep = updated.metadata?.keep_tier;
      const meta = { ...updated.metadata, tier: target, clerkUserId: userId } as Record<string, string>;
      // 之前降过档、保留着的高档如果不比新档高,就没必要留了
      if (isPlanId(keep) && planRank(keep) <= planRank(target)) {
        meta.keep_tier = "";
        meta.keep_until = "";
      }
      const final = await stripe().subscriptions.update(sub.id, { metadata: meta });
      await applySubscription(userId, final, user.stripeCustomerId);
      return NextResponse.json({ ok: true, tier: tierOf(final), name: PLANS[tierOf(final)].name });
    }

    // ── 降档 ──
    const current = tierOf(sub);
    const periodEnd = item.current_period_end;
    const final = await stripe().subscriptions.update(sub.id, {
      items: [{ id: item.id, price }],
      proration_behavior: "none",
      metadata: {
        ...sub.metadata,
        tier: target,
        clerkUserId: userId,
        keep_tier: planRank(current) > planRank(target) ? current : "",
        keep_until: planRank(current) > planRank(target) ? String(periodEnd) : "",
      },
    });
    await applySubscription(userId, final, user.stripeCustomerId);
    return NextResponse.json({
      ok: true,
      tier: tierOf(final),
      name: PLANS[tierOf(final)].name,
      next: { tier: target, name: PLANS[target].name, from: new Date(periodEnd * 1000).toISOString() },
    });
  } catch (e) {
    await captureError(e, { route: "/api/stripe/change-plan", side: "server" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
