import Link from "@/components/HoverLink";
import Logo from "./Logo";
import Icon from "./Icon";
import { getViewer, planOf } from "@/lib/viewer";
import { SITE } from "@/lib/site";
import { EMPOWER_CTA } from "@/lib/positioning";

export default async function Header() {
  const viewer = await getViewer();

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-paper/85 backdrop-blur-md">
      {/* 窄屏收紧间距:390px 下 gap-4 会让右侧操作区溢出,整页能被横向拖动 */}
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-3 sm:gap-5 sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 text-[0.95rem] font-medium tracking-[-0.015em] text-t1"
        >
          <Logo size={26} />
          <span className="brand-word hidden sm:inline">
            Proven<span className="grad">Startups</span>
          </span>
        </Link>

        <nav className="flex items-center gap-0.5">
          {/* max-sm:px-2.5:375px 下"已登录的免费账号"一排是 标 + Ideas + Pricing + Join + Account,按默认内距会顶出屏幕 13px */}
          <Link href="/projects" className="btn btn-quiet max-sm:px-2.5">
            Ideas
          </Link>
          {/* 2026-12-11:主打"把库接给你的 AI",顶栏给它一个固定入口(窄屏放不下,首页首屏和页脚都有)。
              2026-12-12:叫法改成 "Empower your AI",前面一颗蓝色的闪电 */}
          <span className="hidden lg:inline-flex">
            <Link href="/connect" className="btn btn-quiet" data-track="connect_click" data-track-placement="header">
              <Icon name="bolt" className="h-3.5 w-3.5 text-brand" strokeWidth={2} />
              {EMPOWER_CTA}
            </Link>
          </span>
          <Link href="/pricing" className="btn btn-quiet max-sm:px-2.5" data-track="pricing_nav_click">
            Pricing
          </Link>
          {/* .btn 会压过 hidden —— 响应式显隐放在外层 span 上 */}
          <span className="hidden sm:inline-flex">
            <Link href="/how-it-works" className="btn btn-quiet">
              Method
            </Link>
          </span>
          <span className="hidden md:inline-flex">
            <Link href="/blog" className="btn btn-quiet">
              Blog
            </Link>
          </span>
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {viewer.level === "guest" ? (
            <>
              {/* 老用户换设备后要能找到登录入口(之前游客顶栏只有入会按钮) */}
              <Link href="/sign-in" className="btn btn-quiet">
                Sign in
              </Link>
              <Link href="/pricing" className="btn btn-club" data-track="join_click" data-track-placement="header">
                {SITE.membership.cta}
              </Link>
            </>
          ) : (
            <>
              {viewer.level === "member" ? (
                // 档位徽章在最窄的手机上收起:「STANDARD」比原来的徽章长,375px 下会把 Account 按钮挤出屏幕
                <span className="hidden min-[440px]:inline-flex">
                  <span className="badge-club">{planOf(viewer)?.name ?? SITE.membership.badge}</span>
                </span>
              ) : (
                <Link href="/pricing" className="btn btn-club" data-track="join_click" data-track-placement="header">
                  {SITE.membership.cta}
                </Link>
              )}
              <Link href="/account" className="btn">
                Account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
