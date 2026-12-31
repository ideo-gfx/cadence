"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Badge, Button, Card, Checkbox, DateField, Field, Icon, Input, Notice, cx } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { ALLOWED, MAX_BYTES, fileHref } from "@/lib/vault";
import { isOpen, progress, slotLabel, type Company, type Item, type Joining, type Slot } from "@/lib/joining";
import { removeCompany, removeItem, saveCompany, saveDetails, saveEmployeeId, saveItem, submitForm, type Result } from "./actions";

const STEPS = ["ID proofs", "Education", "Experience", "IDEO letter", "Review & submit"];

/** Each row on a step registers how to save itself; moving to another step saves them all. */
type Saver = () => Promise<Result | null>;
type Wizard = {
  add: (s: Saver) => () => void;
  fail: (m: string) => void;
  /** Saves every row on screen; the first problem, or "". */
  flush: () => Promise<string>;
  uploading: (change: 1 | -1) => void;
};
const Savers = createContext<Wizard>({ add: () => () => {}, fail: () => {}, flush: async () => "", uploading: () => {} });

function useSaver(save: Saver) {
  const { add } = useContext(Savers);
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => add(() => latest.current()), [add]);
}

/** Blank is null; anything that isn't a plain amount is undefined, so it is never saved as blank. */
const money = (v: string) => {
  const t = v.replace(/[,\s₹]/g, "");
  if (!t) return null;
  return /^\d{1,11}(\.\d{1,2})?$/.test(t) ? Number(t) : undefined;
};
const yearOf = (v: string) => {
  if (!v) return null;
  return /^\d{4}$/.test(v) && Number(v) >= 1950 && Number(v) <= 2100 ? Number(v) : undefined;
};
const bad = (message: string): Result => ({ ok: false, message });
const BAD_CTC = "Type the CTC as a number, for example 840000.";
const BAD_YEAR = "Type the year with four digits, for example 2018.";
const OFFLINE = "Couldn't save. Check your connection and try again.";
const read = (form: HTMLFormElement | null) => {
  const f = form ? new FormData(form) : new FormData();
  return (k: string) => String(f.get(k) ?? "").trim();
};

/** "set" is on the profile, "waiting" needs an admin, "blocked" has another profile change pending. */
export type EmployeeId = { value: string; state: "open" | "set" | "waiting" | "blocked" };

export function JoiningWizard({ data, employeeId }: { data: Joining; employeeId: EmployeeId }) {
  const [empId, setEmpId] = useState(employeeId);
  const { form, items } = data;
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [uploads, setUploads] = useState(0);
  const savers = useRef(new Set<Saver>());
  const [ctx] = useState<Wizard>(() => ({
    add: (s: Saver) => {
      savers.current.add(s);
      return () => void savers.current.delete(s);
    },
    fail: (m: string) => setError(m),
    uploading: (change) => setUploads((n) => n + change),
    flush: async () => {
      let problem = "";
      try {
        // One at a time: rows of the same form lock each other in the database.
        for (const s of savers.current) {
          const r = await s();
          if (r && !r.ok) problem = r.message;
        }
      } catch {
        problem = OFFLINE;
      }
      return problem;
    },
  }));

  async function go(to: number) {
    setBusy(true);
    setError("");
    const problem = await ctx.flush();
    setBusy(false);
    if (problem) return setError(problem);
    setSavedAt(new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }));
    setStep(to);
    window.scrollTo({ top: 0 });
  }

  const returned = items.filter((i) => i.status === "returned");
  return (
    <Savers.Provider value={ctx}>
      <div className="max-w-6xl space-y-4">
        {form.status === "returned" && (
          <Notice tone={returned.length ? "danger" : "success"}>
            {returned.length
              ? `HR sent ${returned.length === 1 ? "a file" : `${returned.length} files`} back. Upload again, then submit from the last step.`
              : "Fixed. Submit again from the last step."}
          </Notice>
        )}
        <Card className="flex items-center gap-3 overflow-x-auto p-4">
          {STEPS.map((s, i) => (
            <button key={s} type="button" disabled={busy || uploads > 0} onClick={() => go(i)} className="flex shrink-0 flex-1 items-center gap-2 text-sm">
              <span className={cx("grid size-6 place-items-center rounded-full border text-xs font-semibold",
                i === step ? "border-primary bg-primary text-on-brand" : "border-line-interactive text-muted")}>{i + 1}</span>
              <span className={i === step ? "text-fg" : "text-muted"}>{s}</span>
            </button>
          ))}
        </Card>

        {step === 0 && <IdStep data={data} />}
        {step === 1 && <EducationStep data={data} />}
        {step === 2 && <ExperienceStep data={data} />}
        {step === 3 && <IdeoStep data={data} empId={empId} onSaved={setEmpId} />}
        {step === 4 && <ReviewStep data={data} needsId={empId.state === "open"} goTo={go} />}

        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {step > 0 ? <Button type="button" variant="secondary" disabled={busy || uploads > 0} onClick={() => go(step - 1)}><Icon name="arrow-left" size={16} />Back</Button> : <span />}
          <div className="flex items-center gap-3">
            {savedAt && <span className="text-xs text-muted">Draft saved {savedAt}</span>}
            {step < 4 && <Button type="button" disabled={busy || uploads > 0} onClick={() => go(step + 1)}>{busy ? "Saving…" : "Save and continue"}<Icon name="arrow-right" size={16} /></Button>}
          </div>
        </div>
        <p className="text-xs text-muted">{isOpen(form) ? "Files are locked once you submit." : "Only the files HR sent back can be changed."}</p>
      </div>
    </Savers.Provider>
  );
}

