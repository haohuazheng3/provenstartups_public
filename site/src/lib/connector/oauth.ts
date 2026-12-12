/**
 * 连接器的 OAuth 2.1 授权服务器(2026-12-11)。会员把自己的 ChatGPT / Claude 连到库上时走这里:
 * 对方的 AI 应用报上自己是谁 → 会员在本站登录并点同意 → 换成访问令牌 → 带着令牌调 /api/mcp。
 *
 * - 应用"报上自己是谁"有两种(MCP 2026-07-28 的优先顺序):
 *   ① 客户端元数据文档(CIMD):client_id 就是一个 https 网址,我们去那里取它的名字和回跳地址。
 *      Claude、ChatGPT 现在都优先用这种(claude.ai/oauth/mcp-oauth-client-metadata、chatgpt.com/oauth/client.json)。
 *   ② 动态注册(RFC 7591,/api/oauth/register):老办法,规范已标记弃用但还会用一年以上,照收。
 * - 只有公开客户端(没有 client secret),靠 PKCE S256 防授权码被截走;授权码 10 分钟有效、只能用一次。
 *   文档里声明 private_key_jwt 的应用(ChatGPT)也按公开客户端 + PKCE 处理:我们的元数据只列了 none。
 * - 每个授权回跳都带 iss(RFC 9207),值和元数据里的 issuer 逐字相同;对方据此确认回跳来自本站。
 * - 令牌只存 SHA-256 哈希,库里拿不到原文。访问令牌 1 小时,刷新令牌 90 天(每次刷新顺延)。
 * - 刷新时换一对新令牌;旧的刷新令牌留 2 分钟宽限(对方网络抖动重试时不至于把会员踢下线)。
 * - 令牌只代表"这个账号",不代表"有权限":每次调用都现查会员档位(lib/connector/access.ts),
 *   会员到期或降到 Light,令牌还在也查不了库。
 */
import crypto from "crypto";
import net from "net";
import { lookup } from "dns/promises";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db, oauthClients, oauthCodes, oauthTokens } from "@/db";

export const SCOPE = "library:read";
/** 对方想要刷新令牌时会请求这个标准 scope。我们本来就发刷新令牌,这里只是如实写进授予的 scope */
export const OFFLINE_SCOPE = "offline_access";

/** 请求的 scope → 实际授予的:永远有读库,要了 offline_access 就带上,别的一概不认 */
export function grantedScope(requested: string | null | undefined): string {
  const asked = (requested ?? "").split(/\s+/);
  return asked.includes(OFFLINE_SCOPE) ? `${SCOPE} ${OFFLINE_SCOPE}` : SCOPE;
}
const CODE_TTL_MS = 10 * 60 * 1000;
export const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const REFRESH_GRACE_MS = 2 * 60 * 1000;

export const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const token = (prefix: string) => `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;

/** 连接器对外的几个地址(按请求的源站算,本地、预览、正式环境各自自洽) */
export function endpoints(origin: string) {
  return {
    issuer: origin,
    resource: `${origin}/api/mcp`,
    resourceMetadata: `${origin}/.well-known/oauth-protected-resource/api/mcp`,
    authorize: `${origin}/oauth/authorize`,
    token: `${origin}/api/oauth/token`,
    register: `${origin}/api/oauth/register`,
    revoke: `${origin}/api/oauth/revoke`,
  };
}

/**
 * 服务端组件里拿不到 req.nextUrl,从请求头还原源站。必须和路由里的 req.nextUrl.origin 逐字相同
 * (issuer、iss、资源地址都从它来,对方按字符串比较)。
 */
export function originFromHeaders(h: { get(name: string): string | null }): string {
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const proto = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim() || (local ? "http" : "https");
  return `${proto}://${host}`;
}

/** RFC 8707:对方声明令牌要拿去访问哪个资源。只认本站的 MCP 地址(末尾斜杠不计较;只给了源站也算) */
export function resourceOk(resource: string | null | undefined, origin: string): boolean {
  if (!resource) return true;
  try {
    const u = new URL(resource);
    const path = u.pathname.replace(/\/+$/, "");
    return u.origin === origin && (path === "/api/mcp" || path === "");
  } catch {
    return false;
  }
}

