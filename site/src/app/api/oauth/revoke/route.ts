import { NextRequest } from "next/server";
import { captureError } from "@/lib/errors";
import { revokeByToken } from "@/lib/connector/oauth";
import { json, preflight, readParams } from "@/lib/connector/http";

/** 撤销(RFC 7009):对方应用在会员断开连接时调用。不认识的令牌也回 200(规范要求,不泄露令牌是否存在)。 */
export async function POST(req: NextRequest) {
  try {
    const p = await readParams(req);
    await revokeByToken(p.token);
    return json({}, 200);
  } catch (e) {
    await captureError(e, { route: "/api/oauth/revoke", side: "server" });
    return json({ error: "server_error" }, 500);
  }
}

export function OPTIONS() {
  return preflight();
}
