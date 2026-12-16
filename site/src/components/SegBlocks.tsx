import Link from "@/components/HoverLink";
import { evidenceOf } from "@/components/ProjectRow";
import { amountLabel, monthOf } from "@/lib/revenue-label";
import {
  asOf,
  CF_TEAMS,
  CF_TYPES,
  familyBreakdown,
  fmtDate,
  fmtUsd,
  isChannelSegment,
  loadSegRows,
  RC_TYPES,
  SEGMENTS,
  segRows,
  segStats,
  sortSeg,
  type SegRow,
} from "@/lib/segments";

/**
 * AEO 页的独家数据块(2026-12 底座 v3)。全部是服务端渲染的 HTML 表格 + 表下方法说明与数据日期 ——
 * AI 读的是源码里的表格,不是图。名字统一用 "ProvenStartups Index / Channel Index / Evidence Grade"。
 * 获客渠道只出汇总比例,不出"某个项目用了什么渠道"(那是会员速览卡的内容)。
 */

const TEAM: Record<string, string> = { solo: "Solo", duo: "Duo", team: "Team", company: "Company", unknown: "Not stated" };

function Method({ rows, extra }: { rows: SegRow[]; extra?: string }) {
  return (
    <p className="border-t border-line px-5 py-3 text-[0.74rem] leading-relaxed text-t4">
      Source: ProvenStartups Index, built from founder interviews and creator breakdowns; each figure is the most recent one stated
      in its source and graded by the ProvenStartups Evidence Grade.{extra ? ` ${extra}` : ""} Large companies kept as scale
      references are excluded. Data as of {fmtDate(asOf(rows))}.
    </p>
  );
}

function Money({ r }: { r: SegRow }) {
  // 口径跟着金额走("$232,237 MRR"、"$3,930 total"),否则累计总额和月收入在一列里分不清
  const amt = amountLabel(r.revenue);
  if (!amt) return <span className="text-t4">Not disclosed</span>;
  return <span className="mono money font-semibold">{amt}</span>;
}

/** 证据等级 + 来源采集月份:一个数字是谁说的、什么时候说的 */
function Ev({ e, captured }: { e: string; captured?: string | null }) {
  const ev = evidenceOf(e);
  const month = monthOf(captured);
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="inline-flex items-baseline gap-1.5">
        <span className={`ev ${ev.cls} shrink-0`} aria-hidden />
        {ev.label}
      </span>
      {month && <span className="whitespace-nowrap text-[0.74rem] text-t4">captured {month}</span>}
    </span>
  );
}

/** 一行统计:多少家、月收入中位数与四分位、单人占比、第三方核实占比 */
export async function SegStatsBlock({ id, reader = false }: { id: string; reader?: boolean }) {
  const rows = await loadSegRows();
  const s = segStats(rows, id);
  if (!s.count) return null;
  const all = [
    { v: s.count.toLocaleString("en-US"), l: "businesses in the index" },
    { v: s.median == null ? "n/a" : `${fmtUsd(s.median)}/mo`, l: `median reported revenue (n=${s.withRev})` },
    { v: `${s.soloPct}%`, l: "run by one person" },
    { v: `${s.count ? Math.round((100 * s.ev.verified) / s.count) : 0}%`, l: "third-party verified" },
  ];
  // 阅读版式:不出现 "n/a",样本 <5 的中位数不展示(样本太小的中位数对读者是噪音)
  const cells = reader ? all.filter((c, i) => c.v !== "n/a" && !(i === 1 && s.withRev < 5)) : all;
  return (
    <section className="panel my-8 overflow-hidden" aria-label={`ProvenStartups Index: ${s.label}`}>
      <div className="label border-b border-line px-5 py-3">ProvenStartups Index · {s.label}</div>
      <table className="w-full text-[0.86rem]">
        <tbody className={cells.length === 4 ? "grid grid-cols-2 sm:grid-cols-4" : cells.length === 3 ? "grid grid-cols-3" : "grid grid-cols-2"}>
          {cells.map((c, i) => (
            <tr
              key={c.l}
              className={
                cells.length === 4
                  ? `flex flex-col px-5 py-4 ${i % 2 ? "border-l border-line" : ""} ${i >= 2 ? "border-t border-line sm:border-t-0" : ""} ${i === 2 ? "sm:border-l" : ""}`
                  : `flex flex-col px-4 py-4 sm:px-5 ${i > 0 ? "border-l border-line" : ""}`
              }
            >
              <td className="serif grad text-[1.5rem] leading-none">{c.v}</td>
              <th scope="row" className="label mt-2 text-left font-normal">{c.l}</th>
            </tr>
          ))}
        </tbody>
      </table>
      {s.p25 != null && s.p75 != null && (
        <p className="border-t border-line px-5 py-3 text-[0.8rem] text-t3">
          Middle half of reported revenue: {fmtUsd(s.p25)}–{fmtUsd(s.p75)} per month. Highest: {fmtUsd(s.max)}/mo.
        </p>
      )}
      <Method rows={rows} extra={`Medians use only the ${s.withRev} businesses whose figure converts to US dollars per month.`} />
    </section>
  );
}

