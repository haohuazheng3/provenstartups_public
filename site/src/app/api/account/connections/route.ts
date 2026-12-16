import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { captureError } from "@/lib/errors";
import { listConnections, revokeConnection } from "@/lib/connector/oauth";

/** 账户页"已连接的应用":列出、断开。断开 = 撤销这个账号发给那个应用的全部令牌,对方下次调用就得重新授权。 */
export async function GET() {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ error: "auth_required" }, { status: 401 });
    return NextResponse.json({ connections: await listConnections(userId) });
  } catch (e) {
    await captureError(e, { route: "/api/account/connections:get", side: "server" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "bad_origin" }, { status: 403 });
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ error: "auth_required" }, { status: 401 });
    const body = (await req.json().catch(() => null)) as { clientId?: unknown } | null;
    if (typeof body?.clientId !== "string" || !body.clientId || body.clientId.length > 200) {
      return NextResponse.json({ error: "bad_request" }, { status: 400 });
    }
    await revokeConnection(userId, body.clientId);
    return NextResponse.json({ ok: true, connections: await listConnections(userId) });
  } catch (e) {
    await captureError(e, { route: "/api/account/connections:delete", side: "server" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
