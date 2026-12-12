import { jsPDF } from "jspdf";
import { NextResponse, type NextRequest } from "next/server";
import { monthLabel } from "@/lib/attendance";
import { payslipPassword, type Line } from "@/lib/payroll";
import { createClient, getProfile } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const money = (n: number) => "Rs. " + new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/** A payslip as a password-protected PDF. Row security decides who can read the payslip. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await getProfile();
  if (!me) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { id } = await params;
  const supabase = await createClient();
  const { data: slip } = await supabase.from("payslips").select("*").eq("id", id).maybeSingle();
  if (!slip) return NextResponse.json({ error: "Payslip not found" }, { status: 404 });
  const { data: person } = await supabase.from("profiles").select("*").eq("id", slip.user_id).maybeSingle();
  const password = person ? payslipPassword(person) : null;
  if (!person || !password) return NextResponse.json({ error: "Needs an Employee ID and joining date" }, { status: 409 });
  const { data: bank } = await supabase.from("bank_details").select("*").eq("user_id", slip.user_id).maybeSingle();

  const doc = new jsPDF({ unit: "mm", format: "a4", encryption: { userPassword: password, ownerPassword: `${password}-${id}`, userPermissions: ["print"] } });
  const W = 210, L = 16, R = W - 16;
  doc.setTextColor(185, 45, 99).setFont("helvetica", "bold").setFontSize(20).text("Cadence", L, 22);
  doc.setTextColor(23, 21, 27).setFontSize(11).text("IDEO Graphics", R, 20, { align: "right" });
  doc.setFont("helvetica", "normal").setTextColor(109, 102, 112).setFontSize(10).text(`Payslip for ${monthLabel(String(slip.month).slice(0, 7))}`, R, 26, { align: "right" });
  doc.setDrawColor(229, 221, 229).line(L, 32, R, 32);

  doc.setTextColor(23, 21, 27).setFontSize(11);
  const info: [string, string][] = [
    ["Employee", person.full_name || person.email],
    ["Employee ID", person.employee_code],
    ["Designation", person.designation || "—"],
    ["Date of joining", person.joined_on ?? "—"],
    ["Paid days", `${Number(slip.working_days) - Number(slip.lop_days)} of ${Number(slip.working_days)}`],
    ["Bank", bank ? `${bank.bank_name} · ${"x".repeat(Math.max(0, bank.account_number.length - 4))}${bank.account_number.slice(-4)}` : "—"],
  ];
  info.forEach(([k, v], i) => {
    const x = i % 2 === 0 ? L : 110, y = 42 + Math.floor(i / 2) * 12;
    doc.setTextColor(109, 102, 112).setFontSize(9).text(k, x, y);
    doc.setTextColor(23, 21, 27).setFontSize(11).text(String(v), x, y + 4.5);
  });

  let y = 84;
  const table = (title: string, lines: Line[], x: number, total: number, totalLabel: string) => {
    let yy = y;
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(185, 45, 99).text(title.toUpperCase(), x, yy);
    doc.setFont("helvetica", "normal").setTextColor(23, 21, 27);
    yy += 7;
    for (const l of lines) {
      doc.setFontSize(10).text(l.name, x, yy);
      doc.text(money(Number(l.amount)), x + 80, yy, { align: "right" });
      yy += 6.5;
    }
    doc.setDrawColor(229, 221, 229).line(x, yy - 3, x + 80, yy - 3);
    doc.setFont("helvetica", "bold").text(totalLabel, x, yy + 2);
    doc.text(money(total), x + 80, yy + 2, { align: "right" });
    doc.setFont("helvetica", "normal");
    return yy;
  };
  const a = table("Earnings", slip.earnings as Line[], L, Number(slip.gross), "Gross earnings");
  const b = table("Deductions", slip.deductions as Line[], 114, Number(slip.total_deduction), "Total deductions");
  y = Math.max(a, b) + 16;
  doc.setFillColor(248, 246, 249).roundedRect(L, y, R - L, 18, 3, 3, "F");
  doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(23, 21, 27).text("Net pay", L + 6, y + 11);
  doc.setTextColor(185, 45, 99).setFontSize(14).text(money(Number(slip.net)), R - 6, y + 11.5, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(109, 102, 112).text("This is a computer-generated payslip and needs no signature.", L, 280);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const name = `payslip-${String(slip.month).slice(0, 7)}-${person.employee_code || "employee"}.pdf`;
  return new NextResponse(buf, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
