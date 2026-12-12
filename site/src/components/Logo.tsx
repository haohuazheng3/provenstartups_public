import { useId } from "react";

/**
 * 品牌标(2026-12-11 重画,站长要更有设计感):蓝色渐变的圆角方块里三根上升的白柱,最高一根顶上一颗薄荷绿的星芒。
 * 柱 = 已验证的增长(沿用上线以来的三根柱),星芒 = 点子 / AI。绿色仍然只代表"钱"。
 * 形状的唯一事实源是 app/icon.svg(favicon、社交头像、public/brand 的 PNG 都从它出),改这里要同步改那里。
 * 方块自带底色,深色页脚上不需要反色版(onInk 保留只为不改调用处)。
 */
export default function Logo({ size = 20 }: { size?: number; onInk?: boolean }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="6" y1="2" x2="58" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5a96ff" />
          <stop offset="0.5" stopColor="#1f5eff" />
          <stop offset="1" stopColor="#1238c4" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="17" fill={`url(#${id})`} />
      <rect x="12.5" y="39" width="9.5" height="13" rx="3.4" fill="#fff" opacity="0.5" />
      <rect x="27.25" y="31" width="9.5" height="21" rx="3.4" fill="#fff" opacity="0.78" />
      <rect x="42" y="24" width="9.5" height="28" rx="3.4" fill="#fff" />
      <path d="M46.75 5.2l1.9 5.3 5.3 1.9-5.3 1.9-1.9 5.3-1.9-5.3-5.3-1.9 5.3-1.9z" fill="#7dffc8" />
    </svg>
  );
}
