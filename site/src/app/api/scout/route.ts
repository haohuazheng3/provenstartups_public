import crypto from "crypto";
import { NextRequest, NextResponse, after } from "next/server";
import { getViewer, planOf } from "@/lib/viewer";
import { captureError } from "@/lib/errors";
import { PLANS, SCOUT_MODELS, isScoutModelId, type ScoutModelId } from "@/lib/plans";
import { AiError, aiConfigured, respondStream } from "@/lib/ai/openai";
import { quotaSnapshot, reserve, settle } from "@/lib/ai/usage";
import {
  SCOUT_MESSAGE_MAX,
  SCOUT_RUN,
  buildScoutContext,
  citedSlugs,
  isConversationId,
  loadHistory,
  recentConversations,
  saveExchange,
  sourcesFor,
} from "@/lib/ai/scout";

// Galaxy 深度推理一条可能要一两分钟;流式输出期间函数一直活着
export const maxDuration = 300;

function planPayload(viewer: Awaited<ReturnType<typeof getViewer>>) {
  const plan = planOf(viewer);
  return plan ? { id: plan.id, name: plan.name, solarPerWeek: plan.solarPerWeek, galaxyPerWeek: plan.galaxyPerWeek } : null;
}

/**
 * GET /api/scout            → 身份、档位、本周余量、最近的对话(悬浮条展开时拉一次)
 * GET /api/scout?c=<id>     → 再加上这段对话的消息
 */