/**
 * 回跳地址只收三种:https;本机回环上的 http(桌面应用、命令行工具在本机起的临时端口);
 * 应用自己的私有协议(cursor:// 之类)。浏览器里能执行或读本地文件的协议一律不收。
 */
export function validRedirectUri(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500 || /[\s<>"]/.test(uri)) return false;
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return !!u.hostname;
  if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  return !["javascript:", "data:", "vbscript:", "file:", "blob:", "about:", "ftp:", "ws:", "wss:", "mailto:", "tel:", "sms:"].includes(u.protocol);
}

/** 回环地址按 RFC 8252 不比端口(本机应用每次起的端口不一样);其余必须逐字相同 */
export function redirectMatches(registered: string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  try {
    const r = new URL(requested);
    if (r.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(r.hostname)) return false;
    return registered.some((x) => {
      const u = new URL(x);
      return u.protocol === "http:" && u.hostname === r.hostname && u.pathname === r.pathname && u.search === r.search;
    });
  } catch {
    return false;
  }
}

export type OAuthClient = { clientId: string; clientName: string | null; redirectUris: string[] };

export async function registerClient(input: { clientName?: unknown; redirectUris: string[] }): Promise<OAuthClient & { issuedAt: number }> {
  const clientId = `psc_${crypto.randomBytes(18).toString("base64url")}`;
  const clientName = cleanName(input.clientName);
  await db.insert(oauthClients).values({ clientId, clientName, redirectUris: input.redirectUris });
  return { clientId, clientName, redirectUris: input.redirectUris, issuedAt: Math.floor(Date.now() / 1000) };
}

// ───────── 客户端元数据文档(CIMD) ─────────
const CIMD_TTL_MS = 24 * 60 * 60 * 1000;
const CIMD_MAX_BYTES = 64 * 1024;

/**
 * client_id 是不是一个可以去取文档的网址。只收规规矩矩的公网 https 地址:
 * 有路径、默认端口、没有账号密码和 # 片段、不是 IP 或本机名;写法必须已经是规范形式(含 ./.. 的不收)。
 */
export function cimdUrl(clientId: string): URL | null {
  if (!clientId.startsWith("https://") || clientId.length > 300) return null;
  let u: URL;
  try {
    u = new URL(clientId);
  } catch {
    return null;
  }
  if (u.href !== clientId || u.username || u.password || u.hash || u.port) return null;
  if (u.pathname === "/" || u.pathname === "") return null;
  const h = u.hostname;
  if (!h.includes(".") || h.startsWith("[") || /^[\d.]+$/.test(h)) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(h)) return null;
  return u;
}

/** 内网、回环、链路本地之类的地址:文档不许从这些地方取(防止有人借我们的服务器去探内网) */
function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return net.isIPv4(v.slice(7)) ? privateAddress(v.slice(7)) : true;
  return v === "::" || v === "::1" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith("ff");
}

type ClientDocument = { clientName: string | null; redirectUris: string[] };

/**
 * 取并校验一份客户端元数据文档。"unreachable" = 网络问题(可以先用旧的);"invalid" = 取到了但不合格(旧的也不能用)。
 * 文档里的 client_id 必须和网址逐字相同;回跳地址逐个过 validRedirectUri;声明了 client_secret 的不收。
 */