const editableItem = (data: Joining, item?: Item) => isOpen(data.form) || (!!item && (item.status === "returned" || item.status === "draft"));

type Details = { title: string; org: string; year: number | null | undefined };

/** Upload or replace one file. The details typed beside it are saved with it. */
function FileBox({ data, slot, item, companyId = null, label, details }: {
  data: Joining; slot: Slot; item?: Item; companyId?: string | null; label: string; details: () => Details;
}) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { fail, uploading } = useContext(Savers);
  const can = editableItem(data, item);

  async function upload(file: File) {
    fail("");
    if (!ALLOWED.includes(file.type)) return fail("Use a PDF, JPG or PNG file.");
    if (file.size > MAX_BYTES) return fail("The file is over 10 MB.");
    // Read what was typed now: the row may be gone by the time the file is up.
    const typed = details();
    const { year } = typed;
    if (year === undefined) return fail(BAD_YEAR);
    setBusy(true);
    uploading(1);
    try {
      const storage = createClient().storage.from("vault");
      const path = `${data.form.user_id}/joining/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_").replace(/\.{2,}/g, ".")}`;
      const up = await storage.upload(path, file, { contentType: file.type });
      if (up.error) fail(up.error.message);
      else {
        const res = await saveItem({ slot, id: item?.id ?? null, companyId, ...typed, year, path, fileName: file.name });
        if (!res.ok) {
          fail(res.message);
          await storage.remove([path]);
        } else {
          if (item?.storage_path) await storage.remove([item.storage_path]);
        }
      }
    } catch {
      fail(OFFLINE);
    } finally {
      setBusy(false);
      uploading(-1);
    }
  }

  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-fg-secondary">{label}</p>
      <div className={cx("flex min-h-10 items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm",
        item?.status === "returned" ? "border-warning" : item?.storage_path ? "border-control-line" : "border-dashed border-line-interactive")}>
        {item?.storage_path ? (
          <a href={fileHref(item.storage_path, label)} target="_blank" rel="noreferrer" className="min-w-0 truncate text-fg hover:underline">
            <Icon name="square-check" size={16} className="mr-1 inline align-[-3px] text-success" />{item.file_name}
          </a>
        ) : <span className="truncate text-muted">PDF, JPG or PNG, 10 MB</span>}
        {can && (
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Uploading…" : item?.storage_path ? "Replace" : "Upload"}
          </Button>
        )}
      </div>
      <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png" aria-label={label} className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      {item?.status === "returned" && <p className="mt-1.5 text-xs text-warning">HR: {item.hr_note}</p>}
      {item?.status === "verified" && <p className="mt-1.5 text-xs text-success">Verified</p>}
    </div>
  );
}

const find = (data: Joining, slot: Slot, companyId: string | null = null) => data.items.find((i) => i.slot === slot && i.company_id === companyId);

