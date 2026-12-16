import { NextRequest, NextResponse } from "next/server";
import { captureError } from "@/lib/errors";
import { SCOPE, endpoints, verifyAccessToken } from "@/lib/connector/oauth";
import { planForUser } from "@/lib/connector/access";
import { eraOf, handleLegacy, handleModern, type RpcRequest } from "@/lib/connector/mcp";
import { CORS, json, preflight } from "@/lib/connector/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * 连接器入口(MCP,Streamable HTTP,无状态)。会员在自己的 ChatGPT / Claude 里填的就是这个地址。
 * 没带令牌或令牌失效 → 401 + WWW-Authenticate 指向资源元数据,对方的 AI 应用据此发起 OAuth(见 lib/connector/oauth.ts)。
 * 工具和协议细节在 lib/connector/mcp.ts。
 */
function unauthorized(origin: string, hadToken: boolean): Response {
  const e = endpoints(origin);
  const challenge =
    `Bearer realm="ProvenStartups", ` +
    (hadToken ? `error="invalid_token", error_description="The access token is invalid or has expired", ` : "") +
    `resource_metadata="${e.resourceMetadata}", scope="${SCOPE}"`;
  return json(
    {
      error: hadToken ? "invalid_token" : "unauthorized",
      error_description: "Connect this server from your AI app's connector settings and sign in with your ProvenStartups account.",
    },
    401,
    { "WWW-Authenticate": challenge }
  );
}

/**
 * 规范要求校验 Origin。这个接口靠 Bearer 令牌、不靠 Cookie,别的网站的页面调过来也拿不到谁的权限,
 * 所以浏览器里跑的客户端(https 网页、本机调试器)照放;只挡来路写得不像样的(null、file、明文 http 的外站)。
 */
function originAllowed(req: NextRequest): boolean {
  const o = req.headers.get("origin");
  if (!o || o === req.nextUrl.origin) return true;
  try {
    const u = new URL(o);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

async function authenticate(req: NextRequest) {
  const raw = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!raw) return { who: null, hadToken: false };
  return { who: await verifyAccessToken(raw), hadToken: true };
}

export async function POST(req: NextRequest) {
  try {
    if (!originAllowed(req)) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Origin not allowed" } }, 403);
    const { who, hadToken } = await authenticate(req);
    if (!who) return unauthorized(req.nextUrl.origin, hadToken);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
    }
    const ctx = { clerkUserId: who.clerkUserId, plan: await planForUser(who.clerkUserId) };
    const version = req.headers.get("mcp-protocol-version")?.trim() || null;
    const accepted = () => new Response(null, { status: 202, headers: CORS });

    // 一次发一组消息只有 2025-03-26 及更早的协议允许(那时很多客户端也不带版本头)
    if (Array.isArray(body)) {
      const batchOk = !version || version === "2025-03-26" || version === "2024-11-05";
      if (!batchOk || !body.length || body.length > 20) {
        return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: send one JSON-RPC message per POST" } }, 400);
      }
      const out = [];
      for (const m of body) {
        const r = await handleLegacy(m as RpcRequest, ctx);
        if (r) out.push(r);
      }
      return out.length ? json(out) : accepted();
    }

    if (eraOf(body, version) === "modern") {
      const out = await handleModern(body as RpcRequest, ctx, {
        version,
        method: req.headers.get("mcp-method"),
        name: req.headers.get("mcp-name"),
      });
      return out ? json(out.body, out.status) : accepted();
    }
    const res = await handleLegacy(body as RpcRequest, ctx);
    return res ? json(res) : accepted();
  } catch (e) {
    await captureError(e, { route: "/api/mcp", side: "server" });
    return json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal error" } }, 500);
  }
}

/**
 * GET:这个服务端不开 SSE 长连接。带了有效令牌的回 405(规范允许);没带的照样回 401,好让客户端发现授权方式;
 * 有人把地址直接贴进浏览器时,送去账户页的接入说明。
 */
export async function GET(req: NextRequest) {
  if ((req.headers.get("accept") ?? "").includes("text/html")) {
    return NextResponse.redirect(new URL("/account#connect", req.url), 302);
  }
  try {
    const { who, hadToken } = await authenticate(req);
    if (!who) return unauthorized(req.nextUrl.origin, hadToken);
  } catch (e) {
    await captureError(e, { route: "/api/mcp:get", side: "server" });
  }
  return json({ error: "method_not_allowed", error_description: "This server answers JSON-RPC over POST and does not open an event stream." }, 405, { Allow: "POST, OPTIONS" });
}

/** 无状态,没有会话可删 */
export function DELETE() {
  return json({ error: "method_not_allowed" }, 405, { Allow: "POST, OPTIONS" });
}

export function OPTIONS() {
  return preflight();
}
