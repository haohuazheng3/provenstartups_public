/**
 * OpenAI Responses API 的薄封装(站内 AI 定用 GPT,站长 2026-12-11 定)。不引 SDK:只用到一个端点。
 *
 * 密钥:Vercel 共享变量 `provenstartups_gpt_api`(关联到本项目后以同名环境变量出现),只在部署环境里读。
 * 价目(2026-12-11 读自 developers.openai.com/api/docs/pricing,标准档,美元 / 百万 token),调价改 PRICE。
 *
 * 缓存:GPT-5.6 以后默认自动写缓存,而且**写入要加价 25%**(30 分钟档)。我们每一问的上下文都是现检索的,
 * 下一问几乎不会命中同一段前缀,所以统一用 `prompt_cache_options.mode = "explicit"` 且不放断点 —— 不写缓存、不付加价。
 * (实测 2026-12-11:Galaxy 一问 $0.257 里有 $0.036 是这笔加价。)
 */

export type AiModel = "gpt-6-luna" | "gpt-6.2-sol" | "gpt-6.2-astra";
export type Effort = "none" | "low" | "medium" | "high";

const PRICE: Record<AiModel, { input: number; cached: number; output: number }> = {
  "gpt-6-luna": { input: 0.1, cached: 0.01, output: 0.5 },
  "gpt-6.2-sol": { input: 2, cached: 0.1, output: 10 },
  "gpt-6.2-astra": { input: 8, cached: 0.4, output: 40 },
};

export type AiUsage = {
  input: number;
  cached: number;
  cacheWrite30m: number;
  cacheWrite12h: number;
  output: number;
  reasoning: number;
};

export type JsonSchema = { name: string; schema: Record<string, unknown> };
export type InputItem = { role: "user" | "assistant" | "developer"; content: string };

export class AiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = "AiError";
    this.status = status;
  }
}

export function aiConfigured(): boolean {
  return !!apiKey();
}

function apiKey(): string {
  return process.env.provenstartups_gpt_api || process.env.OPENAI_API_KEY || "";
}

type RawUsage = {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: {
    cached_tokens?: number;
    cache_write_tokens?: number;
    cache_write_tokens_details?: { ttl_30m_tokens?: number; ttl_12h_tokens?: number };
  };
  output_tokens_details?: { reasoning_tokens?: number };
};

function readUsage(u: RawUsage | null | undefined): AiUsage {
  const d = u?.input_tokens_details;
  const w = d?.cache_write_tokens_details;
  const w30 = w?.ttl_30m_tokens ?? (w ? 0 : d?.cache_write_tokens ?? 0);
  return {
    input: u?.input_tokens ?? 0,
    cached: d?.cached_tokens ?? 0,
    cacheWrite30m: w30,
    cacheWrite12h: w?.ttl_12h_tokens ?? 0,
    output: u?.output_tokens ?? 0,
    reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
  };
}

/** 这一次调用花了多少:百万分之一美元(整数,存 ai_usage.cost_micros) */
export function costMicros(model: AiModel, u: AiUsage): number {
  const p = PRICE[model];
  const plain = Math.max(0, u.input - u.cached - u.cacheWrite30m - u.cacheWrite12h);
  return Math.round(
    plain * p.input +
      u.cached * p.cached +
      u.cacheWrite30m * p.input * 1.25 +
      u.cacheWrite12h * p.input * 2.5 +
      u.output * p.output
  );
}

type RequestOpts = {
  model: AiModel;
  instructions: string;
  input: string | InputItem[];
  effort: Effort;
  maxOutputTokens: number;
  schema?: JsonSchema;
  signal?: AbortSignal;
  timeoutMs?: number;
};

function bodyFor(o: RequestOpts, stream: boolean) {
  return JSON.stringify({
    model: o.model,
    instructions: o.instructions,
    input: o.input,
    reasoning: { effort: o.effort },
    max_output_tokens: o.maxOutputTokens,
    store: false,
    prompt_cache_options: { mode: "explicit" },
    ...(o.schema ? { text: { format: { type: "json_schema", name: o.schema.name, schema: o.schema.schema, strict: true } } } : {}),
    ...(stream ? { stream: true } : {}),
  });
}

