import Icon from "./Icon";
import { SOURCE_DISCLAIMER, SOURCE_SHOWS } from "@/lib/positioning";

/**
 * 来源对照图(2026-12-12 站长定的定位:壁垒是去了常规 AI 够不着的地方)。
 * 左边一栏灰的 = AI 联网搜索本来就读的东西(网页:博客、新闻、榜单);
 * 右边一栏亮的 = 我们补上的(访谈、播客、拆解这类视频),数字全部从库里取。
 * 用在首页、/connect、/how-it-works:少字,把"我们的材料从哪来"画出来。
 *
 * 诚实边界见 lib/positioning.ts:左栏只说"AI 搜索读网页",不说我们也从网页取材(现在没有);
 * 节目名是库里确有来源视频的,带一句无隶属关系的说明。
 */
export default function SourceReach({ videos, quotes, className = "" }: { videos: number; quotes: number; className?: string }) {
  const fmt = (x: number) => x.toLocaleString("en-US");
  return (
    <div className={`reach ${className}`}>
      <div className="panel-2 p-6">
        <span className="label">What AI search reads</span>
        <div className="mt-4 grid gap-2">
          {["Blog posts", "News articles", "Top-10 idea lists"].map((t) => (
            <div key={t} className="generic-line">
              <Icon name="page" className="h-4 w-4 shrink-0 text-t4" />
              {t}
            </div>
          ))}
        </div>
        <p className="mt-4 text-[0.8rem] leading-relaxed text-t3">Pages. Every AI has the same ones.</p>
      </div>

      <div className="reach-add">
        <span className="reach-plus" aria-hidden="true">
          +
        </span>
        <div className="panel-club h-full p-6 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <span className="label text-brand">What we add</span>
            <span className="wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div className="min-w-0">
              <div className="serif grad text-[2.2rem] leading-none sm:text-[2.7rem]">{fmt(videos)}</div>
              <div className="label mt-2.5">videos worked through</div>
            </div>
            <div className="min-w-0">
              <div className="serif text-[2.2rem] leading-none text-t1 sm:text-[2.7rem]">{fmt(quotes)}</div>
              <div className="label mt-2.5">quotes timed to the second</div>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <span className="reach-kind">
              <Icon name="mic" className="h-[0.95rem] w-[0.95rem]" />
              Podcasts
            </span>
            <span className="reach-kind">
              <Icon name="play" className="h-[0.95rem] w-[0.95rem]" />
              Founder interviews
            </span>
            <span className="reach-kind">
              <Icon name="teardown" className="h-[0.95rem] w-[0.95rem]" />
              Creator breakdowns
            </span>
          </div>
          <div className="hairline my-5" />
          <p className="text-[0.78rem] leading-relaxed text-t3">
            <span className="font-medium text-t2">Including</span> {SOURCE_SHOWS.join(" · ")}
          </p>
          <p className="mt-1.5 text-[0.68rem] text-t4">{SOURCE_DISCLAIMER}</p>
        </div>
      </div>
    </div>
  );
}