async function fetchClientDocument(u: URL): Promise<ClientDocument | "unreachable" | "invalid"> {
  let raw: string;
  try {
    const addrs = await lookup(u.hostname, { all: true });
    if (!addrs.length) return "unreachable";
    if (addrs.some((a) => privateAddress(a.address))) return "invalid";
    const res = await fetch(u.href, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      headers: { accept: "application/json", "user-agent": "ProvenStartups-OAuth/1.0 (client metadata fetch)" },
    });
    if (!res.ok) return res.status >= 500 || res.status === 429 ? "unreachable" : "invalid";
    const reader = res.body?.getReader();
    if (!reader) return "invalid";
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > CIMD_MAX_BYTES) {
        await reader.cancel().catch(() => {});
        return "invalid";
      }
      chunks.push(value);
    }
    raw = Buffer.concat(chunks).toString("utf8");
  } catch {
    return "unreachable";
  }
  let doc: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "invalid";
    doc = parsed as Record<string, unknown>;
  } catch {
    return "invalid";
  }
  if (doc.client_id !== u.href) return "invalid";
  if ("client_secret" in doc) return "invalid";
  const method = doc.token_endpoint_auth_method;
  if (typeof method === "string" && method.startsWith("client_secret")) return "invalid";
  const uris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris : [];
  if (!uris.length || uris.length > 20 || !uris.every(validRedirectUri)) return "invalid";
  return { clientName: cleanName(doc.client_name), redirectUris: uris as string[] };
}

function cleanName(v: unknown): string | null {
  return typeof v === "string" && v.trim()
    ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)
    : null;
}

/**
 * 按 client_id 找客户端。动态注册发出去的 ID 是 psc_ 开头,直接查表;
 * 网址形式的 ID 去取它的元数据文档,结果在 oauth_clients 里缓存一天(这类行的 created_at 记的是"上次取到的时间")。
 */
export async function getClient(clientId: unknown): Promise<OAuthClient | null> {
  if (typeof clientId !== "string" || !clientId || clientId.length > 300) return null;
  const [row] = await db
    .select({ clientId: oauthClients.clientId, clientName: oauthClients.clientName, redirectUris: oauthClients.redirectUris, createdAt: oauthClients.createdAt })
    .from(oauthClients)
    .where(eq(oauthClients.clientId, clientId))
    .limit(1);
  const cached: OAuthClient | null = row
    ? { clientId: row.clientId, clientName: row.clientName, redirectUris: Array.isArray(row.redirectUris) ? row.redirectUris : [] }
    : null;
  const u = cimdUrl(clientId);
  if (!u) return clientId.startsWith("psc_") ? cached : null;
  if (cached && row && Date.now() - row.createdAt.getTime() < CIMD_TTL_MS) return cached;
  const doc = await fetchClientDocument(u);
  if (doc === "invalid") return null;
  if (doc === "unreachable") return cached; // 对方的文档一时取不到:有旧的先用旧的,没有就当不认识
  await db
    .insert(oauthClients)
    .values({ clientId, clientName: doc.clientName, redirectUris: doc.redirectUris })
    .onConflictDoUpdate({ target: oauthClients.clientId, set: { clientName: doc.clientName, redirectUris: doc.redirectUris, createdAt: new Date() } });
  return { clientId, clientName: doc.clientName, redirectUris: doc.redirectUris };
}

/** 授权请求的参数(/oauth/authorize 页面和它的表单提交共用一份校验) */
export type AuthorizeParams = {
  clientId: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scope: string | null;
  resource: string | null;
};

export type AuthorizeCheck =
  | { ok: true; params: AuthorizeParams; client: OAuthClient }
  /** 客户端或回跳地址不可信:不能跳回去,只能在本站页面上报错 */
  | { ok: false; fatal: true; message: string }
  /** 回跳地址可信、别的参数不对:按规范带着 error 跳回去 */
  | { ok: false; fatal: false; redirect: string };

const str = (v: unknown) => (typeof v === "string" && v.length <= 2000 ? v : null);

export function redirectWith(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") u.searchParams.set(k, v);
  return u.toString();
}

/**
 * origin = 本站源站(也就是 issuer)。每个跳回对方的地址都带 iss,包括报错的。
 */