export async function GET(req: NextRequest) {
  try {
    const viewer = await getViewer();
    const plan = planOf(viewer);
    if (viewer.level !== "member" || !plan || !viewer.clerkUserId) {
      return NextResponse.json({ level: viewer.level, plan: null, plans: publicPlans() });
    }
    const c = req.nextUrl.searchParams.get("c");
    const [quota, conversations, history] = await Promise.all([
      quotaSnapshot(viewer.clerkUserId, plan),
      recentConversations(viewer.clerkUserId),
      isConversationId(c) ? loadHistory(viewer.clerkUserId, c) : Promise.resolve([]),
    ]);
    const sources = await sourcesFor(history.flatMap((m) => (m.role === "assistant" ? citedSlugs(m.content) : [])));
    return NextResponse.json({
      level: viewer.level,
      plan: planPayload(viewer),
      plans: publicPlans(),
      quota: { solar: quota.solar, galaxy: quota.galaxy },
      conversations,
      messages: history.map((m) => ({ id: m.id, role: m.role, content: m.content, model: m.model })),
      sources,
    });
  } catch (e) {
    await captureError(e, { route: "/api/scout:get", side: "server" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}

/** 悬浮条里"哪一档有多少次"的说明用(不含价格 ID 之类的内部字段) */
function publicPlans() {
  return Object.values(PLANS).map((p) => ({
    id: p.id,
    name: p.name,
    price: p.priceMonthly,
    solarPerWeek: p.solarPerWeek,
    galaxyPerWeek: p.galaxyPerWeek,
  }));
}

/**
 * POST /api/scout { message, model: "solar" | "galaxy", conversation? }
 * 返回一行一个 JSON 的流:
 *   {"t":"start","conversation":"…","model":"solar"}
 *   {"t":"status","v":"…"}            检索中 / 思考中
 *   {"t":"sources","v":[{slug,name,amount}]}   这一轮给模型看的项目(前端把 [[slug]] 渲染成链接)
 *   {"t":"d","v":"…"}                 正文增量
 *   {"t":"done","quota":{…},"incomplete":false}
 *   {"t":"error","v":"…"}             这一条没算次数
 * 每发一条算一次(本周配额,按档位);失败不计次。客户端中途断开,回答照样生成完并存进对话。
 */
export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "bad_origin" }, { status: 403 });

    const viewer = await getViewer();
    if (!viewer.clerkUserId) return NextResponse.json({ error: "auth_required" }, { status: 401 });
    const plan = planOf(viewer);
    if (viewer.level !== "member" || !plan) return NextResponse.json({ error: "members_only" }, { status: 402 });

    const body = (await req.json().catch(() => null)) as { message?: unknown; model?: unknown; conversation?: unknown } | null;
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (message.length < 2 || message.length > SCOUT_MESSAGE_MAX) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const modelId: ScoutModelId = isScoutModelId(body?.model) ? body.model : "solar";
    const conversationId = isConversationId(body?.conversation) ? body.conversation : crypto.randomBytes(12).toString("base64url");
    if (!aiConfigured()) return NextResponse.json({ error: "unavailable" }, { status: 503 });

    const userId = viewer.clerkUserId;
    const run = SCOUT_RUN[modelId];
    const r = await reserve(userId, plan, modelId, run.model, { conversation: conversationId });
    if (!r.ok) {
      if (r.reason === "budget") return NextResponse.json({ error: "busy" }, { status: 503 });
      return NextResponse.json({ error: "quota", quota: r.quota, plan: plan.id, model: modelId }, { status: 429 });
    }

    const encoder = new TextEncoder();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    let open = true;
    // 先建流(start 在构造时同步执行,controller 立刻可用),再开工 —— 反过来的话第一条消息会推到一个还不存在的 controller 上
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
      cancel() {
        open = false;
      },
    });
    const send = (obj: unknown) => {
      if (!open) return;
      try {
        controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      } catch {
        open = false; // 客户端走了:不再推,但继续生成、照常存档
      }
    };

    const work = (async () => {
      let costMicros = 0;
      try {
        send({ t: "start", conversation: conversationId, model: modelId });
        send({ t: "status", v: "Searching the library…" });
        const history = await loadHistory(userId, conversationId, 12);
        const ctx = await buildScoutContext(message, history, modelId);
        costMicros += ctx.queryCostMicros;
        send({ t: "sources", v: ctx.sources });
        send({ t: "status", v: `Reading ${ctx.sources.length} breakdowns with ${SCOUT_MODELS[modelId].name}…` });

        let text = "";
        let usage = { input: 0, cached: 0, output: 0 };
        let ms = 0;
        let incomplete = false;
        for await (const ev of respondStream({
          model: run.model,
          instructions: ctx.instructions,
          input: ctx.input,
          effort: run.effort,
          maxOutputTokens: run.maxOutputTokens,
        })) {
          if (ev.type === "delta") {
            send({ t: "d", v: ev.text });
          } else {
            text = ev.text;
            usage = ev.usage;
            costMicros += ev.costMicros;
            ms = ev.ms;
            incomplete = ev.incomplete;
          }
        }
        if (!text.trim()) throw new AiError("empty answer", 502);

        await saveExchange({ clerkUserId: userId, conversationId, question: message, answer: text, model: modelId, slugs: ctx.slugs, usageId: r.id });
        await settle(r.id, {
          status: "done",
          tokensIn: usage.input,
          tokensCached: usage.cached,
          tokensOut: usage.output,
          costMicros,
          ms,
          meta: { conversation: conversationId, matched: ctx.matched, incomplete },
        });
        const quota = await quotaSnapshot(userId, plan);
        send({ t: "done", quota: { solar: quota.solar, galaxy: quota.galaxy }, incomplete });
      } catch (e) {
        // 失败不计次;已经花掉的检索小钱照样记账(costMicros),月度花费上限才算得准
        await settle(r.id, { status: "failed", costMicros, meta: { conversation: conversationId, error: e instanceof Error ? e.message.slice(0, 200) : "unknown" } }).catch(() => {});
        await captureError(e, { route: "/api/scout", side: "server", extra: { model: modelId } });
        send({ t: "error", v: e instanceof AiError && e.status === 429 ? "busy" : "failed" });
      } finally {
        if (open) {
          try {
            controller.close();
          } catch {
            /* 已经关了 */
          }
        }
      }
    })();
    // 响应流结束或客户端断开之后,函数继续活到生成完成(回答要存档、用量要结算)
    after(work);

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (e) {
    await captureError(e, { route: "/api/scout:post", side: "server" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
