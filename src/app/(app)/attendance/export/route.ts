import { NextResponse, type NextRequest } from "next/server";
import { attendanceCsv, isMonth, loadAttendance, monthOf } from "@/lib/attendance";
import { canSeeAttendance, createClient, getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";

export const dynamic = "force-dynamic";

/** The month's attendance register as CSV, for payroll. */
export async function GET(request: NextRequest) {
  const profile = await getProfile();
  if (!profile || !canSeeAttendance(profile)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const asked = request.nextUrl.searchParams.get("month") ?? undefined;
  const today = teamToday();
  const month = isMonth(asked) ? asked : monthOf(today);
  const supabase = await createClient();
  const attendance = await loadAttendance(supabase, profile, month, today);
  return new NextResponse(attendanceCsv(attendance), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cadence-attendance-${month}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