export async function checkAuthorize(q: Record<string, unknown>, origin: string): Promise<AuthorizeCheck> {
  const client = await getClient(q.client_id);
  if (!client) return { ok: false, fatal: true, message: "This connection request came from an app we don't recognise. Start again from your AI app's connector settings." };
  const redirectUri = str(q.redirect_uri) ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : null);
  if (!redirectUri || !validRedirectUri(redirectUri) || !redirectMatches(client.redirectUris, redirectUri)) {
    return { ok: false, fatal: true, message: "This connection request has a return address that doesn't match the app that made it. Start again from your AI app's connector settings." };
  }
  const state = str(q.state);
  const fail = (error: string, description: string): AuthorizeCheck => ({
    ok: false,
    fatal: false,
    redirect: redirectWith(redirectUri, { error, error_description: description, state, iss: origin }),
  });
  if (q.response_type !== "code") return fail("unsupported_response_type", "Only response_type=code is supported.");
  const challenge = str(q.code_challenge);
  if (!challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return fail("invalid_request", "A PKCE code_challenge is required.");
  if (q.code_challenge_method !== "S256") return fail("invalid_request", "code_challenge_method must be S256.");
  const resource = str(q.resource);
  if (!resourceOk(resource, origin)) return fail("invalid_target", `This authorization server only issues tokens for ${endpoints(origin).resource}.`);
  return {
    ok: true,
    client,
    params: { clientId: client.clientId, redirectUri, state, codeChallenge: challenge, scope: str(q.scope), resource },
  };
}

export async function createCode(clerkUserId: string, p: AuthorizeParams): Promise<string> {
  const code = token("psa");
  await db.insert(oauthCodes).values({
    codeHash: sha256(code),
    clientId: p.clientId,
    clerkUserId,
    redirectUri: p.redirectUri,
    codeChallenge: p.codeChallenge,
    scope: grantedScope(p.scope),
    resource: p.resource,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  return code;
}

export type TokenResponse = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };
export type TokenError = {
  error: "invalid_grant" | "invalid_client" | "invalid_request" | "invalid_target" | "unsupported_grant_type";
  error_description: string;
};

async function issue(clerkUserId: string, clientId: string, scope: string | null): Promise<TokenResponse> {
  const granted = grantedScope(scope);
  const access = token("pst");
  const refresh = token("psr");
  const now = Date.now();
  await db.insert(oauthTokens).values({
    accessHash: sha256(access),
    refreshHash: sha256(refresh),
    clientId,
    clerkUserId,
    scope: granted,
    accessExpiresAt: new Date(now + ACCESS_TTL_S * 1000),
    refreshExpiresAt: new Date(now + REFRESH_TTL_MS),
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: granted };
}

/** 授权码 → 令牌。授权码用一次即废(用 UPDATE … RETURNING 抢占,并发的第二次拿不到行)。 */
export async function exchangeCode(input: {
  code: unknown;
  clientId: unknown;
  redirectUri: unknown;
  codeVerifier: unknown;
  resource?: unknown;
  origin: string;
}): Promise<TokenResponse | TokenError> {
  const bad = (d: string): TokenError => ({ error: "invalid_grant", error_description: d });
  if (typeof input.resource === "string" && !resourceOk(input.resource, input.origin)) {
    return { error: "invalid_target", error_description: `This authorization server only issues tokens for ${endpoints(input.origin).resource}.` };
  }
  if (typeof input.code !== "string" || !input.code) return { error: "invalid_request", error_description: "code is required." };
  if (typeof input.codeVerifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(input.codeVerifier)) {
    return { error: "invalid_request", error_description: "A valid PKCE code_verifier is required." };
  }
  const [row] = await db
    .update(oauthCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(oauthCodes.codeHash, sha256(input.code)), isNull(oauthCodes.usedAt), gt(oauthCodes.expiresAt, new Date())))
    .returning();
  if (!row) return bad("The authorization code is invalid, expired, or already used.");
  if (typeof input.clientId === "string" && input.clientId && input.clientId !== row.clientId) return bad("The code was issued to a different client.");
  if (typeof input.redirectUri === "string" && input.redirectUri && input.redirectUri !== row.redirectUri) return bad("redirect_uri does not match the authorization request.");
  const challenge = crypto.createHash("sha256").update(input.codeVerifier).digest("base64url");
  const a = Buffer.from(challenge);
  const b = Buffer.from(row.codeChallenge);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return bad("PKCE verification failed.");
  return issue(row.clerkUserId, row.clientId, row.scope);
}

/** 刷新:换一对新令牌;旧行的刷新令牌只再留 2 分钟,顺手清掉这条连接早已失效的旧行。 */
export async function refreshTokens(input: { refreshToken: unknown; clientId: unknown }): Promise<TokenResponse | TokenError> {
  if (typeof input.refreshToken !== "string" || !input.refreshToken) return { error: "invalid_request", error_description: "refresh_token is required." };
  const now = new Date();
  const [row] = await db
    .select()
    .from(oauthTokens)
    .where(and(eq(oauthTokens.refreshHash, sha256(input.refreshToken)), isNull(oauthTokens.revokedAt), gt(oauthTokens.refreshExpiresAt, now)))
    .limit(1);
  if (!row) return { error: "invalid_grant", error_description: "The refresh token is invalid, expired, or revoked. Connect again." };
  if (typeof input.clientId === "string" && input.clientId && input.clientId !== row.clientId) {
    return { error: "invalid_grant", error_description: "The refresh token was issued to a different client." };
  }
  const grace = new Date(now.getTime() + REFRESH_GRACE_MS);
  await db
    .update(oauthTokens)
    .set({ refreshExpiresAt: sql`least(${oauthTokens.refreshExpiresAt}, ${grace})` })
    .where(eq(oauthTokens.id, row.id));
  await db
    .delete(oauthTokens)
    .where(
      and(
        eq(oauthTokens.clerkUserId, row.clerkUserId),
        eq(oauthTokens.clientId, row.clientId),
        lt(oauthTokens.refreshExpiresAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)),
        lt(oauthTokens.accessExpiresAt, now)
      )
    );
  return issue(row.clerkUserId, row.clientId, row.scope);
}

