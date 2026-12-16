import { NextRequest, NextResponse } from "next/server";
import { getViewer, planOf } from "@/lib/viewer";
import { captureError } from "@/lib/errors";
import { aiConfigured } from "@/lib/ai/openai";
import { ASK_MAX, ASK_MIN, runAsk } from "@/lib/ai/ask";
import { quotaSnapshot, reserve, settle } from "@/lib/ai/usage";

export const maxDuration = 90;

/**
 * 问库:POST { q } → { id, count, near, quota }。结果页是 /projects?ask=<id>。
 * 会员才能用;每天次数按档位(lib/plans.ts),失败不计次。
 */
export async function POST(req: NextRequest) {
  let reservation: number | null = null;
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "bad_origin" }, { status: 403 });

    const viewer = await getViewer();
    if (!viewer.clerkUserId) return NextResponse.json({ error: "auth_required" }, { status: 401 });
    const plan = planOf(viewer);
    if (viewer.level !== "member" || !plan) return NextResponse.json({ error: "members_only" }, { status: 402 });

    const body = (await req.json().catch(() => null)) as { q?: unknown } | null;
    const q = typeof body?.q === "string" ? body.q.replace(/\s+/g, " ").trim() : "";
    if (q.length < ASK_MIN || q.length > ASK_MAX) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    if (!aiConfigured()) return NextResponse.json({ error: "unavailable" }, { status: 503 });

    const r = await reserve(viewer.clerkUserId, plan, "ask", "gpt-6-luna", { q });
    if (!r.ok) {
      if (r.reason === "budget") return NextResponse.json({ error: "busy" }, { status: 503 });
      return NextResponse.json({ error: "quota", quota: r.quota, plan: plan.id }, { status: 429 });
    }
    reservation = r.id;

    const run = await runAsk(q);
    await settle(r.id, {
      status: "done",
      tokensIn: run.tokensIn,
      tokensOut: run.tokensOut,
      costMicros: run.costMicros,
      ms: run.ms,
      meta: run.result,
    });
    reservation = null;
    const quota = await quotaSnapshot(viewer.clerkUserId, plan);
    return NextResponse.json({ id: r.publicId, count: run.result.slugs.length, near: run.result.near.length, quota: quota.ask });
  } catch (e) {
    if (reservation != null) await settle(reservation, { status: "failed" }).catch(() => {});
    await captureError(e, { route: "/api/ask", side: "server" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