function IdStep({ data }: { data: Joining }) {
  const blank = () => ({ title: "", org: "", year: null });
  return (
    <Card className="p-5">
      <h3 className="font-semibold text-fg">ID proofs</h3>
      <p className="mb-4 text-sm text-muted">Upload a masked Aadhaar (first 8 digits hidden). You can download it from the UIDAI site.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <FileBox data={data} slot="aadhaar" item={find(data, "aadhaar")} label="Aadhaar (required)" details={blank} />
        <FileBox data={data} slot="passport" item={find(data, "passport")} label="Passport (if you have one)" details={blank} />
      </div>
    </Card>
  );
}

function EducationRow({ data, slot, optional }: { data: Joining; slot: Slot; optional?: boolean }) {
  const item = find(data, slot);
  const ref = useRef<HTMLFormElement>(null);
  const details = () => {
    const v = read(ref.current);
    return { title: "", org: v("org"), year: yearOf(v("year")) };
  };
  const can = editableItem(data, item);
  useSaver(async () => {
    const d = details();
    const { year } = d;
    if (!can || (!item && !d.org && year === null)) return null;
    if (year === undefined) return bad(BAD_YEAR);
    return saveItem({ slot, id: item?.id ?? null, companyId: null, ...d, year, path: null, fileName: null });
  });
  return (
    <form ref={ref} onSubmit={(e) => e.preventDefault()} className="grid items-start gap-3 border-t border-line-subtle p-5 md:grid-cols-[11rem_1.3fr_7rem_1.3fr]">
      <div className="self-center">
        <p className="text-sm font-medium text-fg">{slotLabel[slot]}</p>
        <p className="text-xs text-muted">{optional ? "If you have it" : "Required"}</p>
      </div>
      <Field label="School or college"><Input name="org" defaultValue={item?.org ?? ""} disabled={!can} /></Field>
      <Field label="Year passed"><Input name="year" inputMode="numeric" maxLength={4} defaultValue={item?.year ?? ""} disabled={!can} /></Field>
      <FileBox data={data} slot={slot} item={item} label="Marks card or certificate" details={details} />
    </form>
  );
}

function CertificateRow({ data, item }: { data: Joining; item: Item }) {
  const ref = useRef<HTMLFormElement>(null);
  const { fail } = useContext(Savers);
  const details = () => {
    const v = read(ref.current);
    return { title: v("title"), org: v("org"), year: yearOf(v("year")) };
  };
  const can = editableItem(data, item);
  useSaver(async () => {
    if (!can) return null;
    const d = details();
    const { year } = d;
    if (year === undefined) return bad(BAD_YEAR);
    return saveItem({ slot: "cert", id: item.id, companyId: null, ...d, year, path: null, fileName: null });
  });
  return (
    <form ref={ref} onSubmit={(e) => e.preventDefault()} className="grid items-start gap-3 border-t border-line-subtle p-5 md:grid-cols-[1.2fr_1fr_7rem_1.3fr_auto]">
      <Field label="Certification"><Input name="title" defaultValue={item.title} disabled={!can} /></Field>
      <Field label="Issued by"><Input name="org" defaultValue={item.org} disabled={!can} /></Field>
      <Field label="Year"><Input name="year" inputMode="numeric" maxLength={4} defaultValue={item.year ?? ""} disabled={!can} /></Field>
      <FileBox data={data} slot="cert" item={item} label="Certificate" details={details} />
      {isOpen(data.form) ? (
        <Button type="button" variant="ghost" size="sm" className="md:mt-6"
          onClick={async () => { const r = await removeItem(item.id, item.storage_path); if (!r.ok) fail(r.message); }}>Remove</Button>
      ) : <span />}
    </form>
  );
}

function EducationStep({ data }: { data: Joining }) {
  const { fail } = useContext(Savers);
  const certs = data.items.filter((i) => i.slot === "cert");
  return (
    <>
      <Card>
        <h3 className="p-5 font-semibold text-fg">Education</h3>
        <EducationRow data={data} slot="sslc" />
        <EducationRow data={data} slot="puc" />
        <EducationRow data={data} slot="ug" />
        <EducationRow data={data} slot="pg" optional />
      </Card>
      <Card>
        <div className="p-5">
          <h3 className="font-semibold text-fg">Specialisation certificates</h3>
          <p className="text-sm text-muted">Courses and certifications, if you did any.</p>
        </div>
        {certs.map((c) => <CertificateRow key={c.id} data={data} item={c} />)}
        {isOpen(data.form) && (
          <div className="border-t border-line-subtle p-3">
            <Button type="button" variant="ghost" size="sm" className="text-brand-fg" onClick={async () => {
              const r = await saveItem({ slot: "cert", id: null, companyId: null, title: "", org: "", year: null, path: null, fileName: null });
              if (!r.ok) fail(r.message);
            }}><Icon name="plus" size={16} />Add certification</Button>
          </div>
        )}
      </Card>
    </>
  );
}

