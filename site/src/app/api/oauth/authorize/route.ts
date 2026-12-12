import { NextRequest, NextResponse } from "next/server";
import { captureError } from "@/lib/errors";
import { getViewer, planOf } from "@/lib/viewer";
import { checkAuthorize, createCode, redirectWith } from "@/lib/connector/oauth";

/**
 * 同意页(/oauth/authorize)的表单提交到这里。点 Allow → 发授权码、跳回对方应用;点 Cancel → 带 access_denied 跳回。
 * 所有参数重新校验一遍(隐藏字段是用户浏览器发来的,不可信);必须是本站页面发起、且已登录、且档位带连接器。
 */
function backToPage(req: NextRequest, form: FormData): NextResponse {
  const qs = new URLSearchParams();
  for (const k of ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope", "resource"]) {
    const v = form.get(k);
    if (typeof v === "string" && v) qs.set(k, v);
  }
  return NextResponse.redirect(new URL(`/oauth/authorize?${qs.toString()}`, req.url), 303);
}

export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "bad_origin" }, { status: 403 });
    const site = req.headers.get("sec-fetch-site");
    if (!origin && site && site !== "same-origin") return NextResponse.json({ error: "bad_origin" }, { status: 403 });

    const form = await req.formData();
    const q: Record<string, unknown> = {};
    for (const [k, v] of form) if (typeof v === "string") q[k] = v;

    const iss = req.nextUrl.origin;
    const check = await checkAuthorize(q, iss);
    if (!check.ok) return check.fatal ? backToPage(req, form) : NextResponse.redirect(check.redirect, 303);

    const { params } = check;
    if (form.get("decision") !== "allow") {
      return NextResponse.redirect(redirectWith(params.redirectUri, { error: "access_denied", error_description: "The member declined the connection.", state: params.state, iss }), 303);
    }

    // 没登录、不是会员、档位不带连接器:回同意页,那里各有各的说明
    const viewer = await getViewer();
    const plan = planOf(viewer);
    if (!viewer.clerkUserId || viewer.level !== "member" || !plan?.connector) return backToPage(req, form);

    const code = await createCode(viewer.clerkUserId, params);
    return NextResponse.redirect(redirectWith(params.redirectUri, { code, state: params.state, iss }), 303);
  } catch (e) {
    await captureError(e, { route: "/api/oauth/authorize", side: "server" });
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
