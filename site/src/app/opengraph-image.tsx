import { ImageResponse } from "next/og";
import { SITE } from "@/lib/site";

// 全站分享预览图。此前 og:image 完全缺失 —— 分享到 Slack/Discord/X 是一块空白,
// 外链点击率白扔。放在 app/ 根部,所有未自带 opengraph-image 的路由都继承它。
// 配色跟 globals.css 走:冷白底、电光蓝主色、绿色的钱。字体是 Poppins(站长指定的全站字)。
export const alt = `${SITE.name} — ${SITE.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// satori 只吃 TTF/OTF/WOFF(不吃 woff2);这两个是 Google Fonts 给非浏览器 UA 返回的 TTF 地址
const POPPINS = {
  600: "https://fonts.gstatic.com/s/poppins/v24/pxiByp8kv8JHgFVrLEj6V1s.ttf",
  700: "https://fonts.gstatic.com/s/poppins/v24/pxiByp8kv8JHgFVrLCz7V1s.ttf",
} as const;

// 品牌标:和 app/icon.svg 同一个形(蓝色渐变方块、三根上升的白柱、薄荷绿星芒)。satori 认 data URI 的 SVG。
const LOGO =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="t" x1="6" y1="2" x2="58" y2="64" gradientUnits="userSpaceOnUse"><stop stop-color="#5a96ff"/><stop offset="0.5" stop-color="#1f5eff"/><stop offset="1" stop-color="#1238c4"/></linearGradient></defs><rect width="64" height="64" rx="17" fill="url(#t)"/><rect x="12.5" y="39" width="9.5" height="13" rx="3.4" fill="#fff" fill-opacity="0.5"/><rect x="27.25" y="31" width="9.5" height="21" rx="3.4" fill="#fff" fill-opacity="0.78"/><rect x="42" y="24" width="9.5" height="28" rx="3.4" fill="#fff"/><path d="M46.75 5.2l1.9 5.3 5.3 1.9-5.3 1.9-1.9 5.3-1.9-5.3-5.3-1.9 5.3-1.9z" fill="#7dffc8"/></svg>'
  );

async function loadFont(url: string) {
  try {
    const res = await fetch(url, { cache: "force-cache" });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null; // 拿不到就退回系统无衬线,图照样出
  }
}

export default async function OpengraphImage() {
  const [semi, bold] = await Promise.all([loadFont(POPPINS[600]), loadFont(POPPINS[700])]);
  const fonts = [
    ...(semi ? [{ name: "Poppins", data: semi, weight: 600 as const, style: "normal" as const }] : []),
    ...(bold ? [{ name: "Poppins", data: bold, weight: 700 as const, style: "normal" as const }] : []),
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#f4f7fd",
          backgroundImage: "linear-gradient(135deg, #dfe9ff 0%, #f7faff 46%, #dff3ff 100%)",
          padding: "72px 80px",
          fontFamily: fonts.length ? "Poppins, sans-serif" : "sans-serif",
        }}
      >
        {/* 品牌行 */}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <img src={LOGO} width={52} height={52} alt="" />
          <div style={{ display: "flex", fontSize: 32, fontWeight: 600, letterSpacing: "-0.02em" }}>
            <div style={{ color: "#0c1633" }}>Proven</div>
            <div style={{ color: "#1f5eff" }}>Startups</div>
          </div>
        </div>

        {/* 主张:第二行用主色蓝 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: 72,
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
            }}
          >
            <div style={{ color: "#0c1633" }}>Give your AI startup ideas,</div>
            <div style={{ color: "#1f5eff" }}>with the receipts.</div>
          </div>
          <div style={{ fontSize: 27, fontWeight: 600, color: "#44506e", maxWidth: 900, lineHeight: 1.4 }}>
            A library of real startup breakdowns you and your AI can search. Every revenue figure
            carries an evidence grade.
          </div>
        </div>

        {/* 证据分级图例 —— 这是这个站真正的差异点 */}
        <div style={{ display: "flex", alignItems: "center", gap: 30, fontSize: 21, fontWeight: 600 }}>
          {[
            ["#10a86b", "Third-party verified"],
            ["#1f5eff", "Founder-reported"],
            ["#8b5cf6", "Creator-relayed"],
            ["#b3bdd1", "Unproven"],
          ].map(([color, label]) => (
            <div key={label} style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <div style={{ width: 13, height: 13, borderRadius: 999, background: color }} />
              <div style={{ color: "#44506e" }}>{label}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size, fonts }
  );
}
