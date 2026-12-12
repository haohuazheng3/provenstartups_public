import { useId } from "react";
import { SCOUT_MODELS, type ScoutModelId } from "@/lib/plans";

/**
 * Scout 两个模型档的字标:Solar / Galaxy。
 * 2026-12-11 站长定:这两个词要用花一点的粗体加渐变色,让人在定价页一眼看出"哪一档能用哪个模型" ——
 * 所以全站凡是出现这两个名字的地方(定价卡、对比表、悬浮条的切换、账户页的用量)都用这个组件,不手写文字。
 * Solar 是青→蓝(亮、快),Galaxy 是靛→紫→洋红(深、贵)。都在冷色里:站长不要暖色。
 * 样式在 globals.css 的 .mm。
 */
const STOPS: Record<ScoutModelId, [string, string, string]> = {
  solar: ["#13c8bd", "#1fa8ff", "#2f6bff"],
  galaxy: ["#4338ca", "#7c3aed", "#e24bd8"],
};

/** 只要图标(小太阳 / 带环的行星) */
export function ModelGlyph({ model, className, tone }: { model: ScoutModelId; className?: string; tone?: "on" | "off" }) {
  const id = useId();
  const paint = tone === "on" ? "#fff" : tone === "off" ? "currentColor" : `url(#${id})`;
  const [a, b, c] = STOPS[model];
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      {!tone && (
        <defs>
          <linearGradient id={id} x1="2" y1="4" x2="22" y2="20" gradientUnits="userSpaceOnUse">
            <stop stopColor={a} />
            <stop offset="0.5" stopColor={b} />
            <stop offset="1" stopColor={c} />
          </linearGradient>
        </defs>
      )}
      {model === "solar" ? (
        <>
          <circle cx="12" cy="12" r="4.5" fill={paint} />
          <path
            d="M12 1.8v3.1M12 19.1v3.1M1.8 12h3.1M19.1 12h3.1M4.8 4.8l2.2 2.2M17 17l2.2 2.2M4.8 19.2 7 17M17 7l2.2-2.2"
            stroke={paint}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <circle cx="11.5" cy="12.6" r="5.1" fill={paint} />
          <ellipse cx="11.5" cy="12.6" rx="10.2" ry="3.3" transform="rotate(-22 11.5 12.6)" stroke={paint} strokeWidth="1.7" />
          <path d="M19.6 1.6l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill={paint} />
        </>
      )}
    </svg>
  );
}

export default function ModelMark({
  model,
  glyph = true,
  tone,
  className = "",
}: {
  model: ScoutModelId;
  /** 前面带不带图标 */
  glyph?: boolean;
  /** on = 铺在有色底上(白字);off = 没有这一项(灰字);不传 = 渐变字 */
  tone?: "on" | "off";
  className?: string;
}) {
  return (
    <span className={`mm ${className}`} data-model={model} data-tone={tone}>
      {glyph && <ModelGlyph model={model} tone={tone} className="mm-glyph" />}
      <span className="mm-word">{SCOUT_MODELS[model].name}</span>
    </span>
  );
}
