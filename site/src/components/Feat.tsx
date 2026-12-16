import type { ReactNode } from "react";
import Icon, { type IconName } from "./Icon";

/** 图标砖:一个图标、一个短标题、至多一行小字。用来代替"一行勾 + 一长句"的权益清单。 */
export default function Feat({ icon, t, d }: { icon: IconName; t: ReactNode; d?: ReactNode }) {
  return (
    <div className="feat">
      <span className="feat-ico">
        <Icon name={icon} className="h-[1.15rem] w-[1.15rem]" />
      </span>
      <span className="min-w-0">
        <span className="feat-t">{t}</span>
        {d && <span className="feat-d">{d}</span>}
      </span>
    </div>
  );
}
