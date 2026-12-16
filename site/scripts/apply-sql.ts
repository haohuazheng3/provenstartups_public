/**
 * 逐条执行一个 SQL 文件(用 "--> statement-breakpoint" 分隔)。Neon 的 HTTP 驱动一次只收一条语句。
 * 用法(密钥从 Vercel 现取,不落盘):
 *   NEED=DATABASE_URL node ../scripts/with-secrets.mjs npx tsx scripts/apply-sql.ts drizzle/manual/<file>.sql
 */
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const file = process.argv[2];
if (!file) {
  console.error("usage: tsx scripts/apply-sql.ts <file.sql>");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set");
  process.exit(2);
}
const sql = neon(process.env.DATABASE_URL);
const statements = readFileSync(file, "utf8")
  .split("--> statement-breakpoint")
  .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

(async () => {
  for (const [i, st] of statements.entries()) {
    const head = st.replace(/\s+/g, " ").slice(0, 80);
    const t0 = Date.now();
    try {
      await sql.query(st);
      console.log(`✓ ${i + 1}/${statements.length} ${head} (${Date.now() - t0} ms)`);
    } catch (e) {
      console.error(`✗ ${i + 1}/${statements.length} ${head}\n  ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    }
  }
})();
