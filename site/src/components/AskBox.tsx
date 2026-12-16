"use client";

import Link from "@/components/HoverLink";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SITE } from "@/lib/site";
import { trackEvent } from "./ClickTracker";

export type AskQuota = { remaining: number; limit: number };
export type AskRecent = { id: string; q: string; count: number };

const EXAMPLES = [
  "Solo founders past $10K a month with no paid ads",
  "Chrome extensions that make money",
  "Ideas a non-coder can start for under $1,000",
  "Directory sites that earn from SEO",
];

const STEPS = ["Understanding your question…", "Reading the library…", "Checking each match…"];
const DRAFT_KEY = "ps_ask_draft";

/**
 * 问库的输入框(放在筛选模块最上面,首页和目录页共用)。
 * 会员:提交后跳到 /projects?ask=<id>,那里列出全部符合的项目。
 * 非会员:输入框照样看得见、能打字,提交时交给外层弹入会对话框(onGate);问题先存在本机,入会后回来还在。
 */
export default function AskBox({
  isMember,
  total,
  quota,
  value,
  recent,
  placement,
  onGate,
}: {
  isMember: boolean;
  total: number;
  quota?: AskQuota | null;
  value?: string;
  recent?: AskRecent[];
  placement: "home" | "index";
  onGate: (q: string) => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState(value ?? "");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<{ text: string; upgrade?: boolean } | null>(null);
  // 提交后服务端回来的余量优先;否则用页面渲染时的余量。外层用 key={当前问题} 让本组件在结果页重新挂载,这些状态随之复位
  const [leftNow, setLeftNow] = useState<AskQuota | null>(null);
  const left = leftNow ?? quota ?? null;
  const inputRef = useRef<HTMLInputElement>(null);

  // 入会前打过的问题,入会回来后放回输入框(推迟一拍:effect 体内不直接 setState)
  useEffect(() => {
    if (value || !isMember) return;
    const t = setTimeout(() => {
      try {
        const d = localStorage.getItem(DRAFT_KEY);
        if (d) {
          setQ(d);
          localStorage.removeItem(DRAFT_KEY);
        }
      } catch {
        /* 本机存储不可用就算了 */
      }
    }, 0);
    return () => clearTimeout(t);
  }, [isMember, value]);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 2600);
    return () => clearInterval(t);
  }, [busy]);

  async function submit(text: string) {
    const question = text.replace(/\s+/g, " ").trim();
    if (question.length < 3 || busy) return;
    setError(null);
    if (!isMember) {
      try {
        localStorage.setItem(DRAFT_KEY, question);
      } catch {
        /* 同上 */
      }
      trackEvent("ask_gate", { placement, length: question.length });
      onGate(question);
      return;
    }
    setBusy(true);
    setStep(0);
    trackEvent("ask_submit", { placement, length: question.length });
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: question }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.id) {
        if (data.quota) setLeftNow({ remaining: data.quota.remaining, limit: data.quota.limit });
        router.push(`/projects?ask=${encodeURIComponent(data.id)}`);
        // 保持加载态直到结果页渲染出来:那时外层的 key 变了,本组件重新挂载
        return;
      }
      if (res.status === 429 && data.quota) {
        setLeftNow({ remaining: 0, limit: data.quota.limit });
        setError({
          text: `That was today's ${data.quota.limit} questions. They reset at 00:00 UTC.`,
          upgrade: data.plan !== "pro",
        });
      } else if (res.status === 401) {
        router.push(`/sign-in?redirect_url=${encodeURIComponent("/projects")}`);
        return;
      } else if (res.status === 402) {
        onGate(question);
      } else if (res.status === 503) {
        setError({ text: "Ask the library is busy right now. Nothing was counted. Try again in a minute." });
      } else {
        setError({ text: "That didn't go through, and it wasn't counted. Try again." });
      }
    } catch {
      setError({ text: "Network problem. Nothing was counted. Try again." });
    }
    setBusy(false);
  }

  const out = isMember && left != null && left.remaining <= 0;

  return (
    <div>
      <form
        className="ask-field"
        data-busy={busy ? "true" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(q);
        }}
        role="search"
        aria-label={SITE.ai.askName}
      >
        <svg aria-hidden viewBox="0 0 20 20" className="ask-spark h-[18px] w-[18px] shrink-0">
          <defs>
            <linearGradient id="ask-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#1f5eff" />
              <stop offset="1" stopColor="#44bdf7" />
            </linearGradient>
          </defs>
          <path
            fill="url(#ask-g)"
            d="M9 1.5 10.7 7.3 16.5 9 10.7 10.7 9 16.5 7.3 10.7 1.5 9 7.3 7.3ZM16 12.5l.8 2.7 2.7.8-2.7.8-.8 2.7-.8-2.7-2.7-.8 2.7-.8Z"
          />
        </svg>
        <input
          ref={inputRef}
          type="text"
          name="q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={300}
          enterKeyHint="search"
          autoComplete="off"
          placeholder={`Describe what you're looking for, e.g. "${EXAMPLES[0].toLowerCase()}"`}
          aria-label={`${SITE.ai.askName}: describe what you're looking for`}
          disabled={busy}
          className="min-w-0 flex-1 bg-transparent text-[16px] text-t1 outline-none placeholder:text-t4 disabled:opacity-70 sm:text-[0.92rem]"
        />
        <button type="submit" className="btn btn-club btn-sm shrink-0 disabled:opacity-60" disabled={busy || q.trim().length < 3 || out}>
          {busy ? "Asking…" : "Ask"}
        </button>
      </form>

      <div className="mt-2 flex min-h-[1.5rem] flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.76rem] text-t3" aria-live="polite">
        {busy ? (
          <span className="inline-flex items-center gap-2 text-t2">
            <span className="ask-dots" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            {STEPS[step]}
          </span>
        ) : error ? (
          <span className="text-t1">
            {error.text}{" "}
            {error.upgrade && (
              <Link href="/account#plan" className="link" data-track="ask_upgrade_click">
                See the plans with more
              </Link>
            )}
          </span>
        ) : (
          <>
            <span>
              <span className="font-medium text-t2">{SITE.ai.askName}.</span> Plain words in, every idea out of{" "}
              {total.toLocaleString("en-US")} that fits.
            </span>
            {isMember && left != null && (
              <span className="mono text-[0.7rem] text-t4">
                {left.remaining}/{left.limit} left today
              </span>
            )}
          </>
        )}
      </div>

      {!busy && !value && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {(recent?.length ? [] : EXAMPLES.slice(placement === "home" ? 0 : 1)).map((ex) => (
            <button
              key={ex}
              type="button"
              className="chip chip-lg chip-wrap text-left"
              onClick={() => {
                setQ(ex);
                inputRef.current?.focus();
              }}
            >
              {ex}
            </button>
          ))}
          {recent?.map((r) => (
            <Link key={r.id} href={`/projects?ask=${encodeURIComponent(r.id)}`} className="chip chip-lg chip-wrap" title="Open this result again. It doesn't count as a new question.">
              <span className="truncate">{r.q}</span>
              <span className="mono opacity-60">{r.count}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
