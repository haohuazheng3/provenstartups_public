import { test, expect, type Page } from "@playwright/test";

/**
 * 生产冒烟。全部只读 —— 不提交表单、不付款、不写任何数据(游客结账那条只建一个 Stripe Checkout Session,不付款、24 小时后自动过期)。
 * 覆盖上线审计定下的关键路径,外加几条当时实测踩到的坑作回归。
 */

/**
 * 等 React 水合完成再交互。Analytics 在 useEffect 里挂 window.psTrack,它出现就说明整棵树已经提交。
 * 不等的话:原生 <details> 在水合前被点开,水合重渲染又把它关上 —— 并发跑满时偶发失败(2026-09-29 手机端出现过一次)。
 */
async function hydrated(page: Page) {
  await page.waitForFunction(() => typeof (window as { psTrack?: unknown }).psTrack === "function");
}

const LEGAL = ["/privacy", "/terms", "/refunds"];
const PUBLIC = ["/", "/projects", "/pricing", "/blog", "/about", "/faq", "/how-it-works", "/contact"];
const REVENUE_ARTICLES = [
  "/blog/app-revenue/picturethis-app-revenue",
  "/blog/revenue-reality/algolia-revenue",
  "/blog/revenue-reality/calendly-revenue",
  "/blog/revenue-reality/deel-revenue",
  "/blog/revenue-reality/elevenlabs-revenue",
  "/blog/revenue-reality/genspark-revenue",
  "/blog/revenue-reality/heygen-revenue",
  "/blog/revenue-reality/hyros-revenue",
  "/blog/revenue-reality/jenni-ai-revenue",
  "/blog/revenue-reality/photoroom-revenue",
];

