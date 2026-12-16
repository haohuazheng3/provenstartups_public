import Icon from "./Icon";
import ModelMark from "./ModelMark";
import { PLANS, planRank, type Plan, type ScoutModelId } from "@/lib/plans";
import { SITE } from "@/lib/site";

/**
 * 一档会员的 AI 额度,画出来而不是写出来(2026-12-11 站长:定价页"每一个权益都是文字,太单调")。
 * 两块模型砖(Solar / Galaxy:字标 + 大数字 + 一排格子,满格 = Pro),下面三行:问库、连接自己的 AI、整库。
 * 数字全部来自 lib/plans.ts。定价页三张卡、首页会员卡共用这一个。
 */
const APPS = ["Claude", "ChatGPT"] as const;

function Pips({ model, n, of }: { model: ScoutModelId; n: number; of: number }) {
  return (
    <span className="pips" data-model={model} aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <i key={i} data-on={i < n ? "" : undefined} />
      ))}
    </span>
  );
}

function ModelTile({ model, n }: { model: ScoutModelId; n: number }) {
  const max = model === "solar" ? PLANS.pro.solarPerWeek : PLANS.pro.galaxyPerWeek;
  const off = n === 0;
  return (
    <div className="allow-tile" data-model={model} data-off={off ? "true" : undefined}>
      <ModelMark model={model} tone={off ? "off" : undefined} />
      {off ? (
        <span className="allow-none">
          <Icon name="lock" className="h-3.5 w-3.5" />
          Not included
        </span>
      ) : (
        <>
          <span className="allow-num">
            {n}
            <small>/ week</small>
          </span>
          <Pips model={model} n={n} of={max} />
        </>
      )}
    </div>
  );
}

export default function PlanAllowance({ plan, total, className = "" }: { plan: Plan; total?: string; className?: string }) {
  const rank = planRank(plan.id) + 1;
  return (
    <div className={`allow ${className}`}>
      <div className="allow-tiles">
        <ModelTile model="solar" n={plan.solarPerWeek} />
        <ModelTile model="galaxy" n={plan.galaxyPerWeek} />
      </div>
      <ul className="allow-rows">
        <li className="allow-row">
          <span className="allow-ico">
            <Icon name="ask" />
          </span>
          {SITE.ai.askName}
          <span className="allow-val">
            <span>
              <b>{plan.askPerDay}</b> / day
            </span>
            <span className="level" aria-hidden="true">
              {[1, 2, 3].map((i) => (
                <i key={i} data-on={i <= rank ? "" : undefined} />
              ))}
            </span>
          </span>
        </li>
        <li className="allow-row" data-off={plan.connector ? undefined : "true"}>
          <span className="allow-ico">
            <Icon name="bolt" />
          </span>
          Your own AI
          <span className="allow-val">
            {plan.connector ? (
              APPS.map((a) => (
                <span key={a} className="app-tag">
                  {a}
                </span>
              ))
            ) : (
              <Icon name="lock" className="h-3.5 w-3.5" />
            )}
          </span>
        </li>
        <li className="allow-row">
          <span className="allow-ico">
            <Icon name="library" />
          </span>
          {total ? `All ${total} ideas` : "The whole library"}
          <span className="allow-val text-brand!">
            <Icon name="check" className="h-4 w-4" strokeWidth={2.2} />
          </span>
        </li>
      </ul>
    </div>
  );
}