/** 切片里的全部项目(按月收入排序):名字、做什么、报告收入、证据等级、团队 */
/** 阅读版式里"做什么"一栏只留一句话,免得手机上被挤成一条长柱 */
function short(t: string, max = 90) {
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:—–-]+$/, "") + "…";
}

export async function SegListBlock({ id, limit = 25, reader = false }: { id: string; limit?: number; reader?: boolean }) {
  const rows = await loadSegRows();
  const list = sortSeg(segRows(rows, id));
  if (!list.length) return null;
  if (isChannelSegment(id)) {
    // 渠道切片:名单 = 每个项目用了哪些渠道,属会员内容,只说数量
    return (
      <section className="panel my-8 px-5 py-4 text-[0.88rem] text-t2" aria-label="Who is in this group">
        <p>
          {list.length} businesses in the ProvenStartups Index are in this group. Which channel each named business used is part of its
          member playbook, so the names are listed for members only.{" "}
          <Link href="/pricing?from=channel-list" data-track="aeo_channel_list_cta" className="font-medium text-brand hover:underline">
            See membership
          </Link>
        </p>
      </section>
    );
  }
  // 阅读版式只露前 8 行,其余收进"展开全部"(同一张表的下半截,HTML 里都在):人读不被长表淹没,
  // 问"有哪些"的读者和 AI 也能拿到完整名单。上限 60 行,再多就链到目录页。
  const FULL_MAX = 60;
  const shown = list.slice(0, reader ? 8 : limit);
  const more = reader ? list.slice(8, FULL_MAX) : [];
  const listed = shown.length + more.length;
  const label = SEGMENTS[id]?.label ?? id;
  // 上下两张表(前 8 行 + 展开的部分)用同一组列宽,展开后各列上下对齐
  const cols = (
    <colgroup>
      <col className="w-[22%]" />
      <col className="w-[30%]" />
      <col className="w-[17%]" />
      <col className="w-[21%]" />
      <col className="w-[10%]" />
    </colgroup>
  );
  const row = (r: SegRow) => (
    <tr key={r.slug} className="border-b border-line align-top last:border-0">
      <td className="px-4 py-2.5">
        <Link href={`/projects/${r.slug}`} data-track="aeo_list_click" className="font-medium text-t1 hover:text-brand">
          {reader ? short(r.name, 60) : r.name}
        </Link>
      </td>
      <td className="px-4 py-2.5 text-t2">{reader ? short(r.tagline) : r.tagline}</td>
      <td className="px-4 py-2.5"><Money r={r} /></td>
      <td className="px-4 py-2.5 text-t3"><Ev e={r.evidence} captured={r.captured} /></td>
      <td className="px-4 py-2.5 text-t3">{TEAM[r.teamSize ?? "unknown"] ?? r.teamSize}</td>
    </tr>
  );
  return (
    <section className="panel my-8 overflow-hidden" aria-label={`${label}: businesses in the ProvenStartups Index`}>
      <div className="label border-b border-line px-5 py-3">
        ProvenStartups Index · {label} · {list.length} {list.length === 1 ? "business" : "businesses"}
        {reader && list.length > listed ? ` · top ${listed} by reported revenue` : ""}
      </div>
      <div className="scroll-x">
        <table className={`w-full text-[0.84rem] ${reader ? "min-w-[600px]" : "min-w-[640px]"} ${more.length ? "table-fixed" : ""}`}>
          {more.length > 0 && cols}
          <thead>
            <tr className="border-b border-line bg-sheet-2 text-left">
              <th className="px-4 py-2.5 font-medium text-t1">Business</th>
              <th className="px-4 py-2.5 font-medium text-t1">What it does</th>
              <th className="px-4 py-2.5 font-medium text-t1">Reported revenue</th>
              <th className="px-4 py-2.5 font-medium text-t1">Evidence</th>
              <th className="px-4 py-2.5 font-medium text-t1">Team</th>
            </tr>
          </thead>
          <tbody>{shown.map(row)}</tbody>
        </table>
      </div>
      {more.length > 0 && (
        <details className="group border-t border-line">
          <summary className="cursor-pointer list-none px-5 py-3 text-[0.84rem] font-medium text-brand hover:underline">
            <span className="group-open:hidden">Show {more.length} more</span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <div className="scroll-x">
            <table className="w-full min-w-[600px] table-fixed text-[0.84rem]">
              {cols}
              <thead className="sr-only">
                <tr>
                  <th>Business</th>
                  <th>What it does</th>
                  <th>Reported revenue</th>
                  <th>Evidence</th>
                  <th>Team</th>
                </tr>
              </thead>
              <tbody>{more.map(row)}</tbody>
            </table>
          </div>
        </details>
      )}
      {list.length > listed && (
        <p className="border-t border-line px-5 py-3 text-[0.82rem] text-t3">
          Showing the {listed} highest by reported revenue of {list.length}.{" "}
          <Link href="/projects" className="link">Browse the full index →</Link>
        </p>
      )}
      <Method rows={rows} />
    </section>
  );
}

