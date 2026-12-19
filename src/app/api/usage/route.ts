import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { isTrackable, usageEnv } from "@/lib/usage";

type In = { kind?: string; path?: string; from?: string; target?: string; x?: number; y?: number; desktop?: boolean };

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.slice(0, max) : null);

// Receives batches of page views and clicks from the signed-in app. Anything on a
// private screen is dropped here too, so a bad client cannot store it.
export async function POST(req: Request) {
  const profile = await getProfile();
  if (!profile) return new NextResponse(null, { status: 204 });
  let body: { session?: string; events?: In[] };
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const env = usageEnv();
  const rows = (Array.isArray(body.events) ? body.events : [])
    .slice(0, 40)
    .filter((e) => (e.kind === "view" || e.kind === "click" || e.kind === "rage") && typeof e.path === "string" && isTrackable(e.path))
    .map((e) => ({
      env,
      user_id: profile.id,
      role: profile.role,
      session_id: clean(body.session, 40) ?? "",
      kind: e.kind as string,
      path: (e.path as string).split("?")[0].slice(0, 120),
      from_path: e.from && isTrackable(e.from) ? e.from.split("?")[0].slice(0, 120) : null,
      target: clean(e.target, 60),
      x_pm: Number.isFinite(e.x) ? Math.max(0, Math.min(1000, Math.round(e.x as number))) : null,
      y_px: Number.isFinite(e.y) ? Math.max(0, Math.min(20000, Math.round(e.y as number))) : null,
      desktop: e.desktop !== false,
    }));
  if (rows.length) {
    try {
      await createAdminClient().from("usage_events").insert(rows);
    } catch {
      // Tracking must never get in the way of the app.
    }
  }
  return new NextResponse(null, { status: 204 });
}
