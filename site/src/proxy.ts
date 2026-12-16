import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { isRetiredGone } from "@/lib/retired-blog";

// 已删除的博客文章与已撤分类:410 Gone。比 404 更明确地告诉搜索引擎"这页是有意移除的",
// 移出索引更快。页面本身给真人一个出口,不让人从旧链接进来撞墙。
const GONE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>This article was retired · ProvenStartups</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f7fd;color:#0c1633;font:16px/1.6 Poppins,system-ui,sans-serif}main{max-width:30rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}p{color:#44506e;margin:0 0 1.5rem}a{display:inline-block;margin:.25rem;padding:.6rem 1.2rem;border-radius:999px;text-decoration:none}a.p{background:#1f5eff;color:#fff}a.s{border:1px solid #ccd6ea;color:#0c1633}</style></head><body><main><h1>This article was retired</h1><p>We narrowed the blog to what ProvenStartups is about: startup ideas with revenue evidence.</p><a class="p" href="/projects">Browse the ideas</a><a class="s" href="/blog">Read the blog</a></main></body></html>`;

// 受保护路由。页面组件里也有各自的门禁(admin 用 notFound 不暴露存在),
// 这里前置一层是为了让未登录访问得到正确的 HTTP 语义 —— 页面级 notFound() 在
// force-dynamic 流式渲染下状态码已经提交,只能返回 200 空壳。
const isProtectedRoute = createRouteMatcher(["/account(.*)", "/admin(.*)"]);

// 每实例内存限流(Vercel serverless 下为尽力而为的基础防护)
const buckets = new Map<string, { n: number; reset: number }>();
const LIMITS: { prefix: string; perMin: number }[] = [
  { prefix: "/api/rl-test", perMin: 5 },
  { prefix: "/api/track", perMin: 120 },
  { prefix: "/api/errors", perMin: 60 },
  { prefix: "/api/contact", perMin: 5 },
  { prefix: "/api/stripe/checkout", perMin: 10 },
  { prefix: "/api/stripe/change-plan", perMin: 10 },
  // 站内 AI:每条都花模型的钱,配额之外再限一道频率
  { prefix: "/api/ask", perMin: 20 },
  { prefix: "/api/scout", perMin: 30 },
  // 连接器:调用方是 ChatGPT / Claude 的服务器,很多会员共用少数几个出口 IP,所以这条放得宽(每人每日上限在令牌层管)
  { prefix: "/api/mcp", perMin: 1500 },
  // 动态注册是公开接口,会写库
  { prefix: "/api/oauth/register", perMin: 20 },
  { prefix: "/api/oauth/", perMin: 300 },
  { prefix: "/api/", perMin: 240 },
];

function rateLimit(ip: string, path: string): boolean {
  const rule = LIMITS.find((r) => path.startsWith(r.prefix));
  if (!rule) return true;
  const key = `${ip}:${rule.prefix}`;
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { n: 1, reset: now + 60_000 });
    return true;
  }
  b.n++;
  if (buckets.size > 10_000) buckets.clear();
  return b.n <= rule.perMin;
}

const withClerk = clerkMiddleware(
  async (auth, req) => {
    const path = req.nextUrl.pathname;

    if (path.startsWith("/blog/") && isRetiredGone(path)) {
      return new NextResponse(GONE_HTML, {
        status: 410,
        headers: { "content-type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex", "cache-control": "public, max-age=3600" },
      });
    }

    // 本地开发:DEV_VIEWER 设了就不查 Clerk 登录(见 lib/viewer.ts 的 devViewer;只在 next dev 下生效,/admin 不放)
    const devViewer = process.env.NODE_ENV === "development" && !!process.env.DEV_VIEWER && !req.nextUrl.pathname.startsWith("/admin");
    if (isProtectedRoute(req) && !devViewer) {
      const { userId } = await auth();
      if (!userId) {
        // 坑:不能用 Clerk 的 redirectToSignIn() —— 它会跳到托管域
        // accounts.provenstartups.com,而那个域跟 clerk.<domain> 一样没验证通过,
        // 实测返回 403。整个站走的是同源代理,登录页也必须留在本站。
        const url = new URL("/sign-in", req.url);
        // 登录页只认站内相对路径(防开放跳转);给整条绝对地址的话它会退回首页,人登录完就丢了原来要去的页
        url.searchParams.set("redirect_url", req.nextUrl.pathname + req.nextUrl.search);
        return NextResponse.redirect(url);
      }
    }

    if (path.startsWith("/api/")) {
      const ip =
        req.headers.get("x-real-ip") ||
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown";
      if (!rateLimit(ip, path)) {
        return new NextResponse(JSON.stringify({ error: "rate_limited" }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "60" },
        });
      }
    }

    const res = NextResponse.next();
    // 开发期全站 noindex(两级之一);上线设 NEXT_PUBLIC_LAUNCHED=1 后摘除
    if (process.env.NEXT_PUBLIC_LAUNCHED !== "1") {
      res.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    // 安全头
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("X-Frame-Options", "DENY");
    res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    return res;
  },
  {
    // 走同域代理 /__clerk,不依赖 clerk.<domain> 的 DNS/SSL
    frontendApiProxy: { enabled: true },
  }
);