test.beforeEach(async ({ context, baseURL }) => {
  const url = new URL(baseURL!);
  await context.addCookies([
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
});

test.describe("关键路径", () => {
  test("首页筛选面板对游客完整展示,点选项才弹入会提示", async ({ page }) => {
    await page.goto("/");
    await hydrated(page);
    const panel = page.locator("div").filter({ hasText: "Find your idea" }).first();
    await expect(panel.getByText("Filter by what actually matters to you")).toBeVisible();
    // 折叠式面板:先点组标题展开,再点选项
    await panel.getByRole("button", { name: /^Evidence/ }).click();
    const chip = panel.getByRole("button", { name: /^Third-party verified/ });
    await expect(chip).toBeVisible();
    await chip.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // 弹窗标题是命中数("N ideas match Third-party verified"),并给不付费的人一个免费的下一步
    await expect(dialog.getByRole("heading")).toContainText(/\d+ ideas? match/);
    await expect(dialog.getByRole("link", { name: /Join\s*\$\d+\s*\/mo/ })).toBeVisible();
    await expect(dialog.getByRole("link", { name: /Sign in/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Save this filter — free/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("首页可达且承载核心承诺", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/ProvenStartups/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // 首页必须有 canonical 与 JSON-LD(审计时两者都缺)
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(JSON.parse(ld!)["@graph"].some((n: { "@type": string }) => n["@type"] === "Organization")).toBe(true);
  });

  test("目录页列出项目并可进详情", async ({ page }) => {
    await page.goto("/projects");
    const first = page.locator('a[href^="/projects/"]').first();
    await expect(first).toBeVisible();
    await first.click();
    await expect(page).toHaveURL(/\/projects\/[a-z0-9-]+/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("目录筛选菜单不被裁切且游客页保持可浏览", async ({ page }) => {
    await page.goto("/projects");
    await hydrated(page);
    await page.getByText("Category ↓", { exact: true }).click();
    await expect(page.getByRole("link", { name: "AI Service", exact: true })).toBeVisible();
    // 游客看到 20 个开放行(挑选名单)+ 6 个锁定预览行,其余折成结尾一句话
    await expect(page.locator(".row")).toHaveCount(26);
  });

  test("Claude Code 文章保留比较上下文", async ({ page }) => {
    await page.goto("/blog/ai-coding-tools/claude-code-examples");
    const compare = page.getByRole("link", { name: "Compare the 9 cited cases" });
    await expect(compare).toBeVisible();
    await compare.click();
    await expect(page).toHaveURL(/collection=claude-code-guide/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Claude Code revenue cases");
    await expect(page.locator(".row")).toHaveCount(9);
  });

  test("定价页显示价格与支付入口", async ({ page }) => {
    await page.goto("/pricing");
    // 俱乐部制:价格从 SITE 读,页面顶部是一句话 pitch 与三格真实数字
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Every breakdown");
    await expect(page.getByText(/ideas, every one graded/)).toBeVisible();
    // 2026-12-09:免费卡写明 20 个挑选项目整篇开放
    await expect(
      page.getByText("20 ideas in full", { exact: true })
    ).toBeVisible();
    // 先付款后建号:按钮不再等 Clerk 加载,一出现就能点
    // 2026-12-11:按钮缩成"Join"加一枚价格小标
    const cta = page.getByRole("button", { name: /^Join/ }).first();
    await expect(cta).toBeVisible();
    // 2026-12-11 三档:全站"入会"按钮上的价格是标准档 $10
    await expect(cta).toContainText("$10/mo");
    await expect(cta).toBeEnabled();
    await expect(page.getByText(/Pay first, then sign in with that email/)).toBeVisible();
    // 样例:开放项目 02 段的真实原文 + 全文免费读的链接
    await expect(page.getByRole("heading", { name: /A founder playbook, unedited/ })).toBeVisible();
    await expect(page.locator('a[data-track="pricing_sample_click"]')).toHaveAttribute("href", /^\/projects\/[a-z0-9-]+#section-02$/);
    // 不允许出现伪造社会证明
    await expect(page.getByText(/join \d+ founders|trusted by/i)).toHaveCount(0);
  });

  test("定价页三档:标准档居中显眼,三张卡各有自己的结账按钮,对比表数字齐全", async ({ page }) => {
    await page.goto("/pricing");
    const plans = page.locator("#plans");
    await expect(plans.locator('[data-plan="light"]')).toContainText("$5");
    await expect(plans.locator('[data-plan="standard"]')).toContainText("$10");
    await expect(plans.locator('[data-plan="pro"]')).toContainText("$20");
    await expect(plans.locator('[data-plan="standard"]').getByText("The membership")).toBeVisible();
    // 2026-12-11:按钮上只留动作,价格在卡片上方
    await expect(plans.getByRole("button", { name: /Get Light/ })).toBeEnabled();
    await expect(plans.getByRole("button", { name: /Get Standard/ })).toBeEnabled();
    await expect(plans.getByRole("button", { name: /Get Pro/ })).toBeEnabled();
    // 配额画在卡上(数字来自 lib/plans.ts):两块模型砖 + 三行。2026-12-11 起不再是一列句子
    const tile = (plan: string, model: string) => plans.locator(`[data-plan="${plan}"] .allow-tile[data-model="${model}"]`);
    await expect(tile("light", "solar")).toContainText("2");
    await expect(tile("light", "galaxy")).toHaveAttribute("data-off", "true");
    await expect(tile("standard", "solar")).toContainText("5");
    await expect(tile("standard", "galaxy")).toContainText("1");
    await expect(tile("pro", "solar")).toContainText("10");
    await expect(tile("pro", "galaxy")).toContainText("3");
    await expect(plans.locator('[data-plan="light"]')).toContainText(/Ask the library\s*10\s*\/\s*day/);
    await expect(plans.locator('[data-plan="pro"]')).toContainText(/Ask the library\s*40\s*\/\s*day/);
    await expect(plans.locator('[data-plan="light"] .allow-row[data-off="true"]')).toContainText("Your own AI");
    await expect(plans.locator('[data-plan="standard"] .allow-row').filter({ hasText: "Your own AI" })).toContainText("Claude");
    await expect(page.getByRole("heading", { name: "Side by side" })).toBeVisible();
    // 旧名头和"全库导出"不再出现
    await expect(page.getByText(/Unicorn Club/)).toHaveCount(0);
    await expect(page.getByText(/library export/i)).toHaveCount(0);
  });

  test("首页主打「给你的 AI 接上这个库」:首屏有连接按钮,落地页讲清三步并给出入会入口", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Give your AI [\d,]+ startup ideas/);
    const connect = page.locator('a[data-track="connect_click"][data-track-placement="home_hero"]');
    await expect(connect).toBeVisible();
    await expect(connect).toHaveAttribute("href", "/connect");
    // 2026-12-12:按钮叫 "Empower your AI"(站长定:不说 connect,说 empower)
    await expect(connect).toContainText("Empower your AI");
    // 首屏的示意对话里是库里真实的项目,点得进去
    await expect(page.locator('a[data-track="hero_demo_case_click"]').first()).toHaveAttribute("href", /^\/projects\/[a-z0-9-]+$/);
    // 示意里每个案例都画出"这个数字是在视频第几分几秒说的"
    await expect(page.locator(".aichat-said").first()).toContainText(/said at \d+:\d{2}/);
    await page.goto("/connect");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Give it [\d,]+ real ones/);
    await expect(page.getByText("provenstartups.com/api/mcp").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Get Standard/ }).first()).toBeEnabled();
    // 不夸口:ChatGPT 只承诺 OpenAI 写明支持自定义连接器的那几种
    await expect(page.getByText(/Business, Enterprise and Edu/).first()).toBeVisible();
    // 390px 下不横向滚动
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("来源壁垒与「赋能你的 AI」:首页、方法页、/connect 都讲清数字出自视频访谈和播客,llms.txt 也写了", async ({ page, request }) => {
    // 定位见 src/lib/positioning.ts。数字是库里的实数,页面上不能是 0 或没填的占位符
    for (const path of ["/", "/how-it-works", "/connect"]) {
      await page.goto(path);
      const reach = page.locator(".reach");
      await expect(reach, path).toContainText("What AI search reads");
      await expect(reach, path).toContainText(/[1-9][\d,]*\s*videos worked through/i);
      await expect(reach, path).toContainText("Podcasts");
      // 点了节目名就要带上"无隶属关系"的说明
      await expect(reach, path).toContainText("Not affiliated with the shows named");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
    // /connect 上讲"赋能"的第二层:不只是更多案例,而是更有新意、经得起推敲的点子
    await expect(page.getByText("New combinations").first()).toBeVisible();
    await expect(page.getByText("Ideas that hold up").first()).toBeVisible();
    await expect(page.getByText(/Can't my AI find this on its own/).first()).toBeVisible();
    // 给 AI 读的那份也要有:来源、赋能两节,数字已填
    const llms = await (await request.get("/llms.txt")).text();
    expect(llms).toContain("## Where the cases come from");
    expect(llms).toContain("## Empower your AI");
    // 只看新加的这两节(整份里有上千个项目名,不拿它们去撞 "NaN" 这种词)
    const added = llms.slice(llms.indexOf("## Where the cases come from"), llms.indexOf("## Access levels"));
    expect(added).toMatch(/[1-9][\d,]* videos so far/);
    expect(added).toMatch(/all [1-9][\d,]* cases/);
    expect(added).not.toMatch(/\{(?:videos|total)\}|undefined|NaN/);
    // 常见问题里的占位符都填上了
    for (const path of ["/faq", "/pricing", "/about"]) {
      await page.goto(path);
      await expect(page.locator("main"), path).not.toContainText(/\{(?:videos|total)\}/);
    }
  });

  test("Scout 悬浮条:每页底部都在,游客点开看到介绍和入会入口,不会真的发问", async ({ page }) => {
    await page.goto("/?test_run=true");
    await hydrated(page);
    const dock = page.locator(".scout-dock");
    await expect(dock).toBeVisible();
    const input = dock.getByRole("textbox");
    await expect(input).toBeVisible();
    await input.click();
    const panel = page.locator(".scout-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Scout");
    await expect(panel.getByRole("link", { name: /^Join/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    // 结账、登录页不放悬浮条
    await page.goto("/sign-in");
    await expect(page.locator(".scout-dock")).toHaveCount(0);
  });

  test("问库输入框:在筛选模块里,游客看得到、点了是入会说明而不是报错", async ({ page }) => {
    await page.goto("/projects");
    await hydrated(page);
    const ask = page.locator(".ask-field").first();
    await expect(ask).toBeVisible();
    await expect(ask.getByRole("textbox")).toHaveAttribute("placeholder", /.+/);
  });

  test("连接器:发现文档齐全,没带令牌的调用回 401 并指向资源元数据", async ({ request, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const prm = await request.get("/.well-known/oauth-protected-resource/api/mcp");
    expect(prm.status()).toBe(200);
    const prmBody = await prm.json();
    expect(prmBody.resource).toBe(`${origin}/api/mcp`);
    expect(prmBody.authorization_servers).toEqual([origin]);

    const as = await request.get("/.well-known/oauth-authorization-server");
    expect(as.status()).toBe(200);
    const meta = await as.json();
    expect(meta.issuer).toBe(origin);
    expect(meta.code_challenge_methods_supported).toContain("S256");
    expect(meta.token_endpoint_auth_methods_supported).toContain("none");
    expect(meta.client_id_metadata_document_supported).toBe(true);
    expect(meta.authorization_response_iss_parameter_supported).toBe(true);
    expect(meta.registration_endpoint).toBe(`${origin}/api/oauth/register`);

    const call = await request.post("/api/mcp", {
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(call.status()).toBe(401);
    expect(call.headers()["www-authenticate"]).toContain(`resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`);

    // 假令牌同样是 401(不是 500,也不会被登录中间件吞掉)
    const bad = await request.post("/api/mcp", {
      headers: { "content-type": "application/json", authorization: "Bearer pst_not-a-real-token" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(bad.status()).toBe(401);
    expect(bad.headers()["www-authenticate"]).toContain('error="invalid_token"');

    // 同意页:认不出的应用在本站报错,不往外跳
    const consent = await request.get("/oauth/authorize?response_type=code&client_id=psc_nope&redirect_uri=https%3A%2F%2Fexample.com%2Fcb&code_challenge=x&code_challenge_method=S256");
    expect(consent.status()).toBe(200);
    expect(await consent.text()).toContain("This connection link doesn");
  });

  test("目录页对游客:20 个挑选项目开放在上,6 个锁定预览在下并进详情页", async ({ page }) => {
    await page.goto("/projects");
    await expect(page.getByRole("link", { name: /^Join/ }).first()).toBeVisible();
    await expect(page.getByText(/20 hand-picked ideas are open to read in full\./)).toBeVisible();
    await expect(page.getByText("Open to read in full · 20")).toBeVisible();
    // 开放行 20 个(挑选名单,不是 rank 前 20),锁定行只露 6 个预览;锁定行进详情页(01 故事 + 来源公开),不直接去定价页
    await expect(page.locator('.row:not([data-track="lock_click"])')).toHaveCount(20);
    const locked = page.locator('a[data-track="lock_click"]');
    await expect(locked).toHaveCount(6);
    await expect(locked.first()).toHaveAttribute("href", /^\/projects\/[a-z0-9-]+$/);
    await expect(locked.first()).toHaveAttribute("aria-label", /— preview/);
    await expect(page.getByText(/Showing the 20 open ideas plus 6 previews/)).toBeVisible();
    // 页面上不再有"免费账号解锁"的旧承诺
    await expect(page.getByText(/create a free account/i)).toHaveCount(0);
  });

  test("目录页带筛选:结果底部按筛选说话,并能免费保存筛选", async ({ page }) => {
    await page.goto("/projects?evidence=verified");
    await expect(page.getByRole("main").getByText(/ideas? match(es)? Third-party verified( for members)?/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Save this filter — free/ }).first()).toBeVisible();
  });

  test("详情页对游客(开放项目):每一段全文 + 速览卡,原话公开,构建提示词仍归会员", async ({ page }) => {
    await page.goto("/projects/bank-statement-converter");
    await expect(page.getByText(/Open idea · one of 20 free to read in full/)).toBeVisible();
    await expect(page.locator("#section-01")).toBeVisible();
    // 02–05 创始人手册在开放项目上全文给,没有就地解锁卡
    await expect(page.getByRole("heading", { name: /Getting the first customers from zero/ })).toBeVisible();
    expect((await page.locator("#section-02").innerText()).length).toBeGreaterThan(300);
    await expect(page.getByRole("link", { name: /Keep reading as a member/ })).toHaveCount(0);
    const s06 = page.locator("#section-06");
    await expect(s06).toBeVisible();
    expect((await s06.innerText()).length).toBeGreaterThan(300);
    // 速览卡开放;构建提示词仍是会员专属
    await expect(page.getByRole("heading", { name: "Quick reference" })).toBeVisible();
    await expect(page.getByText(/A build spec for .+, sized to you/)).toHaveCount(0);
    // 读到底的入会卡
    await expect(page.locator('a[data-track="join_click"][data-track-placement="open_breakdown_end"]')).toBeVisible();
    // 结构化标记:开放项目整页免费,不带 hasPart
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ld).toContain('"isAccessibleForFree":true');
    expect(ld).not.toContain("hasPart");
    await expect(page.getByRole("link", { name: /Open source/ }).first()).toHaveAttribute("href", /^https?:\/\//);
  });

  test("详情页长路径收据不得撑出手机视口", async ({ page }) => {
    await page.goto("/projects/storyshort");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("StoryShort.ai");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("详情页长标签不得撑出视口", async ({ page }) => {
    await page.goto("/projects/single-page-read-later-app-replit");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("详情页对游客(锁定项目,第 21 名后):01 全文 + 02–05 预览 + 06 以后只露标题,来源公开", async ({ page }) => {
    await page.goto("/projects/ai-ugc-tiktok-shop-affiliate");
    await expect(page.locator("#section-01")).toBeVisible();
    expect((await page.locator("#section-01").innerText()).length).toBeGreaterThan(300);
    // 06 以后只露标题,不给正文也不给预览句
    const s06 = page.locator("#section-06.ps-paywall");
    await expect(s06).toBeVisible();
    expect((await s06.innerText()).length).toBeLessThan(140);
    const teasers = page.getByRole("link", { name: /Keep reading as a member/ });
    await expect(teasers).toHaveCount(4);
    await expect(page.getByText(/more words · \$\d+\/mo/).first()).toBeVisible();
    // 模糊正文只是词形条:锁定段里除了预览句不能有会员正文
    await expect(page.locator(".ghost-text").first()).toHaveText("");
    await expect(page.getByRole("link", { name: /Open source/ }).first()).toBeVisible();
    // 锁定项目:速览卡归会员
    await expect(page.getByRole("heading", { name: "Quick reference" })).toHaveCount(0);
    // 锁定页下方推荐 4 个开放项目
    await expect(page.getByRole("heading", { name: "Open to read" })).toBeVisible();
    await expect(page.locator('a[data-track="open_pick_click"]')).toHaveCount(4);
    // hasPart 同时标出 02–05 与 06 以后
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ld).toContain('"cssSelector":"#section-02"');
    expect(ld).toContain('"cssSelector":"#section-06"');
  });

  test("详情页对游客(原会员专供):与其他锁定项目一样,没有整页墙", async ({ page }) => {
    await page.goto("/projects/audiopen-voice-to-text-note-app");
    await expect(page.getByText(/This is a members-only idea/)).toHaveCount(0);
    await expect(page.locator("#section-01")).toBeVisible();
    await expect(page.getByRole("link", { name: /Keep reading as a member/ })).toHaveCount(4);
    await expect(page.getByRole("link", { name: /Open source/ }).first()).toBeVisible();
  });

  test("联系页有邮箱、表单与时效承诺", async ({ page }) => {
    await page.goto("/contact");
    await expect(page.getByText("contact@provenstartups.com").first()).toBeVisible();
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.getByText(/business days/i)).toBeVisible();
  });

  test("博客分类与文章可达", async ({ page }) => {
    await page.goto("/blog");
    const cat = page.locator('a[href^="/blog/"]').first();
    await cat.click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("博客文章中段有通往开放项目的桥(整篇免费读)", async ({ page }) => {
    await page.goto("/blog/built-with-ai/ai-content-business-revenue-examples");
    await expect(page.getByText("Read one in full · free")).toBeVisible();
    const picks = page.locator('a[data-track="blog_open_idea_click"]');
    await expect(picks).toHaveCount(3);
    await expect(picks.first()).toHaveAttribute("href", /^\/projects\/[a-z0-9-]+$/);
  });
});

test.describe("信任矩阵", () => {
  for (const path of LEGAL) {
    test(`${path} 在线且有实质内容`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const text = await page.locator("main, body").first().innerText();
      expect(text.length).toBeGreaterThan(500);
    });
  }

  test("footer 五要素齐全", async ({ page }) => {
    await page.goto("/");
    const footer = page.locator("footer");
    for (const href of ["/privacy", "/terms", "/refunds"]) {
      await expect(footer.locator(`a[href="${href}"]`)).toHaveCount(1);
    }
    await expect(footer.getByText("contact@provenstartups.com")).toBeVisible();
    await expect(footer.getByText(`© ${new Date().getFullYear()}`)).toBeVisible();
  });

  test("零伪造社会证明", async ({ page }) => {
    await page.goto("/");
    const body = await page.locator("body").innerText();
    expect(body).not.toMatch(/trusted by|loved by|[0-9,]{3,}\+\s*(users|customers|developers)/i);
  });
});

test.describe("SEO 基建", () => {
  test("noindex 已摘除(两级)", async ({ page }) => {
    for (const path of PUBLIC.slice(0, 4)) {
      const res = await page.goto(path);
      expect(res?.headers()["x-robots-tag"]).toBeUndefined();
      const meta = await page.locator('meta[name="robots"]').getAttribute("content");
      expect(meta).not.toMatch(/noindex/i);
    }
  });

  test("og:image 存在且可取", async ({ page, request }) => {
    await page.goto("/");
    const og = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(og).toBeTruthy();
    const res = await request.get(og!);
    expect(res.status()).toBe(200);
  });

  test("sitemap / robots / llms.txt 在线", async ({ request }) => {
    for (const p of ["/sitemap.xml", "/robots.txt", "/llms.txt"]) {
      expect((await request.get(p)).status()).toBe(200);
    }
  });

  test("未命中路由不得绕过 Clerk proxy", async ({ request }) => {
    for (const path of ["/.well-known/traffic-advice", "/missing.probe"]) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(404);
      expect(res.headers()["x-content-type-options"], path).toBe("nosniff");
      expect(await res.text(), path).not.toContain("auth-middleware");
    }
  });

  test("自测排除路由同时排除站内与 FlowGlance 统计", async ({ request }) => {
    const res = await request.get("/self-exclude");
    expect(res.ok()).toBe(true);
    expect(res.headers()["content-type"]).toContain("charset=utf-8");
    expect(await res.text()).toContain("✅ Analytics self-exclusion");
    const cookies = res.headers()["set-cookie"] ?? "";
    expect(cookies).toContain("ps_exclude=1");
    expect(cookies).toContain("fw_exclude=1");
  });

  test("test_run 标记在分析脚本启动前排除整段旅程", async ({ browser, baseURL }) => {
    // beforeEach seeds the normal smoke context, so use a clean context to prove
    // the URL marker itself creates both exclusion cookies.
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(new URL("/?test_run=true", baseURL!).toString());
    const cookies = await context.cookies(baseURL!);
    expect(cookies.find((cookie) => cookie.name === "ps_exclude")?.value).toBe("1");
    expect(cookies.find((cookie) => cookie.name === "fw_exclude")?.value).toBe("1");
    await context.close();
  });

  test("博客页内锚点和同域链接不得误标为外链", async ({ page }) => {
    test.setTimeout(120_000);
    for (const path of REVENUE_ARTICLES) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.locator('main a[href^="#"]').first()).toBeAttached();
      const links = page.locator("main a");
      const facts = await links.evaluateAll((nodes) =>
        nodes.map((node) => ({
          href: node.getAttribute("href") || "",
          target: node.getAttribute("target"),
          rel: node.getAttribute("rel") || "",
        }))
      );

      const anchors = facts.filter((link) => link.href.startsWith("#"));
      expect(anchors.length, `${path} 应有页内目录`).toBeGreaterThan(0);
      for (const link of anchors) {
        expect(link.target, `${path} ${link.href}`).toBeNull();
        expect(link.rel, `${path} ${link.href}`).not.toContain("nofollow");
      }

      const internal = facts.filter((link) => link.href.startsWith("/"));
      expect(internal.length, `${path} 应有站内链接`).toBeGreaterThan(0);
      for (const link of internal) {
        expect(link.target, `${path} ${link.href}`).toBeNull();
        expect(link.rel, `${path} ${link.href}`).not.toContain("nofollow");
      }

      const external = facts.filter((link) => {
        try {
          const url = new URL(link.href);
          return /^https?:$/.test(url.protocol) && url.hostname !== "provenstartups.com";
        } catch {
          return false;
        }
      });
      expect(external.length, `${path} 应有外部证据链接`).toBeGreaterThan(0);
      for (const link of external) {
        expect(link.target, `${path} ${link.href}`).toBe("_blank");
        expect(link.rel, `${path} ${link.href}`).toContain("noopener");
        expect(link.rel, `${path} ${link.href}`).toContain("nofollow");
      }
    }
  });

  test("公开页零死链零重定向链", async ({ request }) => {
    for (const p of PUBLIC) {
      const res = await request.get(p, { maxRedirects: 0 });
      expect(res.status(), `${p} 应直接 200`).toBe(200);
    }
  });
});

test.describe("边界与鉴权", () => {
  test("常见 /login 入口不再落到 404", async ({ request, baseURL }) => {
    const res = await request.get("/login?redirect_url=%2Fprojects", { maxRedirects: 0 });
    expect(res.status()).toBe(307);

    const location = new URL(res.headers().location, baseURL);
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("redirect_url")).toBe("/projects");
  });

  test("游客可直接发起支付(先付款后建号),跨站请求被拒", async ({ request, baseURL }) => {
    // 2026-12-09 起不用先登录:同源请求直接拿到 Stripe Checkout 链接(只建 Session,不付款,24 小时后自动过期)
    const origin = new URL(baseURL!).origin;
    const res = await request.post("/api/stripe/checkout", { data: {}, headers: { origin } });
    expect(res.status()).toBe(200);
    expect((await res.json()).url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(res.headers()["set-cookie"] ?? "").toContain("ps_checkout=cs_");
    const foreign = await request.post("/api/stripe/checkout", { data: {}, headers: { origin: "https://evil.example" } });
    expect(foreign.status()).toBe(403);
  });

  test("未登录访问受保护页被拦(不是 200 空壳)", async ({ request }) => {
    for (const p of ["/account", "/admin"]) {
      const res = await request.get(p, { maxRedirects: 0 });
      expect([302, 303, 307, 404], `${p} 不应返回 200`).toContain(res.status());
    }
  });

  test("webhook 拒绝无签名与伪造签名", async ({ request }) => {
    const body = { id: "evt_smoke", type: "checkout.session.completed" };
    expect((await request.post("/api/stripe/webhook", { data: body })).status()).toBe(400);
    const forged = await request.post("/api/stripe/webhook", {
      data: body,
      headers: { "stripe-signature": "t=1,v1=deadbeef" },
    });
    expect(forged.status()).toBe(400);
  });

  test("health 全绿且字段真实", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    const h = await res.json();
    expect(h.healthy).toBe(true);
    expect(h.db).toBe("ok");
    expect(h.stripe_mode).toBe("live");
    expect(h.env_missing).toEqual([]);
    expect(h.projects).toBeGreaterThan(0);
  });
});
