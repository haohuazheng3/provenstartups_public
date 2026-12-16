/**
 * 一小套线性图标(2026-12-11:站长嫌定价页、按钮"全是字",用图形代替一部分说明文字)。
 * 统一 24 格、1.7 描边、圆头,颜色跟随 currentColor。只放站上真用到的,不引图标库。
 */
const PATHS = {
  library: "M5 4.5h4.5v15H5zM9.5 4.5H14v15H9.5zM14.6 6.2l4-1.1 3.6 13.4-4 1.1z",
  playbook: "M6 21V4m0 1.2c2.6-1.6 5 .9 7.5-.2 1.5-.6 2.9-.9 4.5-.4v8.3c-1.6-.5-3-.2-4.5.4-2.5 1.1-4.9-1.4-7.5.2",
  card: "M3.5 6.5h17v11h-17zM7 10.5h5M7 13.5h8",
  filter: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4.8v4.4M6 14.8v4.4",
  build: "M4 6.5h16v11H4zM7.5 10l2.5 2-2.5 2M12.5 14h3.5",
  mail: "M3.5 6.5h17v11h-17zM4 7l8 6.2L20 7",
  ask: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.3 15.3 20 20M18.5 2.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z",
  plug: "M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4",
  lock: "M6.5 11h11v9h-11zM8.8 11V8a3.2 3.2 0 0 1 6.4 0v3",
  check: "M5 12.5l4.5 4.5L19 7.5",
  arrow: "M5 12h14M13 6l6 6-6 6",
  spark: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z",
  chat: "M4 5.5h16v10.5H10l-4.5 3.5v-3.5H4z",
  bolt: "M13 2.5 5 13.5h5.5L9.5 21.5 18 10.5h-5.5z",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.3 15.3 20 20",
  read: "M4 5.5c2.8-1 5.4-.7 8 1 2.6-1.7 5.2-2 8-1V18c-2.8-1-5.4-.7-8 1-2.6-1.7-5.2-2-8-1zM12 6.5V19",
  map: "M3.5 6.5 9 4.5l6 2 5.5-2v13L15 19.5l-6-2-5.5 2zM9 4.5v13M15 6.5v13",
  // 2026-12-12 来源与赋能:话筒(播客)、播放(访谈视频)、拆解(创作者讲解)、网页(AI 搜索读的东西)、
  // 钟(时间点)、叠层(更多材料)、合流(组合)、盾(经得起推敲)
  mic: "M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM6 11.5a6 6 0 0 0 12 0M12 17.5V21M9 21h6",
  play: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM10.2 8.6v6.8l5.6-3.4z",
  teardown: "M4 5.5h16v10.5H4zM9 20h6M12 16v4M7.5 12.5l2.6-2.6 2.2 1.8 4.2-3.9",
  page: "M7 3.5h7l4 4v13H7zM14 3.5v4h4M9.8 12h4.4M9.8 15.5h4.4",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2",
  layers: "M12 4l8.5 4.5L12 13 3.5 8.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5",
  merge: "M5 4.5c0 5.5 7 4.5 7 10v5.5M19 4.5c0 5.5-7 4.5-7 10M9 17.2l3 3 3-3",
  shield: "M12 3.5l7 2.5v5.5c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6zM9 12l2.2 2.2L15.2 10",
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({ name, className = "h-4 w-4", strokeWidth = 1.7 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
