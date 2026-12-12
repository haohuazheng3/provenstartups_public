import { NextRequest } from "next/server";
import { OFFLINE_SCOPE, SCOPE, endpoints } from "@/lib/connector/oauth";
import { json, preflight } from "@/lib/connector/http";

/**
 * 连接器的发现文档。对方的 AI 应用拿到 /api/mcp 的 401 之后按这两份文档找到授权入口:
 *   /.well-known/oauth-protected-resource[/api/mcp]   RFC 9728:这个资源由哪个授权服务器保护
 *   /.well-known/oauth-authorization-server[/…]       RFC 8414:授权、换令牌、登记客户端各在哪
 *   /.well-known/openid-configuration[/…]             只会按 OIDC 路径找的客户端,给同一份
 * 带不带路径后缀都答(不同客户端拼法不一样)。public/ 下没有 .well-known 目录,不冲突。
 */
const CACHE = { "Cache-Control": "public, max-age=3600" };

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const e = endpoints(req.nextUrl.origin);

  if (path[0] === "oauth-protected-resource") {
    return json(
      {
        resource: e.resource,
        authorization_servers: [e.issuer],
        scopes_supported: [SCOPE],
        bearer_methods_supported: ["header"],
        resource_name: "ProvenStartups library",
        resource_documentation: `${e.issuer}/account#connect`,
      },
      200,
      CACHE
    );
  }

  if (path[0] === "oauth-authorization-server" || path[0] === "openid-configuration") {
    return json(
      {
        issuer: e.issuer,
        authorization_endpoint: e.authorize,
        token_endpoint: e.token,
        // 两种登记方式都开:客户端元数据文档(MCP 2026-07-28 的首选)和动态注册(已弃用,老客户端还在用)
        client_id_metadata_document_supported: true,
        registration_endpoint: e.register,
        revocation_endpoint: e.revoke,
        // offline_access 只列在这里、不列在资源元数据里(规范如此):对方看到它才会来要刷新令牌
        scopes_supported: [SCOPE, OFFLINE_SCOPE],
        response_types_supported: ["code"],
        response_modes_supported: ["query"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"],
        revocation_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
        // RFC 9207:每个授权回跳都带 iss(值就是上面的 issuer)
        authorization_response_iss_parameter_supported: true,
        service_documentation: `${e.issuer}/account#connect`,
      },
      200,
      CACHE
    );
  }

  return json({ error: "not_found" }, 404);
}

export function OPTIONS() {
  return preflight();
}
