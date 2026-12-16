import { NextRequest } from "next/server";
import { captureError } from "@/lib/errors";
import { exchangeCode, refreshTokens } from "@/lib/connector/oauth";
import { json, preflight, readParams } from "@/lib/connector/http";

/** 令牌接口:授权码换令牌(带 PKCE 校验)、刷新令牌换新一对。 */
export async function POST(req: NextRequest) {
  try {
    const p = await readParams(req);
    const res =
      p.grant_type === "authorization_code"
        ? await exchangeCode({
            code: p.code,
            clientId: p.client_id,
            redirectUri: p.redirect_uri,
            codeVerifier: p.code_verifier,
            resource: p.resource,
            origin: req.nextUrl.origin,
          })
        : p.grant_type === "refresh_token"
          ? await refreshTokens({ refreshToken: p.refresh_token, clientId: p.client_id })
          : ({ error: "unsupported_grant_type", error_description: "Use authorization_code or refresh_token." } as const);
    return json(res, "error" in res ? 400 : 200, { Pragma: "no-cache" });
  } catch (e) {
    await captureError(e, { route: "/api/oauth/token", side: "server" });
    return json({ error: "server_error" }, 500);
  }
}

export function OPTIONS() {
  return preflight();
}