function CompanyCard({ data, company }: { data: Joining; company: Company }) {
  const ref = useRef<HTMLFormElement>(null);
  const { fail } = useContext(Savers);
  const offer = find(data, "exp_offer", company.id);
  const relieving = find(data, "exp_relieving", company.id);
  const can = isOpen(data.form) || [offer, relieving].some((i) => i?.status === "returned" || i?.status === "draft");
  useSaver(async () => {
    if (!can) return null;
    const v = read(ref.current);
    const ctc = money(v("ctc"));
    if (ctc === undefined) return bad(BAD_CTC);
    return saveCompany(company.id, { company: v("company"), role: v("role"), started_on: v("started_on"), ended_on: v("ended_on"), ctc });
  });
  const blank = () => ({ title: "", org: "", year: null });
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold text-fg">{company.company || "Previous company"}</h3>
        {isOpen(data.form) && (
          <Button type="button" variant="ghost" size="sm" onClick={async () => {
            const r = await removeCompany(company.id, [offer, relieving].flatMap((i) => (i?.storage_path ? [i.storage_path] : [])));
            if (!r.ok) fail(r.message);
          }}>Remove</Button>
        )}
      </div>
      <form ref={ref} onSubmit={(e) => e.preventDefault()} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Company"><Input name="company" defaultValue={company.company} disabled={!can} /></Field>
          <Field label="Role"><Input name="role" defaultValue={company.role} disabled={!can} /></Field>
          <Field label="Joining date"><DateField name="started_on" defaultValue={company.started_on ?? ""} disabled={!can} /></Field>
          <Field label="Relieving date"><DateField name="ended_on" defaultValue={company.ended_on ?? ""} disabled={!can} /></Field>
        </div>
        <div className="grid items-start gap-3 md:grid-cols-3">
          <Field label="Annual CTC there (₹)"><Input name="ctc" inputMode="numeric" defaultValue={company.ctc ?? ""} disabled={!can} /></Field>
          <FileBox data={data} slot="exp_offer" companyId={company.id} item={offer} label="Offer or appraisal letter" details={blank} />
          <FileBox data={data} slot="exp_relieving" companyId={company.id} item={relieving} label="Relieving letter" details={blank} />
        </div>
      </form>
    </Card>
  );
}

function ExperienceStep({ data }: { data: Joining }) {
  const { form, companies } = data;
  const { fail, flush } = useContext(Savers);
  const [first, setFirst] = useState(form.first_company);
  return (
    <>
      <Card className="p-5">
        <Checkbox checked={first} disabled={!isOpen(form)} className="items-start" label={
          <span>
            <span className="block font-medium">IDEO Graphics is my first company</span>
            <span className="block text-muted">Tick this if you have no earlier job. We then ask only for your IDEO letter and joining date.</span>
          </span>
        } onChange={async (e) => {
          const on = e.target.checked;
          // Keep what is typed in the company cards before they are hidden.
          const problem = await flush();
          if (problem) return fail(problem);
          setFirst(on);
          const r = await saveDetails(on, form.joined_on ?? "", form.ideo_ctc);
          if (!r.ok) { fail(r.message); setFirst(!on); }
        }} />
      </Card>
      {!first && companies.map((c) => <CompanyCard key={c.id} data={data} company={c} />)}
      {!first && isOpen(form) && (
        <Button type="button" variant="ghost" size="sm" className="text-brand-fg" onClick={async () => {
          const r = await saveCompany(null, { company: "", role: "", started_on: "", ended_on: "", ctc: null });
          if (!r.ok) fail(r.message);
        }}><Icon name="plus" size={16} />{companies.length ? "Add another company" : "Add a company"}</Button>
      )}
    </>
  );
}

