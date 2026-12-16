import Feat from "./Feat";
import { EMPOWER_GAINS } from "@/lib/positioning";

/**
 * "赋能你的 AI"带来的三样东西(2026-12-12 站长定):不只是多给它一批点子,而是让它有更多真材料可以组合(更有新意),
 * 并且每个说法都落在案例、数字、出处上(经得起推敲)。三块图标砖,文案在 lib/positioning.ts。
 */
export default function EmpowerGains({ total, stacked = false, className = "" }: { total: number; stacked?: boolean; className?: string }) {
  const t = total.toLocaleString("en-US");
  return (
    <div className={`grid gap-x-8 gap-y-5 ${stacked ? "" : "sm:grid-cols-3"} ${className}`}>
      {EMPOWER_GAINS.map((g) => (
        <Feat key={g.t} icon={g.icon} t={g.t} d={g.d.replace("{total}", t)} />
      ))}
    </div>
  );
}
