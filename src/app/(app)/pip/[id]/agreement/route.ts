import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { isLeadership, type Pip, type PipDeliverable, type PipGoal } from "@/lib/pip";
import { buildPipAgreement } from "@/lib/pip-pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The digitally signed agreement, for the people the acceptance email goes to. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await getProfile();
  if (!me) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { id } = await params;
  const db = createAdminClient();
  const { data } = await db.from("pips").select("*").eq("id", id).maybeSingle();
  const pip = data as Pip | null;
  if (!pip || !pip.accepted_at) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!(pip.employee_id === me.id || pip.manager_id === me.id || me.is_hr || isLeadership(me))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [{ data: goals }, { data: dels }, { data: people }, { data: lead }] = await Promise.all([
    db.from("pip_goals").select("*").eq("pip_id", id).order("position"),
    db.from("pip_deliverables").select("*").eq("pip_id", id).order("position"),
    db.from("profiles").select("id, full_name, email, designation, employee_code").in("id", [pip.employee_id, pip.manager_id].filter(Boolean) as string[]),
    db.from("profiles").select("full_name, email, designation").eq("role", "executive").eq("active", true),
  ]);
  const emp = people?.find((p) => p.id === pip.employee_id);
  const mgr = people?.find((p) => p.id === pip.manager_id);
  if (!emp) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const pdf = buildPipAgreement(pip, { full_name: emp.full_name, email: emp.email, designation: emp.designation ?? undefined, employee_code: emp.employee_code ?? undefined },
    mgr ? { full_name: mgr.full_name, email: mgr.email, designation: mgr.designation ?? undefined } : null,
    (lead ?? []).map((l) => ({ full_name: l.full_name, email: l.email, designation: l.designation ?? undefined })), (goals ?? []) as PipGoal[], (dels ?? []) as PipDeliverable[]);
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="PIP-Agreement-${String(emp.full_name).replace(/[^\w]+/g, "-")}.pdf"` },
  });
}
