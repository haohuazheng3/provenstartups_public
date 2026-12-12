"use client";

import type { ReactNode } from "react";
import { trackEvent } from "@/components/ClickTracker";
import { openScout } from "./starters";

/** 页面里的"问 Scout"入口:点了就把底部的悬浮条展开,可以带一句预填的问题(用户看过、改过再发)。 */
export default function ScoutLauncher({
  text,
  placement,
  className = "btn",
  children,
}: {
  text?: string;
  placement: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        trackEvent("scout_launch", { placement, prefilled: !!text });
        openScout(text);
      }}
    >
      {children}
    </button>
  );
}
