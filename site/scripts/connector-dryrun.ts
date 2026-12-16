/**
 * 连接器自测:把 OAuth + MCP 整条链路在一台正在跑的站点上走一遍(本地 dev 或线上都行),不经过浏览器。
 *
 *   BASE=http://localhost:3000 npx tsx scripts/connector-dryrun.ts
 *
 * 需要 DATABASE_URL(和站点连的是同一个库)。做的事:
 *   发现文档 → 动态注册 → 授权请求校验 → 发授权码(直接写库,代替"会员在同意页点 Allow")→ PKCE 换令牌
 *   → 带令牌调 /api/mcp(旧握手 + 2026-07-28 两代协议、三个工具、各种该报错的情况)→ 刷新 → 撤销
 *   → 客户端元数据文档(CIMD:真的去取 Claude / ChatGPT 公开的那两份)。
 * 令牌只在内存里,不打印。"会员"用的是脚本临时建的一行标准档账号(登录不了:没有对应的 Clerk 用户、
 * 不收邮件、一小时后自动过期),顺带验证 Light 档被挡在外面;结束时连同客户端、授权码、令牌、用量一起删掉。
 */
import crypto from "crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { db, oauthClients, oauthCodes, oauthTokens, users } from "../src/db";
import { appLabel, checkAuthorize, createCode, endpoints, getClient } from "../src/lib/connector/oauth";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/+$/, "");
let failed = 0;
let passed = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${!ok && detail !== undefined ? `\n        ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 600)}` : ""}`);
}

type Res = { status: number; headers: Headers; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function http(path: string, init: RequestInit = {}): Promise<Res> {
  const res = await fetch(`${BASE}${path}`, { redirect: "manual", ...init });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* 不是 JSON 就留原文 */
  }
  return { status: res.status, headers: res.headers, body };
}

const form = (o: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(o).toString(),
});

function pkce() {
  const verifier = crypto.randomBytes(40).toString("base64url");
  return { verifier, challenge: crypto.createHash("sha256").update(verifier).digest("base64url") };
}

async function main() {
  const e = endpoints(BASE);
  console.log(`Connector dry run against ${BASE}\n`);

  const admin = { id: `dryrun_${crypto.randomBytes(9).toString("hex")}` };
  await db.insert(users).values({
    clerkUserId: admin.id,
    email: "connector-dryrun@provenstartups.invalid",
    plan: "member",
    tier: "standard",
    memberUntil: new Date(Date.now() + 60 * 60 * 1000),
    notifyNewProjects: false,
  });
  const created: string[] = [];

  try {
    // ── 发现文档 ──
    console.log("Discovery");
    const prm = await http("/.well-known/oauth-protected-resource/api/mcp");
    check("protected-resource metadata (with path suffix)", prm.status === 200 && prm.body.resource === e.resource && prm.body.authorization_servers?.[0] === e.issuer, prm);
    const prmRoot = await http("/.well-known/oauth-protected-resource");
    check("protected-resource metadata (root)", prmRoot.status === 200 && prmRoot.body.resource === e.resource, prmRoot);
    check("resource metadata does not list offline_access", !prm.body.scopes_supported?.includes("offline_access"), prm.body);
    const as = await http("/.well-known/oauth-authorization-server");
    check(
      "authorization-server metadata",
      as.status === 200 &&
        as.body.issuer === e.issuer &&
        as.body.authorization_endpoint === e.authorize &&
        as.body.token_endpoint === e.token &&
        as.body.registration_endpoint === e.register &&
        as.body.code_challenge_methods_supported?.includes("S256") &&
        as.body.token_endpoint_auth_methods_supported?.includes("none") &&
        as.body.client_id_metadata_document_supported === true &&
        as.body.authorization_response_iss_parameter_supported === true &&
        as.body.scopes_supported?.includes("offline_access"),
      as
    );
    const oidc = await http("/.well-known/openid-configuration");
    check("openid-configuration alias", oidc.status === 200 && oidc.body.issuer === e.issuer, oidc);

    // ── 没令牌 ──
    console.log("\nUnauthenticated");
    const anon = await http("/api/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    const www = anon.headers.get("www-authenticate") ?? "";
    check("POST without a token → 401 with resource_metadata and scope", anon.status === 401 && www.includes(`resource_metadata="${e.resourceMetadata}"`) && www.includes('scope="library:read"'), { status: anon.status, www });
    const fake = await http("/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer pst_not-a-real-token" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    check("POST with a bad token → 401 invalid_token", fake.status === 401 && (fake.headers.get("www-authenticate") ?? "").includes('error="invalid_token"'), fake);
    const get = await http("/api/mcp", { headers: { accept: "text/event-stream" } });
    check("GET without a token → 401", get.status === 401, get.status);
    const browser = await http("/api/mcp", { headers: { accept: "text/html" } });
    check("GET from a browser → redirect to the setup guide", browser.status === 302 && (browser.headers.get("location") ?? "").includes("/account#connect"), browser.status);
    const badOrigin = await http("/api/mcp", { method: "POST", headers: { "content-type": "application/json", origin: "null" }, body: "{}" });
    check("POST with Origin: null → 403", badOrigin.status === 403, badOrigin.status);

    // ── 动态注册 ──
    console.log("\nDynamic registration");
    const reg = await http("/api/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Connector dry run", redirect_uris: ["https://example.com/callback", "http://127.0.0.1/callback"] }),
    });
    check("register → 201 with a public client", reg.status === 201 && typeof reg.body.client_id === "string" && reg.body.token_endpoint_auth_method === "none", reg);
    const clientId: string = reg.body.client_id;
    created.push(clientId);
    const regBad = await http("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["javascript:alert(1)"] }) });
    check("register with a script URL → 400", regBad.status === 400 && regBad.body.error === "invalid_redirect_uri", regBad);

    // ── 授权请求校验 ──
    console.log("\nAuthorization request");
    const p1 = pkce();
    const q = {
      response_type: "code",
      client_id: clientId,
      redirect_uri: "https://example.com/callback",
      state: "st-123",
      code_challenge: p1.challenge,
      code_challenge_method: "S256",
      scope: "library:read offline_access",
      resource: e.resource,
    };
    const ok = await checkAuthorize(q, BASE);
    check("valid request passes", ok.ok === true, ok);
    const loop = await checkAuthorize({ ...q, redirect_uri: "http://127.0.0.1:53124/callback" }, BASE);
    check("loopback redirect matches on any port", loop.ok === true, loop);
    const wrongRedirect = await checkAuthorize({ ...q, redirect_uri: "https://evil.example/callback" }, BASE);
    check("unregistered redirect → error shown on our page (no redirect)", !wrongRedirect.ok && wrongRedirect.fatal === true, wrongRedirect);
    const noPkce = await checkAuthorize({ ...q, code_challenge: "" }, BASE);
    check("missing PKCE → redirect back with error and iss", !noPkce.ok && !noPkce.fatal && noPkce.redirect.includes("error=invalid_request") && noPkce.redirect.includes(`iss=${encodeURIComponent(BASE)}`), noPkce);
    const wrongTarget = await checkAuthorize({ ...q, resource: "https://other.example/mcp" }, BASE);
    check("foreign resource → invalid_target", !wrongTarget.ok && !wrongTarget.fatal && wrongTarget.redirect.includes("error=invalid_target"), wrongTarget);
    const unknown = await checkAuthorize({ ...q, client_id: "psc_does_not_exist" }, BASE);
    check("unknown client → error shown on our page", !unknown.ok && unknown.fatal === true, unknown);

    const page = await http(`/oauth/authorize?${new URLSearchParams(q).toString()}`);
    check("consent page sends a signed-out visitor to sign-in", page.status >= 300 && page.status < 400 && (page.headers.get("location") ?? "").includes("/sign-in?redirect_url="), { status: page.status, location: page.headers.get("location") });
    const pageBad = await http(`/oauth/authorize?${new URLSearchParams({ ...q, client_id: "psc_does_not_exist" }).toString()}`);
    check("consent page explains an unknown app", pageBad.status === 200 && String(pageBad.body).includes("This connection link doesn"), pageBad.status);

    // ── 授权码 → 令牌 ──
    console.log("\nToken endpoint");
    if (!ok.ok) throw new Error("cannot continue without a valid authorization request");
    const code = await createCode(admin.id, ok.params);
    const wrongVerifier = await http("/api/oauth/token", form({ grant_type: "authorization_code", code: await createCode(admin.id, ok.params), client_id: clientId, redirect_uri: q.redirect_uri, code_verifier: pkce().verifier }));
    check("wrong PKCE verifier → invalid_grant", wrongVerifier.status === 400 && wrongVerifier.body.error === "invalid_grant", wrongVerifier);
    const tok = await http("/api/oauth/token", form({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: q.redirect_uri, code_verifier: p1.verifier, resource: e.resource }));
    check(
      "code + verifier → access and refresh tokens",
      tok.status === 200 && tok.body.token_type === "Bearer" && tok.body.expires_in === 3600 && typeof tok.body.refresh_token === "string" && tok.body.scope === "library:read offline_access",
      { status: tok.status, keys: Object.keys(tok.body ?? {}), scope: tok.body?.scope, error: tok.body?.error }
    );
    const replay = await http("/api/oauth/token", form({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: q.redirect_uri, code_verifier: p1.verifier }));
    check("replaying the code → invalid_grant", replay.status === 400 && replay.body.error === "invalid_grant", replay);
    const badGrant = await http("/api/oauth/token", form({ grant_type: "password" }));
    check("unsupported grant → 400", badGrant.status === 400 && badGrant.body.error === "unsupported_grant_type", badGrant);
    let access: string = tok.body.access_token;
    const refresh: string = tok.body.refresh_token;

    // ── MCP:旧握手 ──
    const rpc = (body: unknown, headers: Record<string, string> = {}) =>
      http("/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${access}`, ...headers },
        body: JSON.stringify(body),
      });
    console.log("\nMCP, initialize handshake (2025-11-25 and earlier)");
    const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "dry-run", version: "0" } } });
    check("initialize echoes a supported version", init.status === 200 && init.body.result?.protocolVersion === "2025-06-18" && !!init.body.result?.capabilities?.tools && typeof init.body.result?.instructions === "string", init);
    const initNew = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2031-01-01", capabilities: {} } });
    check("initialize with an unknown version → our newest legacy version", initNew.body.result?.protocolVersion === "2025-11-25", initNew.body);
    const note = await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, { "mcp-protocol-version": "2025-06-18" });
    check("notification → 202", note.status === 202, note.status);
    const ping = await rpc({ jsonrpc: "2.0", id: 2, method: "ping" }, { "mcp-protocol-version": "2025-06-18" });
    check("ping → {}", ping.status === 200 && JSON.stringify(ping.body.result) === "{}", ping);
    const list = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/list" }, { "mcp-protocol-version": "2025-06-18" });
    const tools: { name: string; annotations?: { readOnlyHint?: boolean }; title?: string }[] = list.body.result?.tools ?? [];
    check("tools/list → search, fetch, library_overview, all read-only", tools.map((t) => t.name).join() === "search,fetch,library_overview" && tools.every((t) => t.annotations?.readOnlyHint === true && !!t.title), list.body);
    check("legacy results carry no resultType", list.body.result?.resultType === undefined);
    const search = await rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "search", arguments: { query: "chrome extension", limit: 5 } } }, { "mcp-protocol-version": "2025-06-18" });
    const sc = search.body.result?.structuredContent;
    check(
      "search → results in structuredContent and in the text block",
      search.status === 200 && Array.isArray(sc?.results) && sc.results.length > 0 && sc.results.length <= 5 && JSON.parse(search.body.result.content[0].text).total === sc.total && typeof sc.results[0].url === "string",
      search.body
    );
    console.log(`        (search "chrome extension": ${sc?.total} matches; first = ${sc?.results?.[0]?.title?.slice(0, 70)})`);
    const batch = await rpc([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }]);
    check("batch (2025-03-26 style) → array of two responses", batch.status === 200 && Array.isArray(batch.body) && batch.body.length === 2, batch);
    const batchNew = await rpc([{ jsonrpc: "2.0", id: 1, method: "ping" }], { "mcp-protocol-version": "2025-06-18" });
    check("batch under a version that dropped batching → 400", batchNew.status === 400, batchNew);
    const unknownMethod = await rpc({ jsonrpc: "2.0", id: 5, method: "nope/nope" }, { "mcp-protocol-version": "2025-06-18" });
    check("legacy unknown method → -32601", unknownMethod.body.error?.code === -32601, unknownMethod);
    const probe = await rpc({ jsonrpc: "2.0", id: 5, method: "server/discover" });
    check("server/discover without any version → -32601 (client falls back to initialize)", probe.body.error?.code === -32601, probe);

    // ── MCP:2026-07-28 ──
    console.log("\nMCP, 2026-07-28 (stateless)");
    const V = "2026-07-28";
    const meta = { "io.modelcontextprotocol/protocolVersion": V, "io.modelcontextprotocol/clientInfo": { name: "dry-run", version: "0" }, "io.modelcontextprotocol/clientCapabilities": {} };
    const modern = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
      rpc({ jsonrpc: "2.0", id: "m1", method, params: { ...params, _meta: meta } }, { "mcp-protocol-version": V, "mcp-method": method, ...headers });
    const disc = await modern("server/discover");
    check(
      "server/discover",
      disc.status === 200 &&
        disc.body.result?.resultType === "complete" &&
        disc.body.result?.supportedVersions?.[0] === V &&
        disc.body.result?.supportedVersions?.includes("2025-11-25") &&
        !!disc.body.result?.capabilities?.tools &&
        typeof disc.body.result?.ttlMs === "number" &&
        disc.body.result?.cacheScope === "public" &&
        disc.body.result?._meta?.["io.modelcontextprotocol/serverInfo"]?.name === "provenstartups",
      disc
    );
    const mlist = await modern("tools/list");
    check("tools/list carries resultType, ttlMs, cacheScope", mlist.status === 200 && mlist.body.result?.resultType === "complete" && mlist.body.result?.tools?.length === 3 && mlist.body.result?.ttlMs > 0 && mlist.body.result?.cacheScope === "public", mlist);
    const firstId: string = sc?.results?.[0]?.id ?? "";
    const fetched = await modern("tools/call", { name: "fetch", arguments: { id: firstId } }, { "mcp-name": "fetch" });
    const fc = fetched.body.result?.structuredContent;
    check("tools/call fetch → full breakdown", fetched.status === 200 && fetched.body.result?.resultType === "complete" && fc?.id === firstId && typeof fc?.text === "string" && fc.text.length > 1500 && typeof fc?.url === "string", {
      status: fetched.status,
      error: fetched.body.error,
      len: fc?.text?.length,
    });
    console.log(`        (fetch ${firstId}: ${fc?.text?.length} chars of Markdown; whole response ${JSON.stringify(fetched.body).length} chars)`);
    const byUrl = await modern("tools/call", { name: "fetch", arguments: { id: `https://provenstartups.com/projects/${firstId}` } }, { "mcp-name": "fetch" });
    check("fetch also accepts the project URL", byUrl.body.result?.structuredContent?.id === firstId, byUrl.body.error ?? byUrl.body.result?.content?.[0]?.text?.slice(0, 200));
    const missing = await modern("tools/call", { name: "fetch", arguments: { id: "no-such-case-study-xyz" } }, { "mcp-name": "fetch" });
    check("fetch of an unknown id → tool error, not a protocol error", missing.status === 200 && missing.body.result?.isError === true, missing);
    const overview = await modern("tools/call", { name: "library_overview", arguments: {} }, { "mcp-name": "library_overview" });
    check("library_overview → text with today's allowance", overview.status === 200 && /searches left/.test(overview.body.result?.content?.[0]?.text ?? ""), overview);
    const filtered = await modern("tools/call", { name: "search", arguments: { query: "", evidence: "verified_only", team_size: ["solo"], min_monthly_revenue_usd: 10000, limit: 50 } }, { "mcp-name": "search" });
    const fsc = filtered.body.result?.structuredContent;
    check("search by filters only (verified, solo, ≥ $10k/mo)", filtered.status === 200 && Array.isArray(fsc?.results) && fsc.results.every((r: { evidence: string }) => r.evidence === "third-party verified"), filtered.body.error ?? fsc?.note);
    console.log(`        (verified + solo + ≥ $10k/mo: ${fsc?.total} matches, ${fsc?.returned} returned${fsc?.next_offset ? `, next_offset ${fsc.next_offset}` : ""})`);
    // 档位闸门:同一枚令牌,账号降到 Light 就查不了(令牌只代表"是谁",权限每次现查)
    await db.update(users).set({ tier: "light" }).where(eq(users.clerkUserId, admin.id));
    const light = await modern("tools/call", { name: "search", arguments: { query: "saas" } }, { "mcp-name": "search" });
    check("on Light the same token is refused with a plan explanation", light.status === 200 && light.body.result?.isError === true && /Standard and Pro/.test(light.body.result?.content?.[0]?.text ?? ""), light);
    await db.update(users).set({ tier: "standard", memberUntil: new Date(Date.now() - 1000) }).where(eq(users.clerkUserId, admin.id));
    const lapsed = await modern("tools/call", { name: "search", arguments: { query: "saas" } }, { "mcp-name": "search" });
    check("after membership ends the same token is refused", lapsed.body.result?.isError === true && /membership/.test(lapsed.body.result?.content?.[0]?.text ?? ""), lapsed);
    await db.update(users).set({ memberUntil: new Date(Date.now() + 60 * 60 * 1000) }).where(eq(users.clerkUserId, admin.id));
    // 每日上限:把今天的读取数顶到上限,再读一篇应当被拦,搜索不受影响
    await db.execute(sql`insert into connector_usage (clerk_user_id, day, searches, reads) values (${admin.id}, current_date, 0, 60)
      on conflict (clerk_user_id, day) do update set reads = 60`);
    const capped = await modern("tools/call", { name: "fetch", arguments: { id: firstId } }, { "mcp-name": "fetch" });
    check("past the daily read allowance → tool error naming the limit", capped.body.result?.isError === true && /60 a day/.test(capped.body.result?.content?.[0]?.text ?? ""), capped);
    const stillSearch = await modern("tools/call", { name: "search", arguments: { query: "newsletter", limit: 3 } }, { "mcp-name": "search" });
    check("…while search still works", Array.isArray(stillSearch.body.result?.structuredContent?.results), stillSearch.body.error ?? stillSearch.body.result?.content?.[0]?.text?.slice(0, 200));

    const mismatch = await modern("tools/call", { name: "search", arguments: { query: "x" } }, { "mcp-name": "fetch" });
    check("Mcp-Name ≠ body → 400 -32020", mismatch.status === 400 && mismatch.body.error?.code === -32020, mismatch);
    const noName = await modern("tools/call", { name: "search", arguments: { query: "x" } });
    check("missing Mcp-Name → 400 -32020", noName.status === 400 && noName.body.error?.code === -32020, noName);
    const b64 = await modern("tools/call", { name: "library_overview", arguments: {} }, { "mcp-name": `=?base64?${Buffer.from("library_overview").toString("base64")}?=` });
    check("base64-encoded Mcp-Name is decoded", b64.status === 200 && !b64.body.error, b64);
    const methodMismatch = await modern("tools/list", {}, { "mcp-method": "tools/call" });
    check("Mcp-Method ≠ body → 400 -32020", methodMismatch.status === 400 && methodMismatch.body.error?.code === -32020, methodMismatch);
    const versionMismatch = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": "2026-01-01" } } }, { "mcp-protocol-version": V, "mcp-method": "tools/list" });
    check("version header ≠ _meta → 400 -32020", versionMismatch.status === 400 && versionMismatch.body.error?.code === -32020, versionMismatch);
    const future = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": "2030-01-01" } } }, { "mcp-protocol-version": "2030-01-01", "mcp-method": "tools/list" });
    check("unknown version → 400 -32022 listing what we support", future.status === 400 && future.body.error?.code === -32022 && future.body.error?.data?.supported?.includes(V) && future.body.error?.data?.requested === "2030-01-01", future);
    const noMeta = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { "mcp-protocol-version": V, "mcp-method": "tools/list" });
    check("missing _meta version → 400 -32602", noMeta.status === 400 && noMeta.body.error?.code === -32602, noMeta);
    const mping = await modern("ping");
    check("removed method (ping) → 404 -32601", mping.status === 404 && mping.body.error?.code === -32601, mping);
    const unknownTool = await modern("tools/call", { name: "delete_everything", arguments: {} }, { "mcp-name": "delete_everything" });
    check("unknown tool → -32602", unknownTool.body.error?.code === -32602, unknownTool);
    const session = await modern("tools/list", {}, { "mcp-session-id": "left-over" });
    check("a leftover Mcp-Session-Id header is ignored", session.status === 200 && !session.headers.get("mcp-session-id"), session.status);

    // ── 刷新、撤销 ──
    console.log("\nRefresh and revoke");
    const ref = await http("/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId }));
    check("refresh → a new pair", ref.status === 200 && typeof ref.body.access_token === "string" && ref.body.access_token !== access && ref.body.refresh_token !== refresh && ref.body.scope === "library:read offline_access", { status: ref.status, error: ref.body?.error });
    const refBad = await http("/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: "psr_nope", client_id: clientId }));
    check("dead refresh token → invalid_grant", refBad.status === 400 && refBad.body.error === "invalid_grant", refBad);
    access = ref.body.access_token;
    const after = await rpc({ jsonrpc: "2.0", id: 9, method: "ping" });
    check("the new access token works", after.status === 200, after.status);
    const rev = await http("/api/oauth/revoke", form({ token: ref.body.refresh_token, client_id: clientId }));
    check("revoke → 200", rev.status === 200, rev);
    const dead = await rpc({ jsonrpc: "2.0", id: 9, method: "ping" });
    check("after revoking, the access token is rejected", dead.status === 401, dead.status);
    const refDead = await http("/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: ref.body.refresh_token, client_id: clientId }));
    check("after revoking, the refresh token is rejected", refDead.status === 400 && refDead.body.error === "invalid_grant", refDead);

    // ── 客户端元数据文档(CIMD)──
    console.log("\nClient ID metadata documents (live fetch)");
    const claude = await getClient("https://claude.ai/oauth/mcp-oauth-client-metadata");
    check("Claude's document", !!claude && claude.redirectUris.includes("https://claude.ai/api/mcp/auth_callback"), claude);
    const claudeLabel = claude ? appLabel(claude.clientId, claude.clientName, claude.redirectUris[0]) : null;
    check("…is shown as a known app named Claude", claudeLabel?.known === true && claudeLabel.name === "Claude", claudeLabel);
    const code2 = await getClient("https://claude.ai/oauth/claude-code-client-metadata");
    check("Claude Code's document (loopback redirects)", !!code2 && code2.redirectUris.some((u) => u.startsWith("http://localhost")), code2);
    const codeAuth = await checkAuthorize({ ...q, client_id: "https://claude.ai/oauth/claude-code-client-metadata", redirect_uri: "http://localhost:61234/callback" }, BASE);
    check("…authorizes on an arbitrary local port", codeAuth.ok === true, codeAuth);
    const codeLabel = code2 ? appLabel(code2.clientId, code2.clientName, "http://localhost:61234/callback") : null;
    check("…is shown as Claude Code, flagged as local", codeLabel?.name === "Claude Code" && codeLabel.local === true, codeLabel);
    const gpt = await getClient("https://chatgpt.com/oauth/client.json");
    check("ChatGPT's document (declares private_key_jwt, treated as public + PKCE)", !!gpt && gpt.redirectUris.includes("https://chatgpt.com/connector_platform_oauth_redirect"), gpt);
    const gptAuth = await checkAuthorize({ ...q, client_id: "https://chatgpt.com/oauth/client.json", redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" }, BASE);
    check("…authorizes with its redirect", gptAuth.ok === true, gptAuth);
    const spoof = await checkAuthorize({ ...q, client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirect_uri: "https://evil.example/cb" }, BASE);
    check("Claude's client_id with someone else's redirect → refused on our page", !spoof.ok && spoof.fatal === true, spoof);
    for (const bad of ["https://127.0.0.1/client.json", "https://localhost/client.json", "https://example.com/", "https://example.com:8443/c.json", "https://user:pw@example.com/c.json", "https://example.com/a/../c.json", "http://example.com/c.json"]) {
      check(`refuses ${bad}`, (await getClient(bad)) === null);
    }
    check("a page that is not a client document is refused", (await getClient("https://example.com/not-a-client-document")) === null);
  } finally {
    // ── 清理 ──
    if (created.length) {
      await db.delete(oauthTokens).where(inArray(oauthTokens.clientId, created));
      await db.delete(oauthCodes).where(inArray(oauthCodes.clientId, created));
      await db.delete(oauthClients).where(inArray(oauthClients.clientId, created));
    }
    await db.execute(sql`delete from connector_usage where clerk_user_id = ${admin.id}`);
    await db.delete(oauthTokens).where(eq(oauthTokens.clerkUserId, admin.id));
    await db.delete(oauthCodes).where(eq(oauthCodes.clerkUserId, admin.id));
    await db.delete(users).where(eq(users.clerkUserId, admin.id));
    console.log("\nCleaned up the test account, client, codes, tokens and usage counts.");
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
