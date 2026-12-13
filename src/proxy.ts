import { NextResponse, type NextRequest } from "next/server";

// Kiểm tra nhanh: chưa có cookie phiên thì chuyển về trang đăng nhập.
// Quyền thật vẫn được kiểm tra trong từng trang và từng hành động phía máy chủ.
export function proxy(request: NextRequest) {
  if (!request.cookies.has("sc_session")) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/admin/:path*",
};
