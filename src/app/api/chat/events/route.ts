import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyChatRequest } from "@/lib/gchat";

// Google Chat calls this when someone messages or adds the Cadence bot.
// First DM = we learn their DM space and link it to their Cadence profile by work email.
export const dynamic = "force-dynamic";

type ChatEvent = {
  type?: string;
  user?: { email?: string };
  space?: { name?: string; type?: string; spaceType?: string };
  message?: { text?: string; sender?: { email?: string } };
  // Workspace add-on style payload
  chat?: {
    user?: { email?: string };
    messagePayload?: { space?: ChatEvent["space"]; message?: ChatEvent["message"] };
    addedToSpacePayload?: { space?: ChatEvent["space"] };
  };
};

const HELP = "Hi! I'm Cadence. I'll message you here with reminders (clock-in, timesheet) and updates on approvals and leave. You can switch the optional ones off in Cadence → Settings.";

export async function POST(request: NextRequest) {
  if (!(await verifyChatRequest(request.headers.get("authorization")))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as ChatEvent;
  const addon = !!body.chat;
  const email = (body.chat?.user?.email ?? body.user?.email ?? "").toLowerCase();
  const space = body.chat?.messagePayload?.space ?? body.chat?.addedToSpacePayload?.space ?? body.space;
  const isDm = space?.type === "DM" || space?.spaceType === "DIRECT_MESSAGE";

  let text = HELP;
  if (email && space?.name && isDm) {
    const db = createAdminClient();
    const { data: p } = await db.from("profiles").select("id").ilike("email", email.replace(/[\\_%]/g, "\\$&")).eq("active", true).maybeSingle();
    if (p) {
      await db.from("chat_links").upsert({ user_id: p.id, space_name: space.name }, { onConflict: "user_id" });
    } else {
      text = "I couldn't find a Cadence account for this email. Ask HR to check your work email.";
    }
  } else if (!isDm) {
    text = "Message me directly to get your Cadence reminders.";
  }
  return NextResponse.json(
    addon ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: { text } } } } } : { text },
  );
}
