/**
 * 问库管线的本地试跑(不经网页、不计配额):打印理解成的条件、命中数、前几名和理由、这一问花了多少。
 * 需要 DATABASE_URL 和站内 AI 的 key(provenstartups_gpt_api)在环境里。每问 $0.0002–0.005。
 *   npx tsx scripts/ask-dryrun.ts "solo founders making 10k a month" "chrome extensions that make money"
 * 问题也可以放在文件里,一行一个:npx tsx scripts/ask-dryrun.ts --file questions.txt
 */
import Module from "node:module";
import { readFileSync } from "node:fs";

// 脚本不在 Next 运行时里:unstable_cache 退化成直接调用
const m = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
const load = m._load;
m._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request === "next/cache") return { unstable_cache: (fn: unknown) => fn };
  return load.call(this, request, ...rest);
};

(async () => {
  const { runAsk } = await import("../src/lib/ai/ask");
  const { loadFilterRows } = await import("../src/lib/filter-rows");
  const rows = await loadFilterRows();
  const by = new Map(rows.map((r) => [r.slug, r]));
  const args = process.argv.slice(2);
  const questions =
    args[0] === "--file"
      ? readFileSync(args[1], "utf8")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
      : args;
  let total = 0;
  for (const q of questions) {
    const run = await runAsk(q);
    total += run.costMicros;
    const r = run.result;
    console.log(`\n■ ${q}`);
    console.log(`  intent: ${r.intent} [${r.language}]`);
    console.log(`  chips: ${r.chips.join(" · ") || "(none)"}`);
    console.log(
      `  ${r.slugs.length} match, ${r.near.length} near, ${r.filterMatches} pass the filters alone — ${(run.costMicros / 1e6).toFixed(5)} USD, ${run.ms} ms, in ${run.tokensIn} out ${run.tokensOut}`
    );
    if (r.caveat) console.log(`  caveat: ${r.caveat}`);
    for (const s of r.slugs.slice(0, 14)) {
      const p = by.get(s);
      console.log(`   - ${p?.name} | ${p?.category} | ${p?.revenueMonthlyUsd ?? "?"} USD/mo | ${p?.teamSize}${r.why[s] ? `\n       why: ${r.why[s]}` : ""}`);
    }
    if (r.slugs.length > 14) {
      console.log(
        `   … ${r.slugs.length - 14} more: ${r.slugs
          .slice(14, 40)
          .map((s) => by.get(s)?.name)
          .join("; ")}`
      );
    }
    if (r.rest.length) console.log(`   + ${r.rest.length} more pass the filters (not checked for: ${r.unchecked.join("; ")})`);
    for (const n of r.near.slice(0, 5)) console.log(`   ~ ${by.get(n.slug)?.name} (misses ${n.misses.join(", ")})`);
    for (const c of r.close ?? []) console.log(`   ≈ ${by.get(c.slug)?.name} | ${by.get(c.slug)?.revenueMonthlyUsd ?? "?"} USD/mo (${c.gap})`);
  }
  console.log(`\ntotal ${(total / 1e6).toFixed(5)} USD`);
})();
