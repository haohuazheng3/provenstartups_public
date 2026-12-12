"use client";

import { useState } from "react";
import { trackEvent } from "@/components/ClickTracker";

export type ConnectedApp = { clientId: string; name: string; host: string | null; connectedAt: string; lastUsedAt: string | null };

const APPS = [
  { id: "claude", name: "Claude" },
  { id: "chatgpt", name: "ChatGPT" },
  { id: "code", name: "Claude Code" },
  { id: "other", name: "Other apps" },
] as const;
type AppId = (typeof APPS)[number]["id"];

/** 日期固定按 UTC 排版:服务端渲染和浏览器里算出来的是同一个字符串,不会水合不一致 */
function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="mono mt-[1px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[0.68rem] font-semibold text-brand">{n}</span>
    <span className="min-w-0">{children}</span>
  </li>
);

const B = ({ children }: { children: React.ReactNode }) => <strong className="font-semibold text-t1">{children}</strong>;

/**
 * 账户页"连接你自己的 AI":一个地址 + 各家应用的添加步骤 + 已连接的应用(可断开)。
 * 没有密钥要复制:应用加上这个地址后,会把人带回本站登录、点一次允许(OAuth),之后应用自己带令牌来查库。
 * 步骤的措辞按 2026-12-11 核过的官方文档写(Claude:Customize → Connectors;ChatGPT:Plugins → Add custom MCP server)。
 * ChatGPT 哪些套餐能加自定义连接器,官方说法不一致(帮助中心只写 Business / Enterprise / Edu),所以这里如实说,不打包票。
 */
