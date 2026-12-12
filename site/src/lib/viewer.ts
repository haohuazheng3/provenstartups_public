import { auth, currentUser } from "@clerk/nextjs/server";
import { db, users } from "@/db";
import { eq } from "drizzle-orm";
import { SITE } from "./site";
import { claimByEmail } from "./membership";
import { captureError } from "./errors";
import { PLANS, isPlanId, type Plan, type PlanId } from "./plans";

export type ViewerLevel = "guest" | "free" | "member";

export type Viewer = {
  level: ViewerLevel;
  clerkUserId: string | null;
  email: string | null;
  isAdmin: boolean;
  /** 会员档位(light / standard / pro);非会员为 null。配额、连接器按它走(lib/plans.ts) */
  tier: PlanId | null;
  /** 三档上线前入会的老会员:保留全库导出 */
  legacyExport: boolean;
};

/** 会员的档位配置;非会员返回 null */
export function planOf(viewer: Pick<Viewer, "tier">): Plan | null {
  return viewer.tier ? PLANS[viewer.tier] : null;
}

/**
 * 本地开发专用:生产的 Clerk 密钥在 localhost 用不了,会员态的页面否则没法在本地看。
 * `next dev` 下设 DEV_VIEWER=free | member:light | member:standard | member:pro(可再加 :legacy 看老会员的导出),
 * 就不问 Clerk、直接按这个身份渲染。只认 NODE_ENV=development:线上构建里这个值是编译期常量,整段是死代码。
 */
function devViewer(): Viewer | null {
  if (process.env.NODE_ENV !== "development") return null;
  const m = (process.env.DEV_VIEWER ?? "").match(/^(free|member)(?::(light|standard|pro))?(?::(legacy))?$/);
  if (!m) return null;
  const member = m[1] === "member";
  return {
    level: member ? "member" : "free",
    clerkUserId: "dev_viewer",
    email: "dev-viewer@localhost",
    isAdmin: false,
    tier: member ? ((m[2] as PlanId | undefined) ?? "standard") : null,
    legacyExport: member && !!m[3],
  };
}

/** 读取当前访问者的访问级别(服务端)。会在首次见到已登录用户时落库。 */
export async function getViewer(): Promise<Viewer> {
  const dev = devViewer();
  if (dev) return dev;
  const { userId } = await auth();
  if (!userId) return { level: "guest", clerkUserId: null, email: null, isAdmin: false, tier: null, legacyExport: false };

  const rows = await db.select().from(users).where(eq(users.clerkUserId, userId)).limit(1);
  let row = rows[0];

  if (!row) {
    const cu = await currentUser();
    const email = cu?.emailAddresses?.[0]?.emailAddress ?? "";
    const inserted = await db
      .insert(users)
      .values({
        clerkUserId: userId,
        email,
        isAdmin: email.toLowerCase() === SITE.adminEmail,
      })
      .onConflictDoNothing()
      .returning();
    // 先付款后建号:这个邮箱可能刚以游客身份付过款(没当场登录就走了)。新账号第一次出现时去 Stripe 认领一次。
    // 只在真正插入成功的那个请求里做(并发请求 onConflictDoNothing 拿不到行),失败不挡页面。
    let claimed = false;
    if (inserted[0] && email) {
      try {
        claimed = (await claimByEmail(userId, email)) > 0;
      } catch (e) {
        await captureError(e, { route: "getViewer:claimByEmail", side: "server" });
      }
    }
    // 认领成功时权益已经写进库,插入时返回的那行是旧的,重读一次
    row =
      (claimed ? undefined : inserted[0]) ??
      (await db.select().from(users).where(eq(users.clerkUserId, userId)).limit(1))[0];
  }

  const memberActive =
    row?.plan === "member" && (!row.memberUntil || row.memberUntil > new Date());

  // 站长视为会员:否则站长在站上看不到会员态。写权益(构建配额等)仍按真实 plan 走。
  // 档位:有效会员按库里的 tier(老会员没有值的按 Light);站长自己没订阅时按 Pro,好把每一档的功能都点一遍。
  const tier: PlanId | null = memberActive ? (isPlanId(row?.tier) ? row.tier : "light") : row?.isAdmin ? "pro" : null;
  return {
    level: memberActive || !!row?.isAdmin ? "member" : "free",
    clerkUserId: userId,
    email: row?.email ?? null,
    isAdmin: !!row?.isAdmin,
    tier,
    legacyExport: !!row?.legacyExport && (memberActive || !!row?.isAdmin),
  };
}
