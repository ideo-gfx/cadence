import { NextResponse } from "next/server";
import { clearUnlocked } from "@/lib/cpin";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  await clearUnlocked();
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
