"use client";

import type { ReactNode } from "react";
import Link from "@/components/HoverLink";

export type ScoutSource = { slug: string; name: string; amount: string | null };

/**
 * Scout 回答的渲染。模型按 Markdown 写,项目用 [[slug]] 指代 —— 这里把它换成带名字的链接。
 * 只生成 React 节点,不用 dangerouslySetInnerHTML;链接只放行 http(s) 和站内相对路径。
 * 流式输出时每来一段就整篇重新解析一次(回答最多几千字,开销可以忽略)。
 * 不复用 components/Markdown.tsx:那个是服务端组件,还会把整个博客索引打进来。
 */

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "list"; ordered: boolean; items: { text: string; sub: string[] }[] }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "code"; text: string }
  | { t: "quote"; text: string }
  | { t: "hr" };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

function parse(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) {
      i++;
      continue;
    }
    if (t.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) buf.push(lines[i++]);
      i++;
      out.push({ t: "code", text: buf.join("\n") });
      continue;
    }
    const h = t.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      out.push({ t: "h", level: h[1].length, text: h[2].replace(/\s+#+$/, "") });
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      out.push({ t: "hr" });
      i++;
      continue;
    }
    if (t.startsWith("|") && /^\|?[\s:|-]+\|?$/.test(lines[i + 1]?.trim() ?? "") && (lines[i + 1] ?? "").includes("-")) {
      const head = cells(t);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      out.push({ t: "table", head, rows });
      continue;
    }
    if (t.startsWith(">")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) buf.push(lines[i++].trim().replace(/^>\s?/, ""));
      out.push({ t: "quote", text: buf.join(" ") });
      continue;
    }
    const li = (s: string) => s.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/);
    if (li(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: { text: string; sub: string[] }[] = [];
      while (i < lines.length) {
        const m = li(lines[i]);
        if (m) {
          if (m[1].length >= 2 && items.length) items[items.length - 1].sub.push(m[3]);
          else items.push({ text: m[3], sub: [] });
          i++;
        } else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) {
          // 列表项的续行
          const last = items[items.length - 1];
          if (last.sub.length) last.sub[last.sub.length - 1] += " " + lines[i].trim();
          else last.text += " " + lines[i].trim();
          i++;
        } else break;
      }
      out.push({ t: "list", ordered, items });
      continue;
    }
    const buf: string[] = [t];
    i++;
    while (i < lines.length) {
      const n = lines[i].trim();
      if (!n || n.startsWith("#") || n.startsWith("|") || n.startsWith(">") || n.startsWith("```") || li(lines[i])) break;
      buf.push(n);
      i++;
    }
    out.push({ t: "p", text: buf.join(" ") });
  }
  return out;
}

/** 项目名太长时(带括号的副标题、破折号后的说明)只留前半截 */
export function shortName(name: string): string {
  const cut = name.split(/\s+[(—–·|]|\s-\s|:\s/)[0].trim();
  const base = cut.length >= 3 ? cut : name;
  return base.length > 40 ? base.slice(0, 38).trimEnd() + "…" : base;
}

const INLINE = /(\[\[[a-z0-9][a-z0-9-]{1,120}\]\])|(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|(\[[^\]\n]+\]\([^)\s]+\))|(\*[^*\s][^*\n]*\*)/g;

function inline(text: string, sources: Map<string, ScoutSource>, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const tok = m[0];
    const k = `${key}-${n++}`;
    if (m[1]) {
      const slug = tok.slice(2, -2);
      const src = sources.get(slug);
      out.push(
        src ? (
          <Link key={k} href={`/projects/${slug}`} className="scout-cite" title={src.name} data-track="scout_cite_click" data-track-slug={slug}>
            <span className="truncate">{shortName(src.name)}</span>
            {src.amount && <span className="mono scout-cite-amt">{src.amount}</span>}
          </Link>
        ) : (
          // 模型引了一个这一轮没给它的 slug:不给链接,只留可读的名字
          <span key={k}>{slug.replace(/-/g, " ")}</span>
        )
      );
    } else if (m[2]) {
      out.push(
        <strong key={k} className="font-semibold text-t1">
          {inline(tok.slice(2, -2), sources, k)}
        </strong>
      );
    } else if (m[3]) {
      out.push(
        <code key={k} className="mono rounded bg-paper-2 px-1 py-px text-[0.82em]">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (m[4]) {
      const mm = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      const label = mm?.[1] ?? tok;
      const href = mm?.[2] ?? "";
      if (href.startsWith("/") && !href.startsWith("//")) {
        out.push(
          <Link key={k} href={href} className="link">
            {label}
          </Link>
        );
      } else if (/^https?:\/\//i.test(href)) {
        out.push(
          <a key={k} href={href} className="link" target="_blank" rel="noopener noreferrer nofollow">
            {label}
          </a>
        );
      } else out.push(label);
    } else if (m[5]) {
      out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    }
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function ScoutMarkdown({ text, sources }: { text: string; sources: Map<string, ScoutSource> }) {
  const blocks = parse(text);
  return (
    <div className="scout-md">
      {blocks.map((b, i) => {
        const k = `b${i}`;
        switch (b.t) {
          case "h":
            return b.level <= 2 ? <h3 key={k}>{inline(b.text, sources, k)}</h3> : <h4 key={k}>{inline(b.text, sources, k)}</h4>;
          case "p":
            return <p key={k}>{inline(b.text, sources, k)}</p>;
          case "quote":
            return <blockquote key={k}>{inline(b.text, sources, k)}</blockquote>;
          case "hr":
            return <hr key={k} />;
          case "code":
            return (
              <pre key={k}>
                <code>{b.text}</code>
              </pre>
            );
          case "list": {
            const items = b.items.map((it, j) => (
              <li key={j}>
                {inline(it.text, sources, `${k}-${j}`)}
                {it.sub.length > 0 && (
                  <ul>
                    {it.sub.map((s, x) => (
                      <li key={x}>{inline(s, sources, `${k}-${j}-${x}`)}</li>
                    ))}
                  </ul>
                )}
              </li>
            ));
            return b.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>;
          }
          case "table":
            return (
              <div key={k} className="scout-table">
                <table>
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j}>{inline(c, sources, `${k}-h${j}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, x) => (
                          <td key={x}>{inline(c, sources, `${k}-${j}-${x}`)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}

/** 复制用的纯文本:[[slug]] 换成"项目名(网址)" */
export function plainText(text: string, sources: Map<string, ScoutSource>, origin: string): string {
  return text.replace(/\[\[([a-z0-9][a-z0-9-]{1,120})\]\]/g, (_, slug: string) => {
    const s = sources.get(slug);
    return s ? `${shortName(s.name)} (${origin}/projects/${slug})` : slug.replace(/-/g, " ");
  });
}
