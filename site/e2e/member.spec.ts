import { test, expect } from "@playwright/test";
import fs from "fs";
import os from "os";
import path from "path";

/**
 * 会员态验收(不在默认冒烟里跑:没有 QA_SIGNIN_URL 时整组跳过)。
 * 步骤:
 *   1. bash scripts/qa-signin-token.sh member   → 得到一次性登录链接(15 分钟内有效)
 *   2. QA_SIGNIN_URL='<链接>' QA_LEVEL=member npx playwright test e2e/member.spec.ts --project=desktop
 *   3. 再用 free 跑一遍:bash scripts/qa-signin-token.sh free → QA_LEVEL=free …
 * 只读:登录后看页面,不发起支付、不生成构建(构建会计入配额并产生模型费用)。
 */

const SIGNIN = process.env.QA_SIGNIN_URL || "";
const LEVEL = (process.env.QA_LEVEL || "member") as "member" | "free";
const JOIN = /^Join/;

test.describe("会员态", () => {
  test.skip(!SIGNIN, "需要 QA_SIGNIN_URL(scripts/qa-signin-token.sh 签发)");
  test.describe.configure({ mode: "serial" });

  // Clerk 的 sign-in token 只能用一次:beforeAll 登录一次,把会话存成 storageState 给后面的用例复用
  const STATE = path.join(os.tmpdir(), `ps-qa-${LEVEL}-state.json`);
  // test.use 的 storageState 会同时套到 beforeAll 里的 browser.newContext 上,文件必须先存在 —— 先写个空态
  if (SIGNIN) fs.writeFileSync(STATE, JSON.stringify({ cookies: [], origins: [] }));
  test.beforeAll(async ({ browser, baseURL }) => {
    const m = SIGNIN.match(/(?:__clerk_ticket|ticket)=([^&#]+)/);
    if (!m) throw new Error("QA_SIGNIN_URL 里没有 ticket 参数");
    const ctx = await browser.newContext({ baseURL });
    const url = new URL(baseURL!);
    // Authentication/member checks are synthetic traffic too. Seed both
    // exclusion cookies before the one-time sign-in URL loads so neither the
    // sign-in page nor the protected page can enter product analytics.
    await ctx.addCookies([
      {
        name: "ps_exclude",
        value: "1",
        domain: url.hostname,
        path: "/",
        secure: url.protocol === "https:",
        sameSite: "Lax",
      },
      {
        name: "fw_exclude",
        value: "1",
        domain: url.hostname,
        path: "/",
        secure: url.protocol === "https:",
        sameSite: "Lax",
      },
    ]);
    const page = await ctx.newPage();
    // 自建 /sign-in 页的 <SignIn> 组件会消费 __clerk_ticket 完成登录
    await page.goto(`/sign-in?__clerk_ticket=${m[1]}&redirect_url=${encodeURIComponent("/account")}`);
    await page.waitForURL(/\/account/, { timeout: 30_000 });
    await ctx.storageState({ path: STATE });
    await ctx.close();
  });
  test.use({ storageState: STATE });

  test("账户页显示对应等级", async ({ page }) => {
    await page.goto("/account");
    if (LEVEL === "member") {
      await expect(page.getByText(JOIN)).toHaveCount(0);
      await expect(page.locator("#plan")).toContainText(/Light|Standard|Pro/);
      // 用量表和"连接自己的 AI"两块:会员都看得到(Light 看到的是升档入口)
      await expect(page.locator("#usage")).toContainText("Ask the library");
      await expect(page.locator("#connect")).toContainText("Connect your own AI");
    } else {
      // 账户页的档位列表:三档各一个结账按钮(价格写在按钮左边那一行)
      await expect(page.locator("#plan").getByRole("button", { name: /Get Standard/ })).toBeVisible();
      await expect(page.locator("#plan").getByRole("button", { name: /Get Light/ })).toBeVisible();
      await expect(page.locator("#usage")).toHaveCount(0);
    }
  });

  test("目录页:会员无锁定行且筛选可用;免费账号见 20 个开放行 + 锁定预览", async ({ page }) => {
    await page.goto("/projects");
    await page.waitForFunction(() => typeof (window as { psTrack?: unknown }).psTrack === "function");
    // 2026-11-11 两层墙:非会员只开放前 20 个,其余是锁定行
    const locked = page.locator('a[data-track="lock_click"]');
    if (LEVEL === "member") {
      await expect(locked).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Join\s*\$\d+\s*\/mo/ })).toHaveCount(0);
      // 筛选:点第一个选项,URL 带上参数,列表仍有项目
      const panel = page.locator("section, div").filter({ hasText: "Find your idea" }).first();
      // 折叠式面板:先展开第一组,再点第一个选项链接
      await panel.getByRole("button", { name: /^Evidence/ }).click();
      const chip = panel.locator('a[href*="?"]').first();
      await expect(chip).toBeVisible();
      await chip.click();
      await expect(page).toHaveURL(/\/projects\?/);
      await expect(page.locator('a[href^="/projects/"]').first()).toBeVisible();
    } else {
      await expect(locked.first()).toBeVisible();
      await expect(page.getByRole("link", { name: /Join\s*\$\d+\s*\/mo/ }).first()).toBeVisible();
    }
  });

  test("结账入口:免费账号能拿到 Stripe Checkout 链接,会员被拒", async ({ page }) => {
    // 只创建 Checkout Session,不进入支付页、不扣款。session id 打到 stdout,外面用 Stripe API 核价格。
    await page.goto("/pricing");
    const res = await page.request.post("/api/stripe/checkout", { data: {} });
    const body = await res.json();
    if (LEVEL === "member") {
      expect(res.status()).toBe(400);
      expect(body.error).toBe("already_member");
    } else {
      expect(res.status()).toBe(200);
      expect(body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
      const m = String(body.url).match(/(cs_(?:live|test)_[A-Za-z0-9]+)/);
      console.log(`CHECKOUT_SESSION ${m ? m[1] : "unknown"}`);
    }
  });

  test("库导出:只有三档上线前入会的老会员还有;新会员去连接器,免费账号去定价页", async ({ page }) => {
    // 只拉最小的 CSV(约 1 MB);每次会计入 24 小时导出配额一次,事件带 ps_exclude 记为 is_self
    await page.goto("/account");
    const legacy = (await page.locator("#export").count()) > 0;
    const res = await page.request.get("/api/export?format=csv", { maxRedirects: 0 });
    if (LEVEL === "member" && legacy) {
      await expect(page.locator("#export").getByRole("link", { name: /Index · CSV/ })).toBeVisible();
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toContain("text/csv");
      expect(res.headers()["content-disposition"]).toMatch(/attachment; filename="provenstartups-index-\d{4}-\d{2}-\d{2}\.csv"/);
      const text = await res.text();
      expect(text.split("\r\n")[0]).toContain("rank,name,url,category");
      expect(text.split("\r\n").filter(Boolean).length).toBeGreaterThan(1000);
    } else if (LEVEL === "member") {
      expect(res.status()).toBe(303);
      expect(res.headers()["location"]).toContain("/account#connect");
    } else {
      expect(legacy).toBe(false);
      expect(res.status()).toBe(303);
      expect(res.headers()["location"]).toContain("/pricing");
    }
  });

  test("问库与 Scout:会员拿得到配额,免费账号被拦在付费墙外(不发起任何模型调用)", async ({ page }) => {
    await page.goto("/account");
    const res = await page.request.get("/api/scout");
    expect(res.status()).toBe(200);
    const body = await res.json();
    if (LEVEL === "member") {
      expect(body.level).toBe("member");
      expect(["light", "standard", "pro"]).toContain(body.plan?.id);
      expect(body.quota.solar.limit).toBeGreaterThan(0);
    } else {
      expect(body.level).toBe("free");
      expect(body.plan).toBeNull();
      const send = await page.request.post("/api/scout", { data: { message: "hello there", model: "solar" } });
      expect(send.status()).toBe(402);
    }
  });

  test("来源原话:会员与免费账号都看原话与时间点;字幕全文不再出现", async ({ page }) => {
    // aeo-service 的来源在 7:38 说出 $2,000/月,data/source_quotes.py 已配原话(2026-10-24);2026-11-06 起原话对所有人公开
    await page.goto("/projects/aeo-service");
    const stamp = page.getByRole("link", { name: /\d+:\d{2} · hear it in the video/ }).first();
    await expect(stamp).toBeVisible();
    await expect(stamp).toHaveAttribute("href", /[?&]t=\d+s/);
    await expect(page.getByText(/Full transcript \(/)).toHaveCount(0);
    await expect(page.getByText(/pays me about two grand/).first()).toBeVisible();
    await expect(page.getByText("Members read the exact words said here")).toHaveCount(0);
  });

  test("任意详情页:会员看 02–05 全文、速览卡与构建台;免费账号只见预览", async ({ page }) => {
    await page.goto("/projects?sort=rank");
    // 取列表里最后一个项目链接(免费账号看到的是锁定预览行 —— 第 21 名之后的锁定项目)
    const links = page.locator('a[href^="/projects/"]');
    const n = await links.count();
    const href = await links.nth(n - 1).getAttribute("href");
    await page.goto(href!);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // 01 对所有人全文
    await expect(page.locator("#section-01")).toBeVisible();
    if (LEVEL === "member") {
      await expect(page.getByText(JOIN)).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Keep reading as a member/ })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Quick reference" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Build prompts" })).toBeVisible();
      await expect(page.getByText(/A build spec for .+, sized to you/)).toBeVisible();
      await expect(page.getByText(/builds left this week/)).toBeVisible();
      // 固定四段全文(2026-09-22 起每个项目都有);会员版的 02–05 带 ps-paywall 标记,与 JSON-LD 的 hasPart 对应
      await expect(page.locator("#section-02.ps-paywall")).toBeVisible();
      expect((await page.locator("#section-02").innerText()).length).toBeGreaterThan(300);
      await expect(page.getByText("Surviving the no-feedback stretch").first()).toBeVisible();
    } else {
      await expect(
        page.getByRole("link", { name: /Join\s*\$\d+\s*\/mo/ }).first()
      ).toBeVisible();
      await expect(page.getByText(/A build spec for .+, sized to you/)).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Quick reference" })).toHaveCount(0);
      // 02–05 四段只给开头两句 + 就地解锁;词形条不含文字
      await expect(page.getByRole("link", { name: /Keep reading as a member/ })).toHaveCount(4);
      await expect(page.locator(".ghost-text").first()).toHaveText("");
      // 锁定项目的 06 以后只露标题
      expect((await page.locator("#section-06.ps-paywall").innerText()).length).toBeLessThan(140);
    }
  });

  test("保存筛选:一键保存,账户页可见并可删除", async ({ page }) => {
    await page.goto("/projects?evidence=verified&test_run=true");
    await page.waitForFunction(() => typeof (window as { psTrack?: unknown }).psTrack === "function");
    // 按钮在 Clerk 就绪前是禁用态;会员看到 "Save this filter",免费账号看到 "Save this filter — free"(2026-10-10 改)
    const save = page.getByRole("button", { name: /^Save this filter/ }).first();
    await expect(save).toBeEnabled({ timeout: 15_000 });
    await save.click();
    await expect(page.getByText(/Saved\. Email alerts are not active yet/).first()).toBeVisible();
    await page.goto("/account?test_run=true");
    await page.waitForFunction(() => typeof (window as { psTrack?: unknown }).psTrack === "function");
    const row = page.getByRole("link", { name: "Third-party verified" });
    await expect(row).toBeVisible();
    // 收尾:删掉,QA 账号不留状态
    await row.locator("xpath=..").getByRole("button", { name: "Remove" }).click();
    await expect(row).toHaveCount(0);
  });
});
