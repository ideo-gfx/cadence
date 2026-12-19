import { NextResponse, type NextRequest } from "next/server";
import { createClient, getProfile } from "@/lib/supabase/server";

// Opens a receipt through a short-lived signed link. Storage rules decide who may.
export async function GET(req: NextRequest) {
  const me = await getProfile();
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  const path = req.nextUrl.searchParams.get("path") ?? "";
  if (!path) return new NextResponse("Missing file", { status: 400 });
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("expenses").createSignedUrl(path, 60);
  if (error || !data) return new NextResponse("You can't open this file.", { status: 403 });
  return NextResponse.redirect(data.signedUrl);
}
