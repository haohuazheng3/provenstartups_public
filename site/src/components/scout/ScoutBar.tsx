"use client";

import JoinLabel from "@/components/JoinLabel";
import Link from "@/components/HoverLink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { SITE } from "@/lib/site";
import { SCOUT_MODELS, type ScoutModelId } from "@/lib/plans";
import ModelMark from "@/components/ModelMark";
import { trackEvent } from "@/components/ClickTracker";
import ScoutMarkdown, { plainText, type ScoutSource } from "./ScoutMarkdown";
import { SCOUT_OPEN_EVENT, SCOUT_STARTERS } from "./starters";

/**
 * Scout 悬浮条(2026-12-11 站长定):固定在页面底部、一直都在的输入条,是站上自己的 AI 的入口。
 * 不叫"新点子"—— 告诉用户的只有一件事:这是以全部创业项目拆解为知识库的专属 AI,想怎么用怎么用。
 *
 * - 收起时是一条玻璃质感的输入条(流动的蓝/青描边 + 光晕 + 一颗会动的球);聚焦或点球展开对话面板。
 * - 谁都看得见、能打字。非会员发送时看到的是介绍 + 入会入口,打的字先存在本机。
 * - 会员:Solar / Galaxy 两个模型档,每发一条算一次(本周配额按档位,见 lib/plans.ts);对话存在服务端,换页不丢。
 * - 右上角可以把整条收成右下角一颗小球(本机记住)。
 */

type QuotaLine = { used: number; limit: number; remaining: number; resetsAt: string };
type PlanInfo = { id: string; name: string; price?: number; solarPerWeek: number; galaxyPerWeek: number };
type Info = {
  level: "guest" | "free" | "member";
  plan: PlanInfo | null;
  plans: PlanInfo[];
  quota?: { solar: QuotaLine; galaxy: QuotaLine };
  conversations?: { id: string; title: string; at: string }[];
};
type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string | null;
  status?: string;
  streaming?: boolean;
  failed?: string;
  incomplete?: boolean;
};

const HIDE_ON = ["/sign-in", "/sign-up", "/checkout", "/admin", "/oauth"];
const K_MINI = "ps_scout_mini";
const K_MODEL = "ps_scout_model";
const K_CONV = "ps_scout_c";
const K_DRAFT = "ps_scout_draft";
const MAX = 2000;

const PLACEHOLDERS = [
  "Ask Scout anything about what's working",
  "Which solo SaaS got to $10K a month fastest?",
  "Pressure-test my idea against the library",
  "Give me three new ideas for a designer who can't code",
  "What do the directory sites have in common?",
];


const ls = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* 本机存储不可用就算了 */
    }
  },
};

