import { SITE } from "@/lib/site";

/**
 * 入会按钮里的字(2026-12-11 站长:按钮"文字太多")。以前是一整句 "Become a member — $10/mo",
 * 现在是一个词加一枚价格小标。全站的入会按钮都用这个,不手写价格。
 */
export default function JoinLabel({ price = true }: { price?: boolean }) {
  return (
    <>
      {SITE.membership.cta}
      {price && (
        <span className="btn-price">
          ${SITE.priceMonthly}
          <small>/mo</small>
        </span>
      )}
    </>
  );
}
