"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@clerk/nextjs";
import { useRouter, useSearchParams } from "next/navigation";
import JoinLabel from "./JoinLabel";
import { trackEvent } from "./ClickTracker";

export default function GoProButton({
  autostart,
  onInk = false,
  placement = "pricing",
}: {
  autostart?: boolean;
  /** 放在墨色模块上时换成半透明玻璃样式 */
  onInk?: boolean;
  /** 埋点位置名 */
  placement?: string;
}) {
  // 2026-12-09 起先付款、后建号:点按钮直接开 Stripe Checkout,登录与否由服务端按 cookie 判断。
  // 所以按钮不再等 Clerk 加载完才能点(之前未就绪时显示 "Loading…",首屏点了没反应)。
  // isLoaded/isSignedIn 只用于旧链接 /pricing?checkout=1 的自动拉起(登录回跳后直接去付款)。
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const start = useCallback(async (auto = false) => {
    if (loading) return; // 防连点双开
    setErr(null);
    if (!auto) trackEvent("checkout_click", { placement, signed_in: isLoaded ? !!isSignedIn : "unknown" });
    setLoading(true);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // 从哪一页来的(JoinCta 带 ?from=),付完款成功页给一个"回到刚才那页"
        body: JSON.stringify({ from: sp.get("from") ?? undefined }),
      });
      const data = await res.json();
      if (res.ok && data.url) {
        trackEvent("checkout_start", { placement, auto });
        window.location.href = data.url;
        return;
      }
      if (data.error === "already_member") {
        router.push("/account");
        return;
      }
      setErr("Something went wrong — please try again.");
    } catch {
      setErr("Network error — please try again.");
    } finally {
      setLoading(false);
    }
  }, [isLoaded, isSignedIn, loading, router, placement, sp]);

  useEffect(() => {
    if (!(autostart && sp.get("checkout") === "1" && isLoaded && isSignedIn)) return;
    // 推迟一拍再触发:start() 里同步 setState,直接在 effect 体内调用会被
    // react-hooks/set-state-in-effect 判 error(CI 的 lint 关卡因此一直红着)
    const t = setTimeout(() => start(true), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autostart, isLoaded, isSignedIn]);

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        onClick={() => start()}
        disabled={loading}
        aria-busy={loading}
        className={`btn btn-club ${onInk ? "btn-lg" : ""} disabled:opacity-60`}
      >
        {loading ? "Opening…" : <JoinLabel />}
      </button>
      {err && (
        <p className="text-xs text-red-600">{err}</p>
      )}
    </div>
  );
}
