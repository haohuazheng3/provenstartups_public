/**
 * AEO 切片调研脚本(2026-12 底座 v3):用与页面完全相同的 segments-core 口径,对一份项目导出算每个切片的统计。
 * 用法(在 site/ 下):npx tsx scripts/aeo-stats.ts <rows.json> [segmentId ...]
 * rows.json = 已发布项目导出(slug,name,tagline,revenue,revenueMonthlyUsd,evidence,category,teamSize,tools,country,difficulty,timing,channels,scores,createdAt)
 */
import fs from "node:fs";
import { SEGMENTS, segRows, segStats, sortSeg, type SegRow } from "../src/lib/segments-core";

const [file, ...ids] = process.argv.slice(2);
const rows = (JSON.parse(fs.readFileSync(file, "utf8")) as SegRow[]).map((r) => ({
  ...r,
  tools: r.tools ?? [],
  channels: r.channels ?? [],
  scores: r.scores && typeof r.scores === "object" ? r.scores : {},
}));
const want = ids.length ? ids : Object.keys(SEGMENTS);
const out: Record<string, unknown> = {};
for (const id of want) {
  const s = segStats(rows, id);
  const list = sortSeg(segRows(rows, id));
  out[id] = { ...s, top: list.slice(0, 8).map((r) => `${r.name} (${r.revenueMonthlyUsd ?? "-"})`) };
}
console.log(JSON.stringify(out, null, 1));
