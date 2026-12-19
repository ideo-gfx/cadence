import { NextResponse, type NextRequest } from "next/server";
import { createClient, getProfile } from "@/lib/supabase/server";
import { AUDIT_COLUMNS, canSeeAudit, changeLines, describe, isUuid, recordText, sinceFor, type AuditEntry } from "@/lib/audit";

// Downloads the audit log (same filters as the page, newest 5000). Row-level security decides what is visible.
const cell = (v: string) => {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // keep spreadsheets from running a typed formula
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: NextRequest) {
  const me = await getProfile();
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  if (!canSeeAudit(me)) return new NextResponse("Not allowed", { status: 403 });

  const sp = req.nextUrl.searchParams;
  const supabase = await createClient();
  let q = supabase.from("audit_log").select(AUDIT_COLUMNS).order("id", { ascending: false }).limit(5000);
  const cat = sp.get("cat");
  if (cat && /^[a-z]+$/.test(cat)) q = q.eq("category", cat);
  const since = sinceFor(sp.get("days") ?? undefined);
  if (since) q = q.gte("created_at", since);
  const person = sp.get("person") ?? "";
  if (isUuid(person)) q = q.or(`actor_id.eq.${person},subject_id.eq.${person}`);
  const { data, error } = await q;
  if (error) return new NextResponse("Could not read the audit log", { status: 500 });

  const lines = [["When (IST)", "Who", "Category", "Action", "Record", "Change"].map(cell).join(",")];
  for (const e of (data ?? []) as AuditEntry[]) {
    const when = new Date(e.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
    lines.push([when, e.actor_name, e.category, describe(e).label, recordText(e), changeLines(e.changes).map((l) => l.text).join("; ")].map(cell).join(","));
  }
  return new NextResponse("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="cadence-audit-log-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
