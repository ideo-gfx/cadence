import { NextResponse, type NextRequest } from "next/server";
import { getProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canHandle, type TicketCategory } from "@/lib/tickets";

// Opens a ticket attachment through a short-lived signed link, only for the person who raised it or the team handling it.
export async function GET(req: NextRequest) {
  const me = await getProfile();
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!id) return new NextResponse("Missing file", { status: 400 });
  const db = createAdminClient();
  const { data: f } = await db.from("ticket_files").select("storage_path, ticket_id").eq("id", id).maybeSingle();
  if (!f) return new NextResponse("Not found", { status: 404 });
  const { data: t } = await db.from("tickets").select("user_id, category").eq("id", f.ticket_id).maybeSingle();
  if (!t || (t.user_id !== me.id && !canHandle(me, t.category as TicketCategory))) return new NextResponse("You can't open this file.", { status: 403 });
  const { data, error } = await db.storage.from("tickets").createSignedUrl(f.storage_path, 120);
  if (error || !data) return new NextResponse("File unavailable (it may have been cleaned up).", { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
