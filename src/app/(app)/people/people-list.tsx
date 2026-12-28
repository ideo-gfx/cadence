"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Badge, Button, Field, Input, Notice, Select, cx, DateField } from "@/components/ui";
import { type AccessRole, ACCESS_ROLES, accessLabel, accessOf, statusLabel, statusOf, tenureFor, type PersonStatus } from "@/lib/people";
import { formatDay } from "@/lib/workday";
import { addPerson, updateHrDetails, updatePerson, type ActionState } from "./actions";

export type PersonView = {
  id: string;
  email: string;
  full_name: string;
  role: "employee" | "manager" | "executive";
  manager_id: string | null;
  is_admin: boolean;
  is_hr: boolean;
  is_intern: boolean;
  /** You may edit this person: admins anyone, others only people below their own role. */
  canEdit: boolean;
  active: boolean;
  must_change_password: boolean;
  employee_code: string;
  designation: string;
  joined_on: string | null;
  last_working_day: string | null;
};

export type ManagerOption = { id: string; name: string; isManager: boolean };

const statusTone: Record<PersonStatus, "success" | "secondary" | "neutral"> = {
  active: "success",
  resigned: "secondary",
  left: "neutral",
};

function Status({ state }: { state: ActionState }) {
  if (!state) return null;
  return <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>;
}

/** A simple centred panel over the page. Closes on Escape or a click outside it. */
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:p-10"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-2xl rounded-xl border border-line-subtle bg-surface p-6 shadow-meld-lg"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold text-fg">{title}</h2>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            Close
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

function RoleSelect({ value, hr, ranks, disabled }: { value?: AccessRole; hr: boolean; ranks: boolean; disabled?: boolean }) {
  return (
    <>
      <Select name="access" defaultValue={value ?? "employee"} aria-label="Role" disabled={disabled}>
        {ACCESS_ROLES.filter((r) => (r !== "hr" || hr || value === "hr") && (r !== "intern" || ranks || value === "intern")).map((r) => (
          <option key={r} value={r}>
            {accessLabel[r]}
          </option>
        ))}
      </Select>
      {ranks && <input type="hidden" name="ranks_ready" value="1" />}
      {/* Disabled selects aren't submitted, so keep your own role. */}
      {disabled && value && <input type="hidden" name="access" value={value} />}
    </>
  );
}