function IdeoStep({ data, empId, onSaved }: { data: Joining; empId: EmployeeId; onSaved: (id: EmployeeId) => void }) {
  const { form } = data;
  const item = find(data, "ideo_letter");
  const ref = useRef<HTMLFormElement>(null);
  const can = isOpen(form) || item?.status === "returned" || item?.status === "draft";
  useSaver(async () => {
    const v = read(ref.current);
    const value = empId.state === "open" ? v("employee_id") : "";
    if (value) {
      const r = await saveEmployeeId(value);
      if (!r.ok) return r;
      onSaved({ value, state: r.message === "saved" ? "set" : "waiting" });
    }
    if (!can) return null;
    const ctc = money(v("ctc"));
    if (ctc === undefined) return bad(BAD_CTC);
    return saveDetails(form.first_company, v("joined_on"), ctc);
  });
  const hint = {
    open: "As written in your offer letter. An admin approves it.",
    set: "To change it, go to Settings.",
    waiting: "Waiting for an admin to approve it.",
    blocked: "You have a profile change waiting for an admin. Add your ID in Settings after that.",
  }[empId.state];
  return (
    <Card className="p-5">
      <h3 className="font-semibold text-fg">IDEO Graphics letter</h3>
      <p className="mb-4 text-sm text-muted">Your latest signed offer letter or appraisal letter.</p>
      <form ref={ref} onSubmit={(e) => e.preventDefault()} className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div>
          <Field label="Employee ID (required)"><Input name="employee_id" defaultValue={empId.value} disabled={empId.state !== "open"} /></Field>
          <p className="mt-1 text-xs text-muted">{hint}</p>
        </div>
        <Field label="Joining date at IDEO"><DateField name="joined_on" defaultValue={form.joined_on ?? ""} disabled={!can} /></Field>
        <Field label="Annual CTC in this letter (₹)"><Input name="ctc" inputMode="numeric" defaultValue={form.ideo_ctc ?? ""} disabled={!can} /></Field>
        <FileBox data={data} slot="ideo_letter" item={item} label="Signed offer or appraisal letter" details={() => ({ title: "", org: "", year: null })} />
      </form>
    </Card>
  );
}

function ReviewStep({ data, needsId, goTo }: { data: Joining; needsId: boolean; goTo: (step: number) => void }) {
  const [consent, setConsent] = useState(!!data.form.consent_at);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const { fail } = useContext(Savers);
  const { done, total, left } = progress(data);
  const has = (s: Slot) => !!find(data, s)?.storage_path;
  const sections: [string, number, boolean][] = [
    ["ID proofs", 0, has("aadhaar")],
    ["Education", 1, has("sslc") && has("puc") && has("ug")],
    ["Experience", 2, data.form.first_company || (data.companies.length > 0 && data.companies.every((c) => find(data, "exp_offer", c.id)?.storage_path && find(data, "exp_relieving", c.id)?.storage_path))],
    ["IDEO letter", 3, has("ideo_letter")],
  ];
  return (
    <Card className="p-5">
      <h3 className="font-semibold text-fg">Review and submit</h3>
      <p className="mb-3 text-sm text-muted">{done} of {total} required files are in.</p>
      <ul className="mb-4 divide-y divide-line-subtle">
        {sections.map(([name, step, ok]) => (
          <li key={name} className="flex items-center justify-between py-2.5 text-sm">
            <span>{name}</span>
            <span className="flex items-center gap-3">
              {step === 3 && needsId && <Badge tone="warning">Employee ID missing</Badge>}
              <Badge tone={ok ? "success" : "warning"}>{ok ? "Files in" : "Files missing"}</Badge>
              <Button type="button" variant="ghost" size="sm" onClick={() => goTo(step)}>Open</Button>
            </span>
          </li>
        ))}
      </ul>
      <div className="mb-4">
        <Checkbox checked={consent} disabled={!!data.form.consent_at} onChange={(e) => setConsent(e.target.checked)}
          label="I confirm these documents are genuine and agree that IDEO Graphics may store them and verify my background." />
      </div>
      <Button type="button" disabled={busy || left > 0 || needsId || !consent} onClick={async () => {
        setBusy(true);
        fail("");
        try {
          const r = await submitForm(consent);
          if (r.ok) router.push("/documents/me");
          else fail(r.message);
        } catch {
          fail(OFFLINE);
        } finally {
          setBusy(false);
        }
      }}>{busy ? "Submitting…" : "Submit for verification"}</Button>
    </Card>
  );
}