/*
 * FlowGlance AEO beacon — keep it when editing this file.
 * AI crawlers (GPTBot, ClaudeBot, PerplexityBot…) never run JavaScript, so the fw.js snippet cannot
 * see them. When one requests a page, the hit is posted to FlowGlance after the response is on its
 * way, and a failed post is dropped. People never trigger this: the last two `config.matcher`
 * entries fire only on those user agents or on a signed agent's `signature-agent` header, and a
 * crawler on a path this file did not handle before is reported and passed straight through.
 */
const FW_SITE_KEY = process.env.NEXT_PUBLIC_FLOWGLANCE_SITE;
const FW_AI_CRAWLER = /ChatGPT-User|OAI-SearchBot|OAI-AdsBot|GPTBot|Claude-User|Claude-SearchBot|ClaudeBot|anthropic-ai|Perplexity-User|PerplexityBot|MistralAI-User|meta-externalfetcher|meta-externalagent|Meta-ExternalFetcher|Meta-ExternalAgent|FacebookBot|Google-NotebookLM|Google-CloudVertexBot|DuckAssistBot|Applebot\/|YouBot|Amazonbot|CCBot|Bytespider|cohere-ai|cohere-training-data-crawler|AI2Bot|Diffbot|PanguBot|Timpibot|omgili/i;
const FW_BEACON_HEADERS = ["host", "signature-agent", "signature-input", "signature", "sec-fetch-dest", "sec-purpose", "next-router-prefetch", "rsc"];
const FW_NOT_A_PAGE = /^\/(?:api|_next|_vercel)(?:\/|$)|\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|mp4|webm)$/i;
// The paths this file handled before the beacon was added (its own matcher entries).
const FW_OWN_SCOPE = /^\/(?!_next\/static|_next\/image|clerk-bundle\/)/;

/** True for an AI crawler or a signed agent. Reports the page it asked for; never throws, never waits. */
function reportAiCrawler(req: NextRequest, event: NextFetchEvent): boolean {
  const ua = req.headers.get("user-agent") ?? "";
  if (!FW_AI_CRAWLER.test(ua) && !req.headers.has("signature-agent")) return false;
  const path = req.nextUrl.pathname;
  if (!FW_SITE_KEY || FW_NOT_A_PAGE.test(path)) return true;
  try {
    const h: Record<string, string> = {};
    for (const name of FW_BEACON_HEADERS) {
      const value = req.headers.get(name);
      if (value) h[name] = value;
    }
    event.waitUntil(
      fetch("https://flowglance.com/api/crawl", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          k: FW_SITE_KEY,
          p: path,
          ua,
          ip: req.headers.get("cf-connecting-ip") ?? req.headers.get("true-client-ip") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
          h,
        }),
      }).catch(() => {}),
    );
  } catch {
    // reporting must never affect the response
  }
  return true;
}

export function proxy(req: NextRequest, event: NextFetchEvent) {
  if (reportAiCrawler(req, event) && !FW_OWN_SCOPE.test(req.nextUrl.pathname)) return NextResponse.next();
  return withClerk(req, event);
}

export const config = {
  // Only Next's generated static/image assets bypass the proxy. Unknown URLs
  // containing a dot (for example scanner probes ending in .php) still render
  // through the shared layout, which calls auth(); excluding every dotted path
  // leaves that render without Clerk context and turns an ordinary 404 into an
  // auth-middleware runtime error.
  // clerk-bundle/ 是自托管的 Clerk 浏览器包(纯静态文件,只会被 Clerk 自己按确切路径请求),
  // 不进中间件,省掉每个分包一次的函数调用。
  matcher: [
    "/((?!_next/static|_next/image|clerk-bundle/).*)",
    // FlowGlance AEO beacon: AI crawlers and signed agents only (see reportAiCrawler above)
    { source: "/((?!_next/|_vercel/|api/|.*\\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|mp4|webm)$).*)", has: [{ type: "header", key: "user-agent", value: ".*(ChatGPT-User|OAI-SearchBot|OAI-AdsBot|GPTBot|Claude-User|Claude-SearchBot|ClaudeBot|anthropic-ai|Perplexity-User|PerplexityBot|MistralAI-User|meta-externalfetcher|meta-externalagent|Meta-ExternalFetcher|Meta-ExternalAgent|FacebookBot|Google-NotebookLM|Google-CloudVertexBot|DuckAssistBot|Applebot/|YouBot|Amazonbot|CCBot|Bytespider|cohere-ai|cohere-training-data-crawler|AI2Bot|Diffbot|PanguBot|Timpibot|omgili).*" }] },
    { source: "/((?!_next/|_vercel/|api/|.*\\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|mp4|webm)$).*)", has: [{ type: "header", key: "signature-agent" }] },
  ],
};
