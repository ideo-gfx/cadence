import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clearUnlocked } from "@/lib/cpin";
import { PUSH_COOKIE } from "@/lib/push-names";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  // Stop push alerts to this device. Signing in again turns them back on.
  const jar = await cookies();
  const push = jar.get(PUSH_COOKIE)?.value;
  if (push) {
    await supabase.from("push_subscriptions").delete().eq("id", push);
    jar.delete(PUSH_COOKIE);
  }
  await supabase.auth.signOut();
  await clearUnlocked();
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
