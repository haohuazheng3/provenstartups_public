import Link from "@/components/HoverLink";
import Icon from "./Icon";
import Logo from "./Logo";
import { amountOf, evidenceOf, type RowProject } from "./ProjectRow";
import { amountLabel } from "@/lib/revenue-label";
import type { Said } from "@/lib/positioning";

/**
 * 首屏右侧的示意:一扇"你的 AI"的对话窗,接上了 ProvenStartups,回答里摆的是库里的真案例。
 * 2026-12-11 站长定的切入点:人们本来就会问 AI"做什么项目",可通用 AI 只有通用答案;
 * 把库接给它,它才答得出带真数字的东西。所以首屏不再摆三张收据,摆"接上以后是什么样"。
 *
 * 2026-12-12 "Empower your AI":状态从 "Library connected" 换成 "Empowered";多画两样东西 ——
 *   · 这些案例是从多少个访谈 / 播客 / 拆解视频里来的(videos,库里的真数);
 *   · 每个案例的数字是在哪期节目、第几分几秒说出来的(said,只有时间点和节目名,由 lib/positioning.ts 的 saidOf 算出)。
 *   最后一句 AI 的话点出赋能的第二层:不止是列案例,还能在这些案例上往下想。
 *
 * 诚实边界:对话是示意(脚注写明),但里面的案例、收入数字、证据等级、时间点都是库里的真数据
 * (摆哪几个由调用方给:首页和 /connect 用 lib/demo-cases.ts,名单是 lib/site.ts 的 DEMO_PICKS),
 * 不编案例、不编数字、不编一个"AI 想出来的点子"。金额带口径("$45,000 MRR"),口径判断不了就只给数字。
 */
export default function AiChatDemo({
  rows,
  total,
  question,
  videos,
  said,
}: {
  rows: RowProject[];
  total: number;
  question?: string;
  videos?: number;
  said?: Record<string, Said>;
}) {
  const cases = rows.filter((r) => amountOf(r.revenue)).slice(0, 3);
  return (
    <div className="aichat-wrap">
      <div className="aichat-glow" aria-hidden />
      <div className="aichat">
        <div className="aichat-head">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="aichat-ai">
              <Icon name="chat" className="h-3.5 w-3.5" strokeWidth={2} />
            </span>
            <span className="text-[0.86rem] font-semibold text-t1">Your AI</span>
          </div>
          <span className="aichat-linked">
            <Icon name="bolt" strokeWidth={1.4} />
            Empowered
          </span>
        </div>

        <div className="aichat-body">
          <p className="aichat-user">{question ?? "What should I build? Only ideas with real revenue behind them."}</p>

          <div className="grid gap-1.5">
            <div className="aichat-tool">
              <Logo size={15} />
              <span>
                <b>ProvenStartups</b> · searched {total.toLocaleString("en-US")} breakdowns
              </span>
            </div>
            {!!videos && (
              <div className="aichat-tool">
                <Icon name="mic" className="h-[15px] w-[15px] shrink-0 text-brand" />
                <span>
                  from <b>{videos.toLocaleString("en-US")}</b> interviews, podcasts and video breakdowns
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
            {cases.map((p) => {
              const ev = evidenceOf(p.evidence);
              const s = said?.[p.slug];
              return (
                <Link key={p.slug} href={`/projects/${p.slug}`} className="aichat-case" data-track="hero_demo_case_click" data-track-slug={p.slug}>
                  <span className="min-w-0">
                    <span className="block truncate text-[0.9rem] font-semibold tracking-[-0.01em] text-t1">{p.name}</span>
                    <span className="block truncate text-[0.74rem] text-t3">{p.tagline}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="mono money text-[0.9rem] font-semibold">{amountLabel(p.revenue) ?? amountOf(p.revenue)}</span>
                    <span className={`ev ${ev.cls}`} title={ev.label} />
                  </span>
                  {/* 独占一行:手机上和金额挤在一起时节目名会被截掉,而"数字是在视频里说的"正是这张图要讲的事 */}
                  {s && (
                    <span className="aichat-said">
                      <Icon name="play" strokeWidth={2} />
                      <span className="truncate">
                        said at {s.at}
                        {s.show ? ` · ${s.show}` : ""}
                      </span>
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          {cases.length > 1 && <p className="aichat-reply">Each one has its source. Want a new idea built on these?</p>}
        </div>

        <div className="aichat-foot">
          <span>Illustration. The cases and figures are real.</span>
          <span className="flex items-center gap-1.5">
            <span className="app-tag" data-soft="true">
              Claude
            </span>
            <span className="app-tag" data-soft="true">
              ChatGPT
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
