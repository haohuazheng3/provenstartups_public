/**
 * Scout 的本地试跑(不经网页、不计配额、不存对话):打印检索到的项目、流式回答、token 与花费。
 * 需要 DATABASE_URL 和站内 AI 的 key(provenstartups_gpt_api)在环境里。
 * Solar 一条约 $0.04,Galaxy 一条约 $0.27 —— 真花钱,别循环跑。
 *   npx tsx scripts/scout-dryrun.ts solar "I'm a designer who can't code. What could I build for dentists?"
 *   CONTEXT_ONLY=1 npx tsx scripts/scout-dryrun.ts solar "..."   只看检索到什么、上下文多大(只花 luna 的钱)
 */
import Module from "node:module";

// 脚本不在 Next 运行时里:unstable_cache 退化成直接调用
const m = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
const load = m._load;
m._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request === "next/cache") return { unstable_cache: (fn: unknown) => fn };
  return load.call(this, request, ...rest);
};

(async () => {
  const { buildScoutContext, SCOUT_RUN, citedSlugs } = await import("../src/lib/ai/scout");
  const { respondStream } = await import("../src/lib/ai/openai");
  const [modelArg, ...rest] = process.argv.slice(2);
  const modelId = modelArg === "galaxy" ? "galaxy" : "solar";
  const message = rest.join(" ");
  const t0 = Date.now();
  const ctx = await buildScoutContext(message, [], modelId);
  const chars = ctx.instructions.length + ctx.input.reduce((n, i) => n + i.content.length, 0);
  console.log(`matched ${ctx.matched}; ${ctx.sources.length} cards; context ${chars} chars; query cost ${(ctx.queryCostMicros / 1e6).toFixed(5)} USD; ${Date.now() - t0} ms`);
  console.log("top:", ctx.sources.slice(0, 12).map((s) => s.name).join(" | "));
  if (process.env.CONTEXT_ONLY) return;

  const run = SCOUT_RUN[modelId];
  let first = 0;
  for await (const ev of respondStream({ model: run.model, instructions: ctx.instructions, input: ctx.input, effort: run.effort, maxOutputTokens: run.maxOutputTokens })) {
    if (ev.type === "delta") {
      if (!first) first = Date.now() - t0;
      process.stdout.write(ev.text);
    } else {
      const cited = citedSlugs(ev.text);
      const valid = cited.filter((s) => ctx.slugs.includes(s));
      console.log(`\n\n— ${modelId}: first token ${first} ms, total ${ev.ms} ms, incomplete=${ev.incomplete}`);
      console.log(`  usage ${JSON.stringify(ev.usage)}`);
      console.log(`  cost ${((ev.costMicros + ctx.queryCostMicros) / 1e6).toFixed(5)} USD; ${ev.text.length} chars; cited ${cited.length} slugs, ${valid.length} in context`);
    }
  }
})();
