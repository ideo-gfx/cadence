import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// /api/cron checks its own CRON_SECRET instead of a sign-in.
// People are signed out this long after they sign in (owner chose 3 days, 2026-12-16).
const SESSION_HOURS = 72; // 3 days
const STARTED_COOKIE = "cadence_session_started";

const PUBLIC_PATHS = ["/login", "/auth", "/api/cron", "/manifest.webmanifest"];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));
  // Refreshes an expiring session. getClaims verifies the token locally when
  // the project uses signing keys, so most requests skip a call to Supabase Auth.
  const { data } = await supabase.auth.getClaims();

  const startedRaw = request.cookies.get(STARTED_COOKIE)?.value;
  const started = startedRaw ? Number(startedRaw) : NaN;

  if (data?.claims) {
    if (Number.isFinite(started) && Date.now() - started > SESSION_HOURS * 3600_000) {
      // Session is older than the cap: sign out and ask for a fresh sign-in.
      await supabase.auth.signOut();
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      const redirect = NextResponse.redirect(url);
      response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      redirect.cookies.delete(STARTED_COOKIE);
      return redirect;
    }
    if (!Number.isFinite(started)) {
      // First request after sign-in (or a session from before this rule): start the clock.
      response.cookies.set(STARTED_COOKIE, String(Date.now()), {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    }
  } else if (startedRaw) {
    // Signed out: forget the old clock so the next sign-in starts a new one.
    response.cookies.delete(STARTED_COOKIE);
  }

  if (!data?.claims && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return response;
}
