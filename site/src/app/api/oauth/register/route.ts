import { NextRequest } from "next/server";
import { captureError } from "@/lib/errors";
import { registerClient, validRedirectUri } from "@/lib/connector/oauth";
import { json, preflight } from "@/lib/connector/http";

/**
 * 动态客户端注册(RFC 7591)。ChatGPT、Claude 这类应用第一次连上来时自己来登记回跳地址,拿一个 client_id。
 * 公开接口(规范如此),所以:只登记公开客户端(不发 secret)、回跳地址逐个校验、数量和长度都封顶;
 * 每 IP 的频率在 proxy.ts 里限。登记本身不给任何权限 —— 权限来自会员本人在同意页上点的那一下。
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as { redirect_uris?: unknown; client_name?: unknown } | null;
    const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris : [];
    if (!uris.length || uris.length > 10 || !uris.every(validRedirectUri)) {
      return json(
        { error: "invalid_redirect_uri", error_description: "redirect_uris must be 1-10 URLs: https, http on localhost, or an app's own scheme." },
        400
      );
    }
    const client = await registerClient({ clientName: body?.client_name, redirectUris: uris as string[] });
    return json(
      {
        client_id: client.clientId,
        client_id_issued_at: client.issuedAt,
        ...(client.clientName ? { client_name: client.clientName } : {}),
        redirect_uris: client.redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201
    );
  } catch (e) {
    await captureError(e, { route: "/api/oauth/register", side: "server" });
    return json({ error: "server_error" }, 500);
  }
}

export function OPTIONS() {
  return preflight();
}
