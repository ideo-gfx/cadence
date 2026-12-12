import { NextResponse, type NextRequest } from "next/server";
import { createClient, getProfile } from "@/lib/supabase/server";

// Opens a vault file through a short-lived signed link, and records who opened it.
export async function GET(req: NextRequest) {
  const me = await getProfile();
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  const path = req.nextUrl.searchParams.get("path") ?? "";
  const label = req.nextUrl.searchParams.get("label") ?? "";
  if (!path) return new NextResponse("Missing file", { status: 400 });
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("vault").createSignedUrl(path, 60);
  if (error || !data) return new NextResponse("You can't open this file.", { status: 403 });
  await supabase.from("vault_access_log").insert({ viewer_id: me.id, path, label });
  return NextResponse.redirect(data.signedUrl);
}
