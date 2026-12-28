import { NextResponse, type NextRequest } from "next/server";

const AUTH_COOKIE = /^sb-[a-z0-9]+-auth-token(\.\d+)?$/;
const MAX_AGE = 400 * 24 * 60 * 60;

/**
 * Re-issues the Supabase session cookies from the server. Safari caps cookies
 * written by page scripts at seven days, while cookies set by a response keep
 * their full lifetime.
 */
export function POST(request: NextRequest) {
  const response = new NextResponse(null, { status: 204 });
  for (const { name, value } of request.cookies.getAll()) {
    if (!AUTH_COOKIE.test(name)) continue;
    response.cookies.set(name, value, {
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      httpOnly: false,
      maxAge: MAX_AGE,
    });
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