async function post(o: RequestOpts, stream: boolean): Promise<Response> {
  const key = apiKey();
  if (!key) throw new AiError("AI is not configured", 503);
  const timeout = AbortSignal.timeout(o.timeoutMs ?? 120_000);
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: bodyFor(o, stream),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message = text.slice(0, 300);
    try {
      message = (JSON.parse(text) as { error?: { message?: string } }).error?.message?.slice(0, 300) ?? message;
    } catch {
      /* 不是 JSON 就用原文 */
    }
    throw new AiError(`OpenAI ${res.status}: ${message}`, res.status === 429 ? 429 : 502);
  }
  return res;
}

type RawResponse = {
  status?: string;
  incomplete_details?: { reason?: string } | null;
  usage?: RawUsage;
  output?: { type?: string; content?: { type?: string; text?: string }[] }[];
};

function textOf(r: RawResponse): string {
  return (r.output ?? [])
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === "output_text" && typeof c.text === "string")
    .map((c) => c.text)
    .join("");
}

export type AiResult<T> = { data: T; usage: AiUsage; costMicros: number; ms: number };

/** 一次性调用,按 JSON Schema 取结构化结果(问题理解、挑选理由这类小活,用 luna) */
export async function respondJson<T>(o: RequestOpts & { schema: JsonSchema }): Promise<AiResult<T>> {
  const t0 = Date.now();
  const res = await post(o, false);
  const raw = (await res.json()) as RawResponse;
  const usage = readUsage(raw.usage);
  const text = textOf(raw);
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    throw new AiError(`model returned no JSON (status ${raw.status ?? "?"}, ${raw.incomplete_details?.reason ?? "no reason"})`, 502);
  }
  return { data, usage, costMicros: costMicros(o.model, usage), ms: Date.now() - t0 };
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; text: string; usage: AiUsage; costMicros: number; ms: number; incomplete: boolean };

/**
 * 流式调用(Scout 的回答)。SSE:每个事件一段 `data: {json}`,JSON 里的 type 是事件名;
 * 正文增量是 response.output_text.delta 的 delta 字段,用量在收尾事件(completed / incomplete)的 response.usage 里。
 */
export async function* respondStream(o: RequestOpts): AsyncGenerator<StreamEvent> {
  const t0 = Date.now();
  const res = await post({ ...o, timeoutMs: o.timeoutMs ?? 280_000 }, true);
  if (!res.body) throw new AiError("OpenAI returned no stream", 502);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let text = "";
  let final: RawResponse | null = null;

  const handle = (block: string): StreamEvent | null => {
    const data = block
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return null;
    let ev: { type?: string; delta?: string; response?: RawResponse; message?: string; error?: { message?: string } };
    try {
      ev = JSON.parse(data);
    } catch {
      return null;
    }
    if (ev.type === "response.output_text.delta" && typeof ev.delta === "string") {
      text += ev.delta;
      return { type: "delta", text: ev.delta };
    }
    if (ev.type === "response.completed" || ev.type === "response.incomplete") {
      final = ev.response ?? {};
      return null;
    }
    if (ev.type === "response.failed" || ev.type === "error") {
      const r = ev.response as (RawResponse & { error?: { message?: string } }) | undefined;
      throw new AiError(`OpenAI stream failed: ${(ev.message ?? ev.error?.message ?? r?.error?.message ?? "unknown").slice(0, 300)}`, 502);
    }
    return null;
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const out = handle(block);
      if (out) yield out;
    }
  }
  if (buf.trim()) {
    const out = handle(buf);
    if (out) yield out;
  }
  const fin = final as RawResponse | null;
  if (!fin) throw new AiError("OpenAI stream ended without a final event", 502);
  const usage = readUsage(fin.usage);
  yield {
    type: "done",
    text: text || textOf(fin),
    usage,
    costMicros: costMicros(o.model, usage),
    ms: Date.now() - t0,
    incomplete: fin.status === "incomplete",
  };
}