/** 访问令牌 → 是谁、哪个应用。last_used_at 最多 10 分钟写一次(不给每次调用都加一次写库)。 */
export async function verifyAccessToken(raw: string): Promise<{ clerkUserId: string; clientId: string } | null> {
  if (!raw || raw.length > 200) return null;
  const now = new Date();
  const [row] = await db
    .select({ id: oauthTokens.id, clerkUserId: oauthTokens.clerkUserId, clientId: oauthTokens.clientId, lastUsedAt: oauthTokens.lastUsedAt })
    .from(oauthTokens)
    .where(and(eq(oauthTokens.accessHash, sha256(raw)), isNull(oauthTokens.revokedAt), gt(oauthTokens.accessExpiresAt, now)))
    .limit(1);
  if (!row) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 10 * 60 * 1000) {
    await db.update(oauthTokens).set({ lastUsedAt: now }).where(eq(oauthTokens.id, row.id)).catch(() => {});
  }
  return { clerkUserId: row.clerkUserId, clientId: row.clientId };
}

/** RFC 7009:访问令牌或刷新令牌都可以拿来撤销;撤的是整条连接(这个账号在这个应用上的全部令牌)。 */
export async function revokeByToken(raw: unknown): Promise<void> {
  if (typeof raw !== "string" || !raw || raw.length > 200) return;
  const h = sha256(raw);
  const [row] = await db
    .select({ clerkUserId: oauthTokens.clerkUserId, clientId: oauthTokens.clientId })
    .from(oauthTokens)
    .where(sql`${oauthTokens.accessHash} = ${h} or ${oauthTokens.refreshHash} = ${h}`)
    .limit(1);
  if (row) await revokeConnection(row.clerkUserId, row.clientId);
}

export async function revokeConnection(clerkUserId: string, clientId: string): Promise<void> {
  await db
    .update(oauthTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(oauthTokens.clerkUserId, clerkUserId), eq(oauthTokens.clientId, clientId), isNull(oauthTokens.revokedAt)));
}