/** 月收入分档表 */
export async function SegBandsBlock({ id }: { id: string }) {
  const rows = await loadSegRows();
  const s = segStats(rows, id);
  if (!s.withRev) return null;
  return (
    <section className="panel my-8 overflow-hidden" aria-label={`Reported monthly revenue: ${s.label}`}>
      <div className="label border-b border-line px-5 py-3">ProvenStartups Index · reported monthly revenue · {s.label}</div>
      <table className="w-full text-[0.86rem]">
        <thead>
          <tr className="border-b border-line bg-sheet-2 text-left">
            <th className="px-5 py-2.5 font-medium text-t1">Monthly revenue band</th>
            <th className="px-5 py-2.5 text-right font-medium text-t1">Businesses</th>
            <th className="px-5 py-2.5 text-right font-medium text-t1">Share</th>
          </tr>
        </thead>
        <tbody>
          {s.bands.map((b) => (
            <tr key={b.label} className="border-b border-line last:border-0">
              <td className="px-5 py-2.5 text-t2">{b.label}</td>
              <td className="mono px-5 py-2.5 text-right text-t1">{b.n}</td>
              <td className="mono px-5 py-2.5 text-right text-t3">{Math.round((100 * b.n) / s.withRev)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Method rows={rows} extra={`Shares are of the ${s.withRev} businesses (of ${s.count}) whose figure converts to US dollars per month.`} />
    </section>
  );
}

/** ProvenStartups Channel Index:切片里用到各类获客渠道的项目比例(只出汇总) */
export async function SegChannelsBlock({ id, top = 10 }: { id: string; top?: number }) {
  const rows = await loadSegRows();
  const s = segStats(rows, id);
  const fams = familyBreakdown(segRows(rows, id)).slice(0, top);
  if (!fams.length) return null;
  return (
    <section className="panel my-8 overflow-hidden" aria-label={`ProvenStartups Channel Index: ${s.label}`}>
      <div className="label border-b border-line px-5 py-3">ProvenStartups Channel Index · {s.label} · {s.count} businesses</div>
      <div className="scroll-x">
        <table className="w-full min-w-[520px] text-[0.86rem]">
          <thead>
            <tr className="border-b border-line bg-sheet-2 text-left">
              <th className="px-5 py-2.5 font-medium text-t1">Acquisition channel</th>
              <th className="px-5 py-2.5 text-right font-medium text-t1">Businesses using it</th>
              <th className="px-5 py-2.5 text-right font-medium text-t1">Share</th>
              <th className="px-5 py-2.5 text-right font-medium text-t1">Median revenue of those businesses</th>
            </tr>
          </thead>
          <tbody>
            {fams.map((f) => (
              <tr key={f.name} className="border-b border-line last:border-0">
                <td className="px-5 py-2.5 text-t2">{f.name}</td>
                <td className="mono px-5 py-2.5 text-right text-t1">{f.n}</td>
                <td className="mono px-5 py-2.5 text-right text-t3">{f.pct}%</td>
                <td className="mono px-5 py-2.5 text-right text-t3">{f.median == null ? "n/a" : `${fmtUsd(f.median)}/mo`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Method
        rows={rows}
        extra="Channels are the acquisition channels each business's source describes, grouped into 20 families; one business can use several, so shares add up to more than 100%. Medians need at least five reported figures."
      />
    </section>
  );
}

/** 多个切片并排对比 */
export async function SegCompareBlock({ ids }: { ids: string[] }) {
  const rows = await loadSegRows();
  const stats = ids.filter((id) => SEGMENTS[id]).map((id) => segStats(rows, id));
  if (!stats.length) return null;
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "n/a");
  return (
    <section className="panel my-8 overflow-hidden" aria-label="ProvenStartups Index comparison">
      <div className="label border-b border-line px-5 py-3">ProvenStartups Index · side by side</div>
      <div className="scroll-x">
        <table className="w-full min-w-[620px] text-[0.84rem]">
          <thead>
            <tr className="border-b border-line bg-sheet-2 text-left">
              <th className="px-4 py-2.5 font-medium text-t1">Group</th>
              <th className="px-4 py-2.5 text-right font-medium text-t1">Businesses</th>
              <th className="px-4 py-2.5 text-right font-medium text-t1">Median revenue</th>
              <th className="px-4 py-2.5 text-right font-medium text-t1">$1K+/mo</th>
              <th className="px-4 py-2.5 text-right font-medium text-t1">$10K+/mo</th>
              <th className="px-4 py-2.5 text-right font-medium text-t1">Solo</th>
              <th className="px-4 py-2.5 text-right font-medium text-t1">Verified</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.id} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5 text-t1">{s.label}</td>
                <td className="mono px-4 py-2.5 text-right">{s.count}</td>
                <td className="mono px-4 py-2.5 text-right">{s.median == null ? "n/a" : `${fmtUsd(s.median)}/mo`}</td>
                <td className="mono px-4 py-2.5 text-right">{pct(s.over1k, s.withRev)}</td>
                <td className="mono px-4 py-2.5 text-right">{pct(s.over10k, s.withRev)}</td>
                <td className="mono px-4 py-2.5 text-right">{s.soloPct}%</td>
                <td className="mono px-4 py-2.5 text-right">{pct(s.ev.verified, s.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Method
        rows={rows}
        extra="Median and $1K+/$10K+ shares use only businesses whose figure converts to US dollars per month; medians need at least 5 such figures."
      />
    </section>
  );
}

/** 证据等级构成表 */
export async function SegEvidenceBlock({ id }: { id: string }) {
  const rows = await loadSegRows();
  const s = segStats(rows, id);
  if (!s.count) return null;
  const lines: [string, string, number][] = [
    ["Third-party verified", "A public dashboard, filing, marketplace listing or payment-processor screen anyone can check", s.ev.verified],
    ["Founder-reported", "The founder states the figure in an interview or post; not independently checked", s.ev.founder],
    ["Creator-relayed", "A creator or journalist repeats the figure; the founder is not quoted directly", s.ev.creator],
    ["Unproven", "Potential or estimate; no stated revenue", s.ev.unverified],
  ];
  return (
    <section className="panel my-8 overflow-hidden" aria-label={`ProvenStartups Evidence Grade: ${s.label}`}>
      <div className="label border-b border-line px-5 py-3">ProvenStartups Evidence Grade · {s.label} · {s.count} businesses</div>
      <table className="w-full text-[0.86rem]">
        <thead>
          <tr className="border-b border-line bg-sheet-2 text-left">
            <th className="px-5 py-2.5 font-medium text-t1">Grade</th>
            <th className="px-5 py-2.5 font-medium text-t1">What it means</th>
            <th className="px-5 py-2.5 text-right font-medium text-t1">Businesses</th>
            <th className="px-5 py-2.5 text-right font-medium text-t1">Share</th>
          </tr>
        </thead>
        <tbody>
          {lines.map(([g, d, n]) => (
            <tr key={g} className="border-b border-line align-top last:border-0">
              <td className="whitespace-nowrap px-5 py-2.5 font-medium text-t1">{g}</td>
              <td className="px-5 py-2.5 text-t3">{d}</td>
              <td className="mono px-5 py-2.5 text-right">{n}</td>
              <td className="mono px-5 py-2.5 text-right text-t3">{Math.round((100 * n) / s.count)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Method rows={rows} />
    </section>
  );
}

/** Idea Check 入口:GET /idea-check?q= (纯库内检索,不调任何 AI 接口) */
export function IdeaCheckForm({ placeholder = "e.g. AI resume builder, habit tracker, Notion templates", q }: { placeholder?: string; q?: string }) {
  return (
    <form action="/idea-check" method="get" className="panel-club my-8 p-5 sm:p-6" role="search" aria-label="ProvenStartups Idea Check">
      <label htmlFor="idea-check-q" className="h-sec block text-[1.15rem] text-t1">
        Check your own idea against the ProvenStartups Index
      </label>
      <p className="mt-1.5 text-[0.86rem] text-t3">
        Type the idea in a few words. You get every business in the index that already does it, what they report earning, and how solid the evidence is.
      </p>
      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
        <input
          id="idea-check-q"
          name="q"
          required
          maxLength={80}
          defaultValue={q}
          placeholder={placeholder}
          className="min-w-0 flex-1 rounded-xl border border-line bg-sheet px-4 py-2.5 text-[0.95rem] text-t1 outline-none focus:border-brand"
        />
        <button type="submit" className="btn btn-club" data-track="idea_check_submit">
          Run Idea Check
        </button>
      </div>
    </form>
  );
}

/** Revenue Check 入口:GET /revenue-check?type=&mrr= */
export function RevenueCheckForm({ type = "saas-solo" }: { type?: string }) {
  return (
    <form action="/revenue-check" method="get" className="panel-club my-8 p-5 sm:p-6" aria-label="ProvenStartups Revenue Check">
      <p className="h-sec text-[1.15rem] text-t1">Check your own monthly revenue against the ProvenStartups Index</p>
      <p className="mt-1.5 text-[0.86rem] text-t3">
        Pick the kind of business and enter monthly revenue in US dollars. You get your percentile among businesses of that kind that report a monthly figure.
      </p>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-[1fr_10rem_auto]">
        <label className="sr-only" htmlFor="rc-type">Business type</label>
        <select id="rc-type" name="type" defaultValue={type} className="rounded-xl border border-line bg-sheet px-3 py-2.5 text-[0.92rem] text-t1">
          {RC_TYPES.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="rc-mrr">Monthly revenue in USD</label>
        <input id="rc-mrr" name="mrr" type="number" min={1} max={100000000} required placeholder="e.g. 1000" className="rounded-xl border border-line bg-sheet px-3 py-2.5 text-[0.92rem] text-t1" />
        <button type="submit" className="btn btn-club" data-track="revenue_check_submit">Run Revenue Check</button>
      </div>
    </form>
  );
}

/** Channel Finder 入口:GET /channel-finder?type=&team= */
export function ChannelFinderForm({ type = "saas", team = "any" }: { type?: string; team?: string }) {
  return (
    <form action="/channel-finder" method="get" className="panel-club my-8 p-5 sm:p-6" aria-label="ProvenStartups Channel Finder">
      <p className="h-sec text-[1.15rem] text-t1">Find the channels businesses like yours actually used</p>
      <p className="mt-1.5 text-[0.86rem] text-t3">
        Pick your type of business and team size. You get the ProvenStartups Channel Index for that group: which channel families they used and what those businesses report earning.
      </p>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-[1fr_11rem_auto]">
        <label className="sr-only" htmlFor="cf-type">Business type</label>
        <select id="cf-type" name="type" defaultValue={type} className="rounded-xl border border-line bg-sheet px-3 py-2.5 text-[0.92rem] text-t1">
          {CF_TYPES.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="cf-team">Team size</label>
        <select id="cf-team" name="team" defaultValue={team} className="rounded-xl border border-line bg-sheet px-3 py-2.5 text-[0.92rem] text-t1">
          {CF_TEAMS.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
        <button type="submit" className="btn btn-club" data-track="channel_finder_submit">Find channels</button>
      </div>
    </form>
  );
}

/** 正文/首屏占位 → 组件 */
export function segEmbed(slot: string, opts: { reader?: boolean } = {}) {
  const [name, arg = ""] = slot.split(":");
  switch (name) {
    case "seg-stats":
      return <SegStatsBlock id={arg} reader={opts.reader} />;
    case "seg-list":
      return <SegListBlock id={arg} reader={opts.reader} />;
    case "seg-bands":
      return <SegBandsBlock id={arg} />;
    case "seg-channels":
      return <SegChannelsBlock id={arg} />;
    case "seg-compare":
      return <SegCompareBlock ids={arg.split(",")} />;
    case "seg-evidence":
      return <SegEvidenceBlock id={arg} />;
    case "ideacheck":
      return <IdeaCheckForm q={arg ? arg.replace(/-/g, " ") : undefined} />;
    case "revenuecheck":
      return <RevenueCheckForm type={arg || undefined} />;
    case "channelfinder": {
      const [t, tm] = arg.split("+");
      return <ChannelFinderForm type={t || undefined} team={tm || undefined} />;
    }
    default:
      return null;
  }
}
