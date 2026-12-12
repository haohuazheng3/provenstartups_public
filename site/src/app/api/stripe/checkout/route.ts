import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db, users } from "@/db";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { stripe, BRAND, CHECKOUT_COOKIE } from "@/lib/stripe";
import { captureError } from "@/lib/errors";
import { SITE } from "@/lib/site";
import { DEFAULT_PLAN, isPlanId, priceIdFor } from "@/lib/plans";

/** 站内相对路径才收(付费后"回到刚才那页"用),防开放跳转 */
function safeReturnPath(v: unknown): string | null {
  if (typeof v !== "string") return null;
  if (!v.startsWith("/") || v.startsWith("//") || v.length > (v.startsWith("/oauth/authorize?") ? 480 : 200)) return null;
  return v;
}

/**
 * 2026-12-09 起先付款、后建号(站长定)。之前是"账号先于支付":定价页点入会 → 先登录收验证码 → 再回来付款,
 * 30 天里定价页 33 人走到登录这一步只剩 8 人。现在:
 * - 已登录:和以前一样,订阅直接挂在这个账号上。
 * - 未登录:直接开 Stripe Checkout(Stripe 收邮箱),订阅先不挂账号;回跳成功页后用付款邮箱收码登录,
 *   当场认领(lib/membership.ts 的 claimSubscription)。没当场登录的,之后用同一邮箱登录时自动认领(getViewer)。
 */
export async function POST(req: NextRequest) {
  try {
    // 只收本站页面发起的请求(浏览器的 fetch 一定带 Origin)
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) {
      return NextResponse.json({ error: "bad_origin" }, { status: 403 });
    }

    let body: { from?: unknown; tier?: unknown } = {};
    try {
      body = await req.json();
    } catch {
      // 老按钮不带 body
    }
    const returnTo = safeReturnPath(body.from);
    // 档位(light / standard / pro)。不带或不认识的一律按标准档;价格 ID 由后端按档位取,前端传不进价格
    const tier = isPlanId(body.tier) ? body.tier : DEFAULT_PLAN;
    const price = priceIdFor(tier);
    if (!price) {
      await captureError(new Error(`no Stripe price configured for plan "${tier}"`), { route: "/api/stripe/checkout:price", side: "server" });
      return NextResponse.json({ error: "plan_unavailable" }, { status: 503 });
    }

    const base = req.nextUrl.origin;
    const common = {
      mode: "subscription" as const,
      line_items: [{ price, quantity: 1 }],
      allow_promotion_codes: true,
      // 收款方品牌一致(防"这是谁在扣我钱"):Checkout 顶部显示品牌名,
      // 账单描述符后缀也用品牌名。品牌由后端白名单硬编码,前端无法传入。
      branding_settings: { display_name: BRAND.displayName },
      success_url: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/pricing?canceled=1`,
    };

    const { userId } = await auth();

    // ── 游客:先付款 ──
    if (!userId) {
      const metadata = {
        site: SITE.domain,
        tier,
        guest_checkout: "true",
        ...(returnTo ? { return_to: returnTo } : {}),
      };
      const session = await stripe().checkout.sessions.create({
        ...common,
        subscription_data: { metadata: { site: SITE.domain, tier, guest_checkout: "true" } },
        metadata,
      } as Stripe.Checkout.SessionCreateParams);
      const res = NextResponse.json({ url: session.url });
      res.cookies.set(CHECKOUT_COOKIE, session.id, {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      return res;
    }

    // ── 已登录:订阅直接挂在账号上 ──
    const rows = await db.select().from(users).where(eq(users.clerkUserId, userId)).limit(1);
    const user = rows[0];
    if (!user) return NextResponse.json({ error: "user_not_found" }, { status: 400 });

    if (user.plan === "member" && (!user.memberUntil || user.memberUntil > new Date())) {
      return NextResponse.json({ error: "already_member" }, { status: 400 });
    }

    // The fixed QA identity is used by e2e/member.spec.ts in production.
    // Keep any Checkout sessions it creates visibly excluded just like the
    // admin's marked runs; ordinary customers cannot opt themselves out.
    const email = user.email.toLowerCase();
    const testRun = email === SITE.adminEmail || email === "qa-club@provenstartups.com";
    const metadata = {
      clerkUserId: userId,
      site: SITE.domain,
      tier,
      ...(testRun ? { test_run: "true", exclude_from_conversion: "true" } : {}),
    };
    const session = await stripe().checkout.sessions.create({
      ...common,
      customer: user.stripeCustomerId || undefined,
      customer_email: user.stripeCustomerId ? undefined : user.email,
      client_reference_id: userId,
      subscription_data: { metadata },
      metadata: { ...metadata, ...(returnTo ? { return_to: returnTo } : {}) },
    } as Stripe.Checkout.SessionCreateParams);

    return NextResponse.json({ url: session.url });
  } catch (e) {
    await captureError(e, { route: "/api/stripe/checkout", side: "server" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