export default function ConnectorSetup({ url, initial }: { url: string; initial: ConnectedApp[] }) {
  const [app, setApp] = useState<AppId>("claude");
  const [copied, setCopied] = useState<"url" | "cmd" | null>(null);
  const [apps, setApps] = useState(initial);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cmd = `claude mcp add --transport http provenstartups ${url}`;

  async function copy(what: "url" | "cmd") {
    const text = what === "url" ? url : cmd;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 1800);
    } catch {
      // 剪贴板不可用(旧浏览器、非安全上下文):地址本身就在输入框里,可以手动选中
      setCopied(null);
    }
    trackEvent("connector_copy", { what, app });
  }

  async function disconnect(clientId: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/account/connections", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.connections)) {
        setApps(data.connections);
        setAsking(null);
        trackEvent("connector_disconnect", {});
      } else {
        setError("That didn't go through. Try again.");
      }
    } catch {
      setError("Network error. Try again.");
    }
    setBusy(false);
  }

  return (
    <div>
      {/* 地址 */}
      <label htmlFor="connector-url" className="label">
        Your connector address
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="connector-url"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="input mono min-w-0 flex-1 text-[0.8rem]"
          spellCheck={false}
        />
        <button type="button" className="btn shrink-0" onClick={() => copy("url")} aria-live="polite">
          {copied === "url" ? "✓ Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-t3">
        There is no key to copy. The app sends you back here to sign in and click Allow, once.
      </p>

      {/* 各家应用的步骤 */}
      <div className="mt-5 flex flex-wrap gap-1.5" role="tablist" aria-label="AI app">
        {APPS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={app === a.id}
            className={`chip ${app === a.id ? "chip-brand" : "hover:border-line-2 hover:text-t1"}`}
            onClick={() => {
              setApp(a.id);
              trackEvent("connector_app_tab", { app: a.id });
            }}
          >
            {a.name}
          </button>
        ))}
      </div>

      <div className="mt-4 text-[0.86rem] leading-relaxed text-t2" role="tabpanel">
        {app === "claude" && (
          <>
            <ol className="grid gap-2.5">
              <Step n={1}>
                In Claude, open{" "}
                <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" className="link">
                  Customize → Connectors
                </a>
                .
              </Step>
              <Step n={2}>
                Click <B>Add</B>, then <B>Add custom connector</B>.
              </Step>
              <Step n={3}>
                Paste the address above and click <B>Continue</B>. Leave sign-in on OAuth and click <B>Add</B>.
              </Step>
              <Step n={4}>
                Click <B>Connect</B>. A ProvenStartups page opens: sign in if asked, then click <B>Allow</B>.
              </Step>
              <Step n={5}>Back in Claude, ask it something about the library (examples below).</Step>
            </ol>
            <p className="mt-3 text-xs text-t3">Works on every Claude plan. Claude&apos;s free plan allows one custom connector.</p>
          </>
        )}
        {app === "chatgpt" && (
          <>
            <ol className="grid gap-2.5">
              <Step n={1}>
                On{" "}
                <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer" className="link">
                  chatgpt.com
                </a>
                , open <B>Plugins</B>, click <B>+</B> and choose <B>Add custom MCP server</B>.
              </Step>
              <Step n={2}>
                Name it ProvenStartups and paste the address above under <B>Connection</B>.
              </Step>
              <Step n={3}>
                Set authentication to <B>OAuth</B>, tick <B>I understand and want to continue</B>, and click <B>Create as a plugin</B>.
              </Step>
              <Step n={4}>
                When ChatGPT sends you to ProvenStartups, sign in if asked and click <B>Allow</B>.
              </Step>
              <Step n={5}>
                In a chat, type <B>@</B> and pick ProvenStartups, then ask your question.
              </Step>
            </ol>
            <p className="mt-3 text-xs leading-relaxed text-t3">
              Custom connectors are added on ChatGPT&apos;s website. OpenAI documents them for Business, Enterprise and Edu workspaces; on personal
              plans it depends on your account. If you don&apos;t see &ldquo;Add custom MCP server&rdquo;, your ChatGPT plan doesn&apos;t offer it
              yet. Claude works on every plan.
            </p>
          </>
        )}
        {app === "code" && (
          <>
            <ol className="grid gap-2.5">
              <Step n={1}>Run this in your terminal:</Step>
            </ol>
            <div className="mt-2 flex items-stretch gap-2">
              <pre className="mono scroll-x min-w-0 flex-1 rounded-xl border border-line bg-sheet-2 px-3.5 py-2.5 text-[0.76rem] text-t1">{cmd}</pre>
              <button type="button" className="btn shrink-0" onClick={() => copy("cmd")}>
                {copied === "cmd" ? "✓ Copied" : "Copy"}
              </button>
            </div>
            <ol className="mt-3 grid gap-2.5" start={2}>
              <Step n={2}>
                In Claude Code, run <span className="mono text-t1">/mcp</span>, pick <span className="mono text-t1">provenstartups</span> and choose to
                authenticate.
              </Step>
              <Step n={3}>
                Your browser opens a ProvenStartups page: sign in if asked, then click <B>Allow</B>.
              </Step>
            </ol>
          </>
        )}
        {app === "other" && (
          <p>
            Any AI app that supports remote MCP servers (Streamable HTTP) with OAuth sign-in can use the same address: add it as a custom connector or MCP
            server, and approve the sign-in when the app sends you here. Apps that only accept an API key can&apos;t connect yet.
          </p>
        )}
      </div>

      {/* 连上之后问什么 */}
      <div className="mt-5 rounded-2xl border border-line bg-sheet-2 p-4">
        <span className="label">Once it&apos;s connected, try</span>
        <ul className="mt-2 grid gap-1.5 text-[0.84rem] text-t2">
          <li>&ldquo;Search ProvenStartups for solo-founder businesses with verified revenue above $10K a month, and compare the five closest to my skills.&rdquo;</li>
          <li>&ldquo;Read the ProvenStartups breakdowns closest to my idea and tell me how each one got its first customers.&rdquo;</li>
        </ul>
      </div>

      {/* 已连接的应用 */}
      <div className="mt-6">
        <span className="label">Connected apps</span>
        {apps.length === 0 ? (
          <p className="mt-2 text-[0.84rem] text-t3">Nothing connected yet. Apps you approve show up here, and you can disconnect them at any time.</p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {apps.map((c) => (
              <li key={c.clientId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-t1">{c.name}</span>
                  <span className="block text-xs text-t3">
                    {c.host ? `${c.host} · ` : ""}connected {day(c.connectedAt)} · {c.lastUsedAt ? `last used ${day(c.lastUsedAt)}` : "not used yet"}
                  </span>
                </span>
                {asking === c.clientId ? (
                  <span className="flex shrink-0 gap-2">
                    <button type="button" className="btn btn-sm disabled:opacity-60" disabled={busy} onClick={() => disconnect(c.clientId)}>
                      {busy ? "Working…" : "Yes, disconnect"}
                    </button>
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setAsking(null)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn btn-sm shrink-0" onClick={() => setAsking(c.clientId)}>
                    Disconnect
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p className="mt-2 text-xs text-red-600" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
