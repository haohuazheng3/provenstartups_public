/**
 * 连接器各个接口共用的 HTTP 小工具。
 * 这些接口用的是 Bearer 令牌、不带 Cookie,所以 CORS 可以全开(浏览器里跑的 MCP 调试器、网页版客户端要用)。
 */
export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  // 末尾的 * 兜住 Mcp-Param-* 这类名字不固定的头;Authorization 不在 * 的范围内,必须点名
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID, *",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS, ...headers },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

/** 令牌、撤销接口的入参:表单编码(规范要求)或 JSON(有的客户端这么发)都收;Basic 头里的 client_id 也认 */
export async function readParams(req: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const body = (await req.json()) as Record<string, unknown>;
      for (const [k, v] of Object.entries(body ?? {})) if (typeof v === "string") out[k] = v;
    } else {
      for (const [k, v] of new URLSearchParams(await req.text())) out[k] = v;
    }
  } catch {
    /* 空的或坏的 body:按缺参数处理 */
  }
  const basic = req.headers.get("authorization")?.match(/^Basic\s+(.+)$/i)?.[1];
  if (basic && !out.client_id) {
    try {
      const id = Buffer.from(basic, "base64").toString("utf8").split(":")[0];
      if (id) out.client_id = decodeURIComponent(id);
    } catch {
      /* 忽略 */
    }
  }
  return out;
}
