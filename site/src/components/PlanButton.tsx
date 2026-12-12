"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PLANS, planRank, type PlanId } from "@/lib/plans";
import Icon from "./Icon";
import { trackEvent } from "./ClickTracker";

/**
 * 档位按钮(定价页的三张卡、账户页的换档、连接器同意页的升档都用它)。
 * - 不是会员:直接开这一档的 Stripe Checkout(先付款后建号,和 GoProButton 一样)。
 * - 已是会员、点的是别的档:先在按钮下面说清楚钱怎么算,再确认一次,然后调 /api/stripe/change-plan。
 *   升档当场补差价、立刻生效;降档下一期起按低档扣,本期保留现在的额度。
 * - 点的就是自己这一档:只显示"Your plan"。
 *
 * 2026-12-11 站长嫌按钮字多:按钮上只留动作("Get Standard" / "Upgrade" / "Switch"),不再带价格 ——
 * 用到它的三个地方(定价卡、账户页的档位行、连接器同意页)价格都写在按钮旁边。
 */
export default function PlanButton({
  tier,
  current,
  placement,
  primary = false,
  large = false,
  block = false,
  from,
}: {
  tier: PlanId;
  /** 访问者现在的档位;不是会员传 null */
  current: PlanId | null;
  placement: string;
  /** 用主按钮样式(标准档那张卡) */
  primary?: boolean;
  large?: boolean;
  /** 占满一行(定价卡里) */
  block?: boolean;
  /** 付完款回到哪一页(站内相对路径);不传则用地址栏的 ?from= */
  from?: string;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const plan = PLANS[tier];
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<{ text: string; href?: string; tone: "ok" | "err" } | null>(null);
  const cls = `btn ${primary ? "btn-club" : ""} ${large ? "btn-lg" : ""} ${block ? "btn-block" : ""} disabled:opacity-60`;
  const wrap = `flex flex-col gap-2 ${block ? "items-stretch" : "items-start"}`;

  if (current === tier) {
    return (
      <span className={`btn ${large ? "btn-lg" : ""} ${block ? "btn-block" : ""} cursor-default border-brand/40 text-brand`} aria-disabled="true">
        <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.4} />
        Your plan
      </span>
    );
  }

  async function checkout() {
    if (busy) return;
    setNote(null);
    setBusy(true);
    trackEvent("checkout_click", { placement, tier });
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tier, from: from ?? sp.get("from") ?? undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        trackEvent("checkout_start", { placement, tier });
        window.location.href = data.url;
        return;
      }
      if (data.error === "already_member") {
        router.push("/account#plan");
        return;
      }
      setNote({ text: data.error === "plan_unavailable" ? "This plan isn't available right now. Try again shortly." : "Something went wrong. Try again.", tone: "err" });
    } catch {
      setNote({ text: "Network error. Try again.", tone: "err" });
    }
    setBusy(false);
  }

  async function change() {
    if (busy) return;
    setNote(null);
    setBusy(true);
    trackEvent("plan_change_confirm", { placement, from: current, to: tier });
    try {
      const res = await fetch("/api/stripe/change-plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tier }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setConfirming(false);
        setNote(
          data.next
            ? {
                text: `Done. You keep ${PLANS[data.tier as PlanId]?.name ?? "your current plan"} until ${new Date(data.next.from).toLocaleDateString("en-US", { month: "long", day: "numeric" })}, then it's ${data.next.name} at $${plan.priceMonthly}/mo.`,
                tone: "ok",
              }
            : { text: `You're on ${data.name ?? plan.name}. The new limits are live.`, tone: "ok" }
        );
        trackEvent("plan_changed", { placement, from: current, to: tier });
        router.refresh();
      } else if (data.needs_payment) {
        setConfirming(false);
        setNote({
          text: "Your card didn't go through, so nothing changed.",
          href: typeof data.url === "string" ? data.url : undefined,
          tone: "err",
        });
      } else if (res.status === 401) {
        router.push(`/sign-in?redirect_url=${encodeURIComponent("/account#plan")}`);
        return;
      } else if (data.error === "no_subscription") {
        setNote({ text: "We couldn't find an active subscription on this account. Reload the page, or contact us from the footer.", tone: "err" });
      } else {
        setNote({ text: "That didn't go through and nothing was charged. Try again.", tone: "err" });
      }
    } catch {
      setNote({ text: "Network error. Nothing was charged. Try again.", tone: "err" });
    }
    setBusy(false);
  }

  // ── 不是会员:去结账 ──
  if (!current) {
    return (
      <div className={wrap}>
        <button type="button" onClick={checkout} disabled={busy} aria-busy={busy} className={cls}>
          {busy ? (
            "Opening…"
          ) : (
            <>
              Get {plan.name}
              <Icon name="arrow" className="btn-arrow h-3.5 w-3.5" strokeWidth={2.2} />
            </>
          )}
        </button>
        {note && <p className={`text-xs ${note.tone === "err" ? "text-red-600" : "text-t2"}`}>{note.text}</p>}
      </div>
    );
  }

  // ── 会员换档 ──
  const up = planRank(tier) > planRank(current);
  return (
    <div className={wrap}>
      {!confirming ? (
        <button
          type="button"
          className={cls}
          disabled={busy}
          onClick={() => {
            setNote(null);
            setConfirming(true);
            trackEvent("plan_change_click", { placement, from: current, to: tier });
          }}
        >
          {up ? "Upgrade" : "Switch"}
          <Icon name="arrow" className="btn-arrow h-3.5 w-3.5" strokeWidth={2.2} />
        </button>
      ) : (
        <div className="rounded-2xl border border-line bg-sheet-2 p-3.5">
          <p className="max-w-xs text-[0.8rem] leading-relaxed text-t2">
            {up
              ? `${plan.name} starts right away. Today you pay only the difference for the days left in this billing period; after that it's $${plan.priceMonthly}/mo.`
              : `You keep ${PLANS[current].name} until the end of the period you've already paid for. From your next billing date it's ${plan.name} at $${plan.priceMonthly}/mo.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-club btn-sm disabled:opacity-60" disabled={busy} aria-busy={busy} onClick={change}>
              {busy ? "Working…" : "Confirm"}
            </button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setConfirming(false)}>
              Keep {PLANS[current].name}
            </button>
          </div>
        </div>
      )}
      {note && (
        <p className={`max-w-xs text-xs leading-relaxed ${note.tone === "err" ? "text-red-600" : "text-t1"}`} role="status">
          {note.text}{" "}
          {note.href && (
            <a href={note.href} className="link" target="_blank" rel="noopener noreferrer">
              Finish the payment
            </a>
          )}
        </p>
      )}
    </div>
  );
}