function resetLabel(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Monday" : d.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

let seq = 0;
const nid = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

export default function ScoutBar() {
  const pathname = usePathname() || "/";
  const hidden = HIDE_ON.some((p) => pathname === p || pathname.startsWith(p + "/"));

  const [open, setOpen] = useState(false);
  const [mini, setMini] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [text, setText] = useState("");
  const [model, setModel] = useState<ScoutModelId>("solar");
  const [info, setInfo] = useState<Info | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [sources, setSources] = useState<Map<string, ScoutSource>>(() => new Map());
  const [conversation, setConversation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; plans?: boolean } | null>(null);
  const [ph, setPh] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const loaded = useRef(false);
  const infoRef = useRef<Info | null>(null);

  // 本机记住的偏好(推迟一拍读:effect 体内不直接 setState,也避开 SSR 水合不一致)
  useEffect(() => {
    const t = setTimeout(() => {
      setMini(ls.get(K_MINI) === "1");
      if (ls.get(K_MODEL) === "galaxy") setModel("galaxy");
      const c = ls.get(K_CONV);
      if (c) setConversation(c);
      const d = ls.get(K_DRAFT);
      if (d) setText(d);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // 占位提示轮播
  useEffect(() => {
    const t = setInterval(() => setPh((n) => (n + 1) % PLACEHOLDERS.length), 4200);
    return () => clearInterval(t);
  }, []);

  const mergeSources = useCallback((list: ScoutSource[] | undefined) => {
    if (!list?.length) return;
    setSources((prev) => {
      const next = new Map(prev);
      for (const s of list) next.set(s.slug, s);
      return next;
    });
  }, []);

  /** 展开时拉一次:身份、档位、本周余量、最近对话、当前对话的消息 */
  const load = useCallback(
    async (conv: string | null, withMessages: boolean) => {
      try {
        const res = await fetch(`/api/scout${conv && withMessages ? `?c=${encodeURIComponent(conv)}` : ""}`, { cache: "no-store" });
        if (!res.ok) {
          setLoadFailed(true);
          return null;
        }
        setLoadFailed(false);
        const data = (await res.json()) as Info & { messages?: { id: number; role: "user" | "assistant"; content: string; model: string | null }[]; sources?: ScoutSource[] };
        infoRef.current = data;
        setInfo(data);
        if (data.plan && data.plan.galaxyPerWeek <= 0) setModel("solar");
        if (withMessages && data.messages) {
          setMessages(data.messages.map((m) => ({ id: `s${m.id}`, role: m.role, content: m.content, model: m.model })));
          mergeSources(data.sources);
        }
        return data;
      } catch {
        setLoadFailed(true);
        return null;
      }
    },
    [mergeSources]
  );

  const openPanel = useCallback(() => {
    setOpen(true);
    if (!loaded.current) {
      loaded.current = true;
      void load(ls.get(K_CONV), true);
      trackEvent("scout_open", { path: location.pathname });
    }
  }, [load]);

  // 页面别处的"问 Scout"按钮(ScoutLauncher)派发事件;邮件和站内链接用 ?scout=1 或 ?scout=<预填的话>
  useEffect(() => {
    if (hidden) return;
    const show = (prefill: string) => {
      setMini(false);
      ls.set(K_MINI, null);
      if (prefill) setText(prefill.slice(0, MAX));
      setView("chat");
      openPanel();
      setTimeout(() => inputRef.current?.focus(), 40);
    };
    const onOpen = (e: Event) => show(String((e as CustomEvent<{ text?: string }>).detail?.text ?? ""));
    window.addEventListener(SCOUT_OPEN_EVENT, onOpen);
    let t: ReturnType<typeof setTimeout> | undefined;
    try {
      const q = new URLSearchParams(window.location.search).get("scout");
      if (q) t = setTimeout(() => show(q === "1" ? "" : q), 60);
    } catch {
      /* 地址解析不了就不管 */
    }
    return () => {
      window.removeEventListener(SCOUT_OPEN_EVENT, onOpen);
      if (t) clearTimeout(t);
    };
  }, [hidden, openPanel]);

  // ⌘K / Ctrl+K 聚焦;Esc 收起
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMini(false);
        openPanel();
        setTimeout(() => inputRef.current?.focus(), 30);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden, openPanel]);

  // 手机键盘弹出时,固定在底部的元素会被键盘盖住(iOS 和新版 Android Chrome 都只缩"可视视口")。
  // 跟着 visualViewport 把输入条顶到键盘上方,并把面板高度限制在可视范围内。直接改样式变量,不走 React 状态。
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || hidden || mini) return;
    const apply = () => {
      const el = dockRef.current;
      if (!el) return;
      const zoomed = Math.abs(vv.scale - 1) > 0.01; // 双指放大时不跟
      const kb = zoomed ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.style.setProperty("--scout-kb", `${Math.round(kb)}px`);
      if (zoomed) el.style.removeProperty("--scout-vh");
      else el.style.setProperty("--scout-vh", `${Math.round(vv.height)}px`);
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => {
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
    };
  }, [hidden, mini]);

  // 换页时收起面板(对话保留)。pathname 变化属于外部事件,推迟一拍再改状态
  useEffect(() => {
    const t = setTimeout(() => setOpen(false), 0);
    return () => clearTimeout(t);
  }, [pathname]);

  // 新内容来了就滚到底(用户自己往上翻了就不抢)
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, open, view]);

  const autosize = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, []);
  useEffect(() => {
    autosize();
  }, [text, autosize]);

  const isMember = info?.level === "member" && !!info.plan;
  const galaxyLocked = isMember && (info?.plan?.galaxyPerWeek ?? 0) <= 0;
  const quotaFor = (m: ScoutModelId) => info?.quota?.[m];

  function pickModel(m: ScoutModelId) {
    if (m === "galaxy" && galaxyLocked) {
      setNotice({ text: `${SCOUT_MODELS.galaxy.name} is on the Standard and Pro plans. Standard includes 1 ${SCOUT_MODELS.galaxy.name} message a week, Pro 3.`, plans: true });
      openPanel();
      return;
    }
    setNotice(null);
    setModel(m);
    ls.set(K_MODEL, m);
  }

  function newChat() {
    if (busy) return;
    setMessages([]);
    setConversation(null);
    ls.set(K_CONV, null);
    setNotice(null);
    setView("chat");
    setTimeout(() => inputRef.current?.focus(), 30);
  }

  async function openConversation(id: string) {
    if (busy) return;
    setView("chat");
    setConversation(id);
    ls.set(K_CONV, id);
    setMessages([]);
    stick.current = true;
    await load(id, true);
  }

  const patch = (id: string, fn: (m: Msg) => Msg) => setMessages((list) => list.map((m) => (m.id === id ? fn(m) : m)));

  async function send(override?: string) {
    const message = (override ?? text).trim().slice(0, MAX);
    if (message.length < 2 || busy) return;
    setNotice(null);
    setView("chat");
    openPanel();

    const current = infoRef.current ?? (await load(ls.get(K_CONV), false));
    if (!current) {
      setNotice({ text: "Scout couldn't load just now. Check your connection and try again." });
      return;
    }
    if (current.level !== "member" || !current.plan) {
      // 非会员:问题存在本机,面板里显示介绍和入会入口
      ls.set(K_DRAFT, message);
      trackEvent("scout_gate", { level: current.level, length: message.length });
      return;
    }
    const q = current.quota?.[model];
    if (q && q.remaining <= 0) {
      const name = SCOUT_MODELS[model].name;
      setNotice({
        text:
          q.limit <= 0
            ? `${name} is on the Standard and Pro plans.`
            : `That's this week's ${q.limit} ${name} ${q.limit === 1 ? "message" : "messages"}. They reset on ${resetLabel(q.resetsAt)} (00:00 UTC).`,
        plans: current.plan.id !== "pro",
      });
      return;
    }

    const userMsg: Msg = { id: nid(), role: "user", content: message };
    const botId = nid();
    setMessages((list) => [...list, userMsg, { id: botId, role: "assistant", content: "", model, streaming: true, status: "Searching the library…" }]);
    setText("");
    ls.set(K_DRAFT, null);
    setBusy(true);
    stick.current = true;
    trackEvent("scout_send", { model, length: message.length, follow_up: messages.length > 0 });

    const fail = (why: string, restore = true) => {
      setMessages((list) => list.filter((m) => m.id !== botId && m.id !== userMsg.id));
      if (restore) setText(message);
      setNotice({ text: why });
    };

    try {
      const res = await fetch("/api/scout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, model, conversation: conversation ?? undefined }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 429 && data.quota) {
          const name = SCOUT_MODELS[model].name;
          setInfo((i) => (i && i.quota ? { ...i, quota: { ...i.quota, [model]: { ...i.quota[model], remaining: 0 } } } : i));
          fail(`That's this week's ${data.quota.limit} ${name} ${data.quota.limit === 1 ? "message" : "messages"}. They reset on ${resetLabel(data.quota.resetsAt)} (00:00 UTC).`);
          setNotice((n) => (n ? { ...n, plans: data.plan !== "pro" } : n));
        } else if (res.status === 401 || res.status === 402) {
          loaded.current = false;
          infoRef.current = null;
          fail("Your session changed. Reopen Scout and try again.");
        } else if (res.status === 503) {
          fail("Scout is busy right now. Nothing was counted. Try again in a minute.");
        } else {
          fail("That didn't go through, and it wasn't counted. Try again.");
        }
        setBusy(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let finished = false;
      const handle = (line: string) => {
        if (!line.trim()) return;
        let ev: { t: string; v?: unknown; conversation?: string; quota?: Info["quota"]; incomplete?: boolean };
        try {
          ev = JSON.parse(line);
        } catch {
          return;
        }
        if (ev.t === "start" && ev.conversation) {
          setConversation(ev.conversation);
          ls.set(K_CONV, ev.conversation);
        } else if (ev.t === "status" && typeof ev.v === "string") {
          const v = ev.v;
          patch(botId, (m) => (m.content ? m : { ...m, status: v }));
        } else if (ev.t === "sources" && Array.isArray(ev.v)) {
          mergeSources(ev.v as ScoutSource[]);
        } else if (ev.t === "d" && typeof ev.v === "string") {
          const v = ev.v;
          patch(botId, (m) => ({ ...m, content: m.content + v, status: undefined }));
        } else if (ev.t === "done") {
          finished = true;
          patch(botId, (m) => ({ ...m, streaming: false, status: undefined, incomplete: !!ev.incomplete }));
          if (ev.quota) setInfo((i) => (i ? { ...i, quota: ev.quota } : i));
        } else if (ev.t === "error") {
          finished = true;
          patch(botId, (m) => ({
            ...m,
            streaming: false,
            status: undefined,
            failed: ev.v === "busy" ? "Scout is busy right now. This one wasn't counted. Try again in a minute." : "This one didn't go through and wasn't counted. Try again.",
          }));
        }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          handle(buf.slice(0, i));
          buf = buf.slice(i + 1);
        }
      }
      handle(buf);
      if (!finished) {
        patch(botId, (m) => ({
          ...m,
          streaming: false,
          status: undefined,
          failed: m.content ? undefined : "The connection dropped. If the answer finished on our side, it will be here when you reopen this conversation.",
          incomplete: !!m.content,
        }));
      }
    } catch {
      patch(botId, (m) => ({
        ...m,
        streaming: false,
        status: undefined,
        failed: m.content ? undefined : "The connection dropped. If the answer finished on our side, it will be here when you reopen this conversation.",
        incomplete: !!m.content,
      }));
    }
    setBusy(false);
    void load(null, false); // 刷新余量和对话列表
  }

  async function copy(m: Msg) {
    try {
      await navigator.clipboard.writeText(plainText(m.content, sources, location.origin));
      setCopied(m.id);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      /* 剪贴板不可用 */
    }
  }

  function minimize() {
    setOpen(false);
    setMini(true);
    ls.set(K_MINI, "1");
    trackEvent("scout_minimize", {});
  }
  function restore() {
    setMini(false);
    ls.set(K_MINI, null);
    openPanel();
    setTimeout(() => inputRef.current?.focus(), 30);
  }

  const quotaText = useMemo(() => {
    if (!isMember || !info?.quota) return null;
    const s = info.quota.solar;
    const g = info.quota.galaxy;
    return { solar: `${s.remaining}/${s.limit}`, galaxy: g.limit > 0 ? `${g.remaining}/${g.limit}` : null, resets: resetLabel(s.resetsAt) };
  }, [info, isMember]);

  if (hidden) return null;

  if (mini) {
    return (
      <button type="button" className="scout-fab" onClick={restore} aria-label={`Open ${SITE.ai.name}, the ProvenStartups AI`} title={`${SITE.ai.name} (⌘K)`}>
        <span className="scout-orb" data-size="lg" aria-hidden />
      </button>
    );
  }

  const gate = !!info && !isMember;
  const empty = messages.length === 0;
  const fromHref = `/pricing?from=${encodeURIComponent(pathname)}`;

  // 普通函数而不是组件:在渲染里现造组件会让它每次重挂(lint 也不许)
  const modelSwitch = (compact = false) => (
    <div className="scout-models" role="radiogroup" aria-label="Scout model">
      {(["solar", "galaxy"] as ScoutModelId[]).map((m) => {
        const on = model === m;
        const locked = m === "galaxy" && galaxyLocked;
        const q = quotaFor(m);
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={on}
            data-on={on ? "true" : undefined}
            data-model={m}
            className="scout-model"
            onClick={() => pickModel(m)}
            title={`${SCOUT_MODELS[m].label}: ${SCOUT_MODELS[m].tagline}${q && q.limit > 0 ? ` · ${q.remaining} of ${q.limit} left this week` : ""}`}
          >
            {locked && (
              <svg aria-hidden viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.7">
                <rect x="3" y="7" width="10" height="7" rx="2" />
                <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
              </svg>
            )}
            <ModelMark model={m} glyph={false} tone={on ? "on" : locked ? "off" : undefined} />
            {!compact && q && q.limit > 0 && <span className="mono scout-model-n">{q.remaining}</span>}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {/* 给页脚垫一段高度,输入条不压住最后几行 */}
      <div aria-hidden className="scout-spacer" />
      {open && <div className="scout-scrim" onClick={() => setOpen(false)} aria-hidden />}

      <div ref={dockRef} className="scout-dock" data-open={open ? "true" : undefined} data-busy={busy ? "true" : undefined}>
        {open && (
          <section className="scout-panel" role="dialog" aria-label={`${SITE.ai.name}, the ProvenStartups AI`}>
            <header className="scout-head">
              <span className="scout-orb" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[0.95rem] font-semibold tracking-[-0.01em] text-t1">{SITE.ai.name}</span>
                  {isMember && info?.plan && <span className="chip chip-brand">{info.plan.name}</span>}
                </div>
                <p className="truncate text-[0.72rem] text-t3">{SITE.ai.line}</p>
              </div>
              {isMember && (
                <>
                  <button type="button" className="scout-icon" onClick={newChat} disabled={busy} title="New conversation" aria-label="New conversation">
                    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                      <path d="M10 4.500v11M4.500 10h11" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="scout-icon"
                    data-on={view === "history" ? "true" : undefined}
                    onClick={() => setView((v) => (v === "history" ? "chat" : "history"))}
                    title="Past conversations"
                    aria-label="Past conversations"
                  >
                    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3.500 10a6.500 6.500 0 1 0 2-4.700M3.500 4v3h3M10 6.500V10l2.500 1.500" />
                    </svg>
                  </button>
                </>
              )}
              <button type="button" className="scout-icon" onClick={minimize} title="Shrink to a corner button" aria-label="Shrink Scout to a corner button">
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11.500 4.500v4h4M16 4l-4.500 4.500M8.500 15.500v-4h-4M4 16l4.500-4.500" />
                </svg>
              </button>
              <button type="button" className="scout-icon" onClick={() => setOpen(false)} title="Close (Esc)" aria-label="Close Scout">
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                  <path d="M5 5l10 10M15 5 5 15" />
                </svg>
              </button>
            </header>

            <div
              ref={scrollRef}
              className="scout-body"
              onScroll={(e) => {
                const el = e.currentTarget;
                stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
              }}
            >
              {view === "history" && isMember ? (
                <div className="px-1 py-1">
                  <div className="flex items-center justify-between px-2 pb-2">
                    <span className="label">Past conversations</span>
                    <button type="button" className="btn btn-sm" onClick={newChat} disabled={busy}>
                      New conversation
                    </button>
                  </div>
                  {info?.conversations?.length ? (
                    info.conversations.map((c) => (
                      <button key={c.id} type="button" className="scout-conv" data-on={c.id === conversation ? "true" : undefined} onClick={() => void openConversation(c.id)}>
                        <span className="min-w-0 flex-1 truncate text-left">{c.title}</span>
                        <span className="mono shrink-0 text-[0.66rem] text-t4">{new Date(c.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                      </button>
                    ))
                  ) : (
                    <p className="px-2 py-6 text-center text-[0.84rem] text-t3">Nothing yet. Your conversations will be listed here.</p>
                  )}
                </div>
              ) : !info && loadFailed ? (
                <div className="flex flex-col items-center gap-3 py-14 text-center text-[0.86rem] text-t2">
                  <p>Scout couldn&rsquo;t load just now.</p>
                  <button type="button" className="btn btn-sm" onClick={() => void load(ls.get(K_CONV), true)}>
                    Try again
                  </button>
                </div>
              ) : !info ? (
                <div className="flex items-center justify-center gap-2.5 py-16 text-[0.84rem] text-t3">
                  <span className="scout-dots" aria-hidden>
                    <i />
                    <i />
                    <i />
                  </span>
                  Waking Scout up…
                </div>
              ) : gate || empty ? (
                <div className="px-2 pb-1 pt-2 sm:px-3">
                  <h2 className="serif text-[1.45rem] leading-[1.15] text-t1">
                    The AI that has read <em>every breakdown</em>
                  </h2>
                  <p className="mt-2 max-w-xl text-[0.86rem] leading-relaxed text-t2">
                    Find and compare cases, pressure-test your idea, or invent new ones from patterns that already made money. Every answer cites its
                    breakdowns.
                  </p>

                  {gate && (
                    <div className="panel-club mt-4 p-4 sm:p-5">
                      {text.trim() && (
                        <p className="mb-3 text-[0.84rem] leading-relaxed text-t2">
                          <span className="text-t1">&ldquo;{text.trim().slice(0, 160)}&rdquo;</span> — we kept your question. It will be here when you come back as a member.
                        </p>
                      )}
                      <p className="text-[0.86rem] font-medium text-t1">{SITE.ai.name} comes with membership.</p>
                      {/* 三档各一行:档名、价格、每周几条(字标一眼分得出哪一档有 Galaxy) */}
                      <ul className="mt-2.5 grid gap-1.5">
                        {info.plans.map((p) => (
                          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-sheet px-3 py-2 text-[0.8rem] text-t2">
                            <span className="w-[4.4rem] font-semibold text-t1">{p.name}</span>
                            <span className="mono w-8 text-t3">${p.price}</span>
                            <span className="flex items-center gap-1.5">
                              <b className="font-semibold text-t1">{p.solarPerWeek}</b>
                              <ModelMark model="solar" glyph={false} className="text-[0.74rem]" />
                            </span>
                            {p.galaxyPerWeek > 0 && (
                              <span className="flex items-center gap-1.5">
                                <b className="font-semibold text-t1">{p.galaxyPerWeek}</b>
                                <ModelMark model="galaxy" glyph={false} className="text-[0.74rem]" />
                              </span>
                            )}
                            <span className="text-t4">/ week</span>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                        <Link href={fromHref} className="btn btn-club" data-track="join_click" data-track-placement="scout_gate">
                          <JoinLabel />
                        </Link>
                        {info.level === "guest" && (
                          <Link href={`/sign-in?redirect_url=${encodeURIComponent(pathname)}`} className="btn">
                            Sign in
                          </Link>
                        )}
                      </div>
                      <p className="mt-2.5 text-[0.74rem] text-t3">
                        {SITE.membership.lightNote} · {SITE.membership.guarantee}
                      </p>
                    </div>
                  )}

                  <div className="mt-4">
                    <span className="label">{gate ? "What members ask it" : "Start with one of these, or write your own"}</span>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {SCOUT_STARTERS.map((s) => (
                        <button
                          key={s.label}
                          type="button"
                          className="scout-starter"
                          onClick={() => {
                            setText(s.text);
                            setTimeout(() => inputRef.current?.focus(), 20);
                          }}
                        >
                          <span className="label text-brand">{s.label}</span>
                          <span className="mt-1 block text-[0.82rem] leading-snug text-t2">{s.text}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-4 px-1 py-1 sm:px-2">
                  {messages.map((m) =>
                    m.role === "user" ? (
                      <div key={m.id} className="scout-user">
                        {m.content}
                      </div>
                    ) : (
                      <div key={m.id} className="scout-bot">
                        {m.content ? (
                          <ScoutMarkdown text={m.content} sources={sources} />
                        ) : m.failed ? null : (
                          <div className="flex items-center gap-2.5 text-[0.84rem] text-t3">
                            <span className="scout-dots" aria-hidden>
                              <i />
                              <i />
                              <i />
                            </span>
                            {m.status ?? "Thinking…"}
                          </div>
                        )}
                        {m.failed && <p className="rounded-xl bg-paper-2 px-3 py-2 text-[0.82rem] text-t2">{m.failed}</p>}
                        {m.incomplete && !m.streaming && <p className="mt-2 text-[0.74rem] text-t3">The answer stopped at its length limit. Ask Scout to continue if you need the rest.</p>}
                        {!m.streaming && m.content && (
                          <div className="mt-2 flex items-center gap-3 text-[0.7rem] text-t4">
                            <ModelMark model={m.model === "galaxy" ? "galaxy" : "solar"} className="text-[0.72rem]" />
                            <button type="button" className="hover:text-brand" onClick={() => void copy(m)}>
                              {copied === m.id ? "Copied" : "Copy"}
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {notice && (
              <div className="scout-notice" role="status">
                <span className="min-w-0 flex-1">
                  {notice.text}{" "}
                  {notice.plans && (
                    <Link href="/account#plan" className="link" data-track="scout_upgrade_click">
                      See the plans
                    </Link>
                  )}
                </span>
                <button type="button" className="shrink-0 text-t3 hover:text-t1" onClick={() => setNotice(null)} aria-label="Dismiss">
                  ✕
                </button>
              </div>
            )}

            {isMember && (
              <div className="scout-foot">
                <span className="sm:hidden">
                  {modelSwitch()}
                </span>
                {quotaText && (
                  <span className="mono flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.68rem] text-t4">
                    <span className="flex items-center gap-1">
                      <ModelMark model="solar" glyph={false} className="text-[0.62rem]" /> {quotaText.solar}
                    </span>
                    {quotaText.galaxy && (
                      <span className="flex items-center gap-1">
                        <ModelMark model="galaxy" glyph={false} className="text-[0.62rem]" /> {quotaText.galaxy}
                      </span>
                    )}
                    <span>left · resets {quotaText.resets}</span>
                  </span>
                )}
              </div>
            )}
          </section>
        )}

        <div className="scout-pill-wrap">
          <span className="scout-glow" aria-hidden />
          <form
          className="scout-pill"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <button type="button" className="scout-orb-btn" onClick={() => (open ? setOpen(false) : openPanel())} aria-label={open ? "Close Scout" : "Open Scout"} aria-expanded={open}>
            <span className="scout-orb" aria-hidden />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            maxLength={MAX}
            onChange={(e) => setText(e.target.value)}
            onFocus={openPanel}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={PLACEHOLDERS[ph]}
            aria-label={`Message ${SITE.ai.name}, the ProvenStartups AI`}
            enterKeyHint="send"
            className="scout-input"
          />
          <span className="hidden shrink-0 sm:block">
            {modelSwitch(true)}
          </span>
          <button type="submit" className="scout-send" disabled={busy || text.trim().length < 2} aria-label="Send to Scout">
            {busy ? (
              <span className="scout-dots scout-dots-on" aria-hidden>
                <i />
                <i />
                <i />
              </span>
            ) : (
              <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 15.500v-11M5.500 9 10 4.500 14.500 9" />
              </svg>
            )}
          </button>
        </form>
        </div>
      </div>
    </>
  );
}