/** Reporting manager picker. Adding someone has to make an explicit choice. */
function ManagerSelect({
  managers,
  value,
  required,
}: {
  managers: ManagerOption[];
  value?: string | null;
  required?: boolean;
}) {
  return (
    <Select name="manager_id" defaultValue={required ? "" : (value ?? "none")} required={required} aria-label="Reporting manager">
      {required && (
        <option value="" disabled>
          Choose reporting manager
        </option>
      )}
      <option value="none">No reporting manager</option>
      {[
        { label: "Managers and leadership", list: managers.filter((m) => m.isManager) },
        { label: "Others (become a manager when picked)", list: managers.filter((m) => !m.isManager) },
      ].map(
        (group) =>
          group.list.length > 0 && (
            <optgroup key={group.label} label={group.label}>
              {group.list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          ),
      )}
    </Select>
  );
}

/** A password box with a Generate button, for temporary passwords the admin shares. */
function TempPassword({ name, required, placeholder }: { name: string; required?: boolean; placeholder: string }) {
  const [value, setValue] = useState("");
  const generate = () => {
    // No look-alike characters (0/O, 1/l/I), so it's easy to read out or type.
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.getRandomValues(new Uint32Array(12));
    setValue(Array.from(bytes, (n) => chars[n % chars.length]).join(""));
  };
  return (
    <div className="flex gap-2">
      <Input
        name={name}
        type="text"
        required={required}
        minLength={8}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      <Button type="button" variant="secondary" onClick={generate}>
        Generate
      </Button>
    </div>
  );
}

// ---- Add new member --------------------------------------------------------

/** The "Add new member" button for the page header, and the panel it opens. */
export function AddMember({
  managers,
  isAdmin,
  detailsReady,
  ranksReady,
  today,
}: {
  managers: ManagerOption[];
  isAdmin: boolean;
  detailsReady: boolean;
  ranksReady: boolean;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  // Remounting the form clears it for "Add another".
  const [round, setRound] = useState(0);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Add new member</Button>
      {open && (
        <Modal title="Add new member" onClose={() => setOpen(false)}>
          <AddMemberForm
            key={round}
            managers={managers}
            isAdmin={isAdmin}
            detailsReady={detailsReady}
              ranksReady={ranksReady}
            today={today}
            onAnother={() => setRound((r) => r + 1)}
            onDone={() => setOpen(false)}
          />
        </Modal>
      )}
    </>
  );
}

function AddMemberForm({
  managers,
  isAdmin,
  detailsReady,
  ranksReady,
  today,
  onAnother,
  onDone,
}: {
  managers: ManagerOption[];
  isAdmin: boolean;
  detailsReady: boolean;
  ranksReady: boolean;
  today: string;
  onAnother: () => void;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(addPerson, null);
  const formRef = useRef<HTMLFormElement>(null);
  const sendRef = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState("");
  // Pressing Add member first asks whether to send the welcome email; the choice rides along as send_welcome.
  const choose = (send: boolean) => {
    if (sendRef.current) sendRef.current.value = send ? "1" : "0";
    setAsking(false);
    formRef.current?.requestSubmit();
  };
  if (state?.ok) {
    return (
      <div className="space-y-4">
        <Notice tone="success">{state.message}</Notice>
        <div className="flex gap-2">
          <Button onClick={onAnother}>Add another</Button>
          <Button variant="secondary" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form
      ref={formRef}
      action={action}
      className="space-y-4"
      onSubmit={(e) => {
        if (sendRef.current?.value) return; // choice made, let it through
        e.preventDefault();
        setName(String(new FormData(e.currentTarget).get("full_name") ?? ""));
        setAsking(true);
      }}
    >
      <input ref={sendRef} type="hidden" name="send_welcome" defaultValue="" />
      {asking && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={(e) => e.target === e.currentTarget && setAsking(false)}>
          <div role="dialog" aria-modal="true" aria-label="Send welcome email" className="w-full max-w-md rounded-2xl border border-line-subtle bg-surface p-6 shadow-meld-md">
            <h3 className="text-md font-semibold text-fg">Send the welcome email?</h3>
            <p className="mt-2 text-sm text-fg-secondary">
              Cadence can email {name.trim() || "them"} now to introduce Cadence and Cadence Buddy. You can also skip it and send it later from the People page.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button type="button" onClick={() => choose(true)}>Send welcome email</Button>
              <Button type="button" variant="secondary" onClick={() => choose(false)}>Add without email</Button>
              <Button type="button" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name">
          <Input name="full_name" required placeholder="e.g. Priya Nair" />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" required placeholder="name@ideogfx.com" />
        </Field>
        {detailsReady && (
          <>
            <Field label="Employee ID">
              <Input name="employee_code" placeholder="Optional" />
            </Field>
            <Field label="Designation">
              <Input name="designation" placeholder="e.g. Visual designer" />
            </Field>
            <Field label="Joining date">
              <DateField name="joined_on" required defaultValue={today} />
            </Field>
          </>
        )}
        {isAdmin && (
          <Field label="Role">
            {detailsReady && <input type="hidden" name="hr_ready" value="1" />}
            <RoleSelect hr={detailsReady} ranks={ranksReady} />
          </Field>
        )}
        <Field label="Reporting manager" className="sm:col-span-2">
          <ManagerSelect managers={managers} required />
        </Field>
        <Field
          label="Temporary password"
          hint="Share it with them. They choose their own password the first time they sign in."
          className="sm:col-span-2"
        >
          <TempPassword name="password" required placeholder="At least 8 characters" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending}>{pending ? "Adding…" : "Add member"}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

// ---- The list --------------------------------------------------------------

export function PeopleList({
  people,
  managers,
  isAdmin,
  hrReady,
  detailsReady,
  ranksReady,
  myId,
  today,
  warnings,
}: {
  people: PersonView[];
  managers: ManagerOption[];
  isAdmin: boolean;
  hrReady: boolean;
  detailsReady: boolean;
  ranksReady: boolean;
  myId: string;
  today: string;
  /** Per person: leaving, but still manages people or backs someone up. */
  warnings: Record<string, string>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const nameOf = (id: string | null) => {
    const m = people.find((p) => p.id === id);
    return m ? m.full_name || m.email : null;
  };
  const person = people.find((p) => p.id === editing);
  return (
    <>
      <div className="relative overflow-x-auto rounded-xl border border-line-subtle bg-surface shadow-meld-sm">
        <table className="w-full min-w-[52rem] text-left text-sm">
          <thead>
            <tr className="border-b border-line-subtle text-xs text-muted">
              <th className="p-3 pl-5 font-medium">Name</th>
              <th className="p-3 font-medium">Status</th>
              <th className="p-3 font-medium">Employee ID</th>
              <th className="p-3 font-medium">Designation</th>
              <th className="p-3 font-medium">Reporting manager</th>
              <th className="p-3 pr-5 text-right font-medium">
                <span className="sr-only">Edit</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {people.map((p) => {
              const status = statusOf(p);
              const time = tenureFor(p, today);
              return (
                <tr key={p.id} className={cx(status === "left" && "opacity-60")}>
                  <td className="p-3 pl-5">
                    <span className="font-medium text-fg">{p.full_name || p.email}</span>
                    {time && <span className="ml-1.5 text-fg-secondary">({time})</span>}
                    {p.joined_on && p.joined_on > today && (
                      <span className="ml-1.5 text-fg-secondary">(joins {formatDay(p.joined_on, { day: "numeric", month: "short" })})</span>
                    )}
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      {p.email}
                      <Badge tone={p.is_admin || p.role === "executive" ? "primary" : p.is_hr || p.role === "manager" ? "secondary" : "neutral"}>{accessLabel[accessOf(p)]}</Badge>
                    </span>
                  </td>
                  <td className="p-3">
                    <Badge tone={statusTone[status]}>{statusLabel[status]}</Badge>
                    {p.last_working_day && status !== "active" && (
                      <span className="mt-1 block text-xs text-muted">
                        LWD {formatDay(p.last_working_day, { day: "numeric", month: "short", year: "numeric" })}
                      </span>
                    )}
                    {p.must_change_password && status !== "left" && (
                      <span className="mt-1 block text-xs text-muted">Temporary password</span>
                    )}
                  </td>
                  <td className="p-3 text-fg-secondary">{p.employee_code || "–"}</td>
                  <td className="p-3 text-fg-secondary">{p.designation || "–"}</td>
                  <td className="p-3 text-fg-secondary">{nameOf(p.manager_id) ?? "–"}</td>
                  <td className="p-3 pr-5 text-right">
                    {p.canEdit ? (
                      <Button variant="secondary" size="sm" onClick={() => setEditing(p.id)}>
                        Edit
                      </Button>
                    ) : (
                      <span className="text-xs text-muted" title="Only an admin, or someone above their role, can edit this person.">
                        Locked
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {person && (
        <Modal title={`Edit ${person.full_name || person.email}`} onClose={() => setEditing(null)}>
          {isAdmin ? (
            <AdminEdit
              key={person.id}
              person={person}
              isSelf={person.id === myId}
              managers={managers.filter((m) => m.id !== person.id)}
              hrReady={hrReady}
              detailsReady={detailsReady}
              ranksReady={ranksReady}
              today={today}
              warning={warnings[person.id]}
              onClose={() => setEditing(null)}
            />
          ) : (
            <HrEdit key={person.id} person={person} today={today} warning={warnings[person.id]} onClose={() => setEditing(null)} />
          )}
        </Modal>
      )}
    </>
  );
}

/** Status and last working day. The last working day shows once someone isn't simply Active. */
function StatusFields({
  person,
  allowLeft,
  disabled,
  today,
}: {
  person: PersonView;
  allowLeft: boolean;
  disabled?: boolean;
  today: string;
}) {
  const [status, setStatus] = useState<PersonStatus>(statusOf(person));
  return (
    <>
      <Field label="Status">
        <Select name="status" value={status} onChange={(e) => setStatus(e.target.value as PersonStatus)} disabled={disabled}>
          <option value="active">Active</option>
          <option value="resigned">Resigned (serving notice)</option>
          {(allowLeft || status === "left") && <option value="left">Left (switched off)</option>}
        </Select>
        {/* A disabled select isn't submitted. */}
        {disabled && <input type="hidden" name="status" value="active" />}
      </Field>
      {status !== "active" && (
        <Field
          label="Last working day"
          hint={
            status === "left"
              ? "Defaults to today if empty. They can't sign in."
              : "Cadence switches them off the night after this day and cancels leave booked after it."
          }
        >
          <DateField
            name="last_working_day"
           
            required={status === "resigned"}
            defaultValue={person.last_working_day ?? (status === "left" ? today : "")}
          />
        </Field>
      )}
    </>
  );
}

function AdminEdit({
  person,
  isSelf,
  managers,
  hrReady,
  detailsReady,
  ranksReady,
  today,
  warning,
  onClose,
}: {
  person: PersonView;
  isSelf: boolean;
  managers: ManagerOption[];
  hrReady: boolean;
  detailsReady: boolean;
  ranksReady: boolean;
  today: string;
  warning?: string;
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState(updatePerson, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={person.id} />
      <p className="text-sm text-muted">{person.email}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name">
          <Input name="full_name" defaultValue={person.full_name} placeholder="Full name" />
        </Field>
        <Field label="Role">
          {hrReady && <input type="hidden" name="hr_ready" value="1" />}
          <RoleSelect value={accessOf(person)} hr={hrReady} ranks={ranksReady} disabled={isSelf} />
        </Field>
        <Field label="Reporting manager" className="sm:col-span-2">
          <ManagerSelect managers={managers} value={person.manager_id} />
        </Field>
        {detailsReady && (
          <>
            <input type="hidden" name="details_ready" value="1" />
            <Field label="Employee ID">
              <Input name="employee_code" defaultValue={person.employee_code} />
            </Field>
            <Field label="Designation">
              <Input name="designation" defaultValue={person.designation} />
            </Field>
            <Field label="Joining date">
              <DateField name="joined_on" defaultValue={person.joined_on ?? ""} />
            </Field>
          </>
        )}
        <StatusFields person={person} allowLeft disabled={isSelf} today={today} />
      </div>
      {warning && <Notice tone="danger">{warning}</Notice>}
      <Field label="New temporary password" hint="Leave empty to keep their password. They choose their own at next sign-in.">
        <TempPassword name="new_password" placeholder="New temporary password" />
      </Field>
      <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-4">
        <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

/** HR (not an admin) keeps the employee details. Roles and reporting lines stay with admins. */
function HrEdit({ person, today, warning, onClose }: { person: PersonView; today: string; warning?: string; onClose: () => void }) {
  const [state, action, pending] = useActionState(updateHrDetails, null);
  const left = !person.active;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={person.id} />
      <p className="text-sm text-muted">
        {person.email} · {accessLabel[accessOf(person)]}. Roles and reporting managers are set by an admin.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Employee ID">
          <Input name="employee_code" defaultValue={person.employee_code} disabled={left} />
        </Field>
        <Field label="Designation">
          <Input name="designation" defaultValue={person.designation} disabled={left} />
        </Field>
        <Field label="Joining date">
          <DateField name="joined_on" defaultValue={person.joined_on ?? ""} disabled={left} />
        </Field>
        {left ? (
          <Field label="Status">
            <Input value={`Left${person.last_working_day ? `, last day ${person.last_working_day}` : ""}`} disabled readOnly />
          </Field>
        ) : (
          <StatusFields person={person} allowLeft={false} today={today} />
        )}
      </div>
      {left && <Notice tone="info">They have left, so they cannot sign in. Ask an admin to bring them back.</Notice>}
      {warning && <Notice tone="danger">{warning}</Notice>}
      <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-4">
        <Button disabled={pending || left}>{pending ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}