export type Connection = { clientId: string; name: string; host: string | null; connectedAt: string; lastUsedAt: string | null };

/** 账户页的"已连接的应用":每个应用一行(同一应用的多次刷新合并) */
export async function listConnections(clerkUserId: string): Promise<Connection[]> {
  const rows = await db
    .select({
      clientId: oauthTokens.clientId,
      createdAt: oauthTokens.createdAt,
      lastUsedAt: oauthTokens.lastUsedAt,
      clientName: oauthClients.clientName,
      redirectUris: oauthClients.redirectUris,
    })
    .from(oauthTokens)
    .leftJoin(oauthClients, eq(oauthClients.clientId, oauthTokens.clientId))
    .where(and(eq(oauthTokens.clerkUserId, clerkUserId), isNull(oauthTokens.revokedAt), gt(oauthTokens.refreshExpiresAt, new Date())))
    .orderBy(desc(oauthTokens.id))
    .limit(200);
  const by = new Map<string, Connection>();
  for (const r of rows) {
    const cur = by.get(r.clientId);
    const used = r.lastUsedAt?.toISOString() ?? null;
    if (!cur) {
      by.set(r.clientId, {
        clientId: r.clientId,
        name: appLabel(r.clientId, r.clientName, r.redirectUris?.[0]).name,
        host: appLabel(r.clientId, r.clientName, r.redirectUris?.[0]).host,
        connectedAt: r.createdAt.toISOString(),
        lastUsedAt: used,
      });
    } else {
      // 行按新到旧排:最早那行的创建时间才是"连接于",最近一次使用取最大值
      cur.connectedAt = r.createdAt.toISOString();
      if (used && (!cur.lastUsedAt || used > cur.lastUsedAt)) cur.lastUsedAt = used;
    }
  }
  return [...by.values()];
}

/**
 * 同意页和账户页上怎么称呼这个应用,以及要不要提醒"这不是我们认识的应用"。
 * 动态注册时的名字是对方自己报的(任何人都能注册成叫 "Claude"),不能信;能信的只有两样:
 *   - client_id 是网址(CIMD)时,文档是我们亲自从那个域名取来的 —— 域名是 claude.ai,名字才算数;
 *   - 回跳地址的域名:授权码只会送到那里。
 * host 返回的是授权码要送去的地方(同意页必须把它显示给人看)。
 */
export function appLabel(
  clientId: string | null | undefined,
  clientName: string | null | undefined,
  redirectUri: string | null | undefined
): { name: string; host: string | null; known: boolean; local: boolean } {
  let host: string | null = null;
  let local = false;
  try {
    if (redirectUri) {
      const u = new URL(redirectUri);
      local = u.protocol !== "https:";
      host = u.protocol === "https:" || u.protocol === "http:" ? u.host : `${u.protocol}//`;
    }
  } catch {
    /* 留空 */
  }
  const under = (h: string, d: string) => h === d || h.endsWith(`.${d}`);
  const isClaude = (h: string) => under(h, "claude.ai") || under(h, "claude.com") || under(h, "anthropic.com");
  const isChatGPT = (h: string) => under(h, "chatgpt.com") || under(h, "openai.com");

  // 网址形式的 client_id:名字来自那个域名自己发布的文档
  const doc = clientId ? cimdUrl(clientId) : null;
  if (doc) {
    if (isClaude(doc.hostname)) return { name: clientName && /^claude\b/i.test(clientName) ? clientName : "Claude", host: host ?? doc.hostname, known: true, local };
    if (isChatGPT(doc.hostname)) return { name: "ChatGPT", host: host ?? doc.hostname, known: true, local };
    return { name: clientName || doc.hostname, host: host ?? doc.hostname, known: false, local };
  }
  const h = (host ?? "").replace(/:\d+$/, "");
  if (isClaude(h)) return { name: "Claude", host, known: true, local: false };
  if (isChatGPT(h)) return { name: "ChatGPT", host, known: true, local: false };
  return { name: clientName || (local ? "An app on this computer" : host || "An app"), host, known: false, local };
}
