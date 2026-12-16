import { NextResponse } from "next/server";
import { clearUnlocked } from "@/lib/cpin";

// The installed app was reopened (for example after the phone was restarted): ask for the CPIN again.
export async function GET(request: Request) {
  await clearUnlocked();
  return NextResponse.redirect(new URL("/cpin", request.url));
}
