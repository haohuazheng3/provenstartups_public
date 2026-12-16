import Stripe from "stripe";

let _stripe: Stripe | null = null;

export function stripe(): Stripe {
  if (!_stripe) {
    _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
      typescript: true,
    });
  }
  return _stripe;
}

/** 站点→品牌 映射由后端白名单控制,严禁前端传入品牌名 */
export const BRAND = {
  displayName: "ProvenStartups",
  statementSuffix: "PROVENSTARTUP", // 与账户前缀拼接后需 ≤22 拉丁字符
} as const;

/** 游客结账时种在浏览器上的 Checkout Session ID:回到成功页登录后,凭它认领这笔订阅(登录用的邮箱和付款邮箱不同也认) */
export const CHECKOUT_COOKIE = "ps_checkout";
