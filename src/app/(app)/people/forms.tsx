"use client";

import { useActionState, useState } from "react";
import { Badge, Button, Checkbox, Field, Input, Notice, Select, cx } from "@/components/ui";
import type { Profile } from "@/lib/supabase/server";
import { addPerson, updateHrDetails, updatePerson, type ActionState } from "./actions";

type Manager = { id: string; name: string; isManager: boolean };

function RoleSelect({ value }: { value?: string }) {
  return (
    <Select name="role" defaultValue={value ?? "employee"} aria-label="Role">
      <option value="employee">Employee</option>
      <option value="manager">Manager</option>
      <option value="executive">Leadership</option>
    </Select>
  );
}

function ManagerSelect({ managers, value }: { managers: Manager[]; value?: string | null }) {
  return (
    <Select name="manager_id" defaultValue={value ?? ""} aria-label="Reports to">
      <option value="">Reports to nobody</option>
      {[
        { label: "Managers and leadership", list: managers.filter((m) => m.isManager) },
        { label: "Others (become a manager when picked)", list: managers.filter((m) => !m.isManager) },
      ].map(
        (group) =>
          group.list.length > 0 && (
            <optgroup key={group.label} label={group.label}>
              {group.list.map((m) => (
                <option key={m.id} value={m.id}>
                  Reports to {m.name}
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
        autoComplete="off"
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

function Status({ state }: { state: ActionState }) {
  if (!state) return null;
  return <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>;
}

export function AddPersonForm({ managers, detailsReady }: { managers: Manager[]; detailsReady: boolean }) {
  const [state, action, pending] = useActionState(addPerson, null);
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input name="full_name" required placeholder="Full name" aria-label="Full name" />
        <Input name="email" type="email" required placeholder="name@company.com" aria-label="Email" />
        <TempPassword name="password" required placeholder="Temporary password (8+ characters)" />
        <RoleSelect />
        <ManagerSelect managers={managers} />
      </div>
      {detailsReady && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Employee ID">
            <Input name="employee_code" placeholder="Optional" />
          </Field>
          <Field label="Designation">
            <Input name="designation" placeholder="e.g. Visual designer" />
          </Field>
          <Field label="Joining date">
            <Input name="joined_on" type="date" />
          </Field>
        </div>
      )}
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Adding…" : "Add person"}</Button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function PersonRow({
  person,
  isSelf,
  managers,
  hrReady,
  detailsReady,
  warning,
}: {
  person: Profile;
  isSelf: boolean;
  managers: Manager[];
  hrReady: boolean;
  /** Show the HR details in this form, so one Save covers everything (needs migration 0011). */
  detailsReady: boolean;
  warning?: string;
}) {
  const [state, action, pending] = useActionState(updatePerson, null);
  return (
    <form action={action} className={cx("space-y-3", !person.active && "opacity-60")}>
      <input type="hidden" name="id" value={person.id} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-fg">{person.email}</span>
        <span className="flex gap-1.5">
          {person.is_admin && <Badge tone="primary">Admin</Badge>}
          {person.is_hr && <Badge tone="secondary">HR</Badge>}
          {person.must_change_password && <Badge tone="secondary">Temporary password</Badge>}
          {!person.active && <Badge>Inactive</Badge>}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input name="full_name" defaultValue={person.full_name} placeholder="Full name" aria-label="Full name" />
        <RoleSelect value={person.role} />
        <ManagerSelect managers={managers} value={person.manager_id} />
        <div className="sm:col-span-3">
          <TempPassword name="new_password" placeholder="New temporary password (leave empty to keep)" />
        </div>
      </div>
      {detailsReady && (
        <>
          <input type="hidden" name="details_ready" value="1" />
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Employee ID">
              <Input name="employee_code" defaultValue={person.employee_code ?? ""} />
            </Field>
            <Field label="Designation">
              <Input name="designation" defaultValue={person.designation ?? ""} />
            </Field>
            <Field label="Joining date">
              <Input name="joined_on" type="date" defaultValue={person.joined_on ?? ""} />
            </Field>
            <Field label="Last working day" hint="Leave empty unless they're leaving">
              <Input name="last_working_day" type="date" defaultValue={person.last_working_day ?? ""} />
            </Field>
          </div>
          {warning && <Notice tone="danger">{warning}</Notice>}
        </>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Checkbox name="is_admin" defaultChecked={person.is_admin} disabled={isSelf} label="Admin" />
        {hrReady && (
          <>
            <input type="hidden" name="hr_ready" value="1" />
            <Checkbox name="is_hr" defaultChecked={person.is_hr} label="HR" />
          </>
        )}
        <Checkbox name="active" defaultChecked={person.active} disabled={isSelf} label="Active" />
        {/* Disabled checkboxes aren't submitted, so keep your own flags on. */}
        {isSelf && (
          <>
            <input type="hidden" name="is_admin" value="on" />
            <input type="hidden" name="active" value="on" />
          </>
        )}
        <Button variant="secondary" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

/** HR details for one person: ID, designation, joining date, last working day. */
export function HrDetailsForm({ person, warning }: { person: Profile; warning?: string }) {
  const [state, action, pending] = useActionState(updateHrDetails, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={person.id} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Employee ID">
          <Input name="employee_code" defaultValue={person.employee_code ?? ""} />
        </Field>
        <Field label="Designation">
          <Input name="designation" defaultValue={person.designation ?? ""} />
        </Field>
        <Field label="Joining date">
          <Input name="joined_on" type="date" defaultValue={person.joined_on ?? ""} />
        </Field>
        <Field label="Last working day" hint="Leave empty unless they're leaving">
          <Input name="last_working_day" type="date" defaultValue={person.last_working_day ?? ""} />
        </Field>
      </div>
      {warning && <Notice tone="danger">{warning}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save HR details"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

/** What HR sees for someone: who they are and their HR details. Roles stay with admins. */
export function HrPersonRow({ person, managerName, warning }: { person: Profile; managerName?: string; warning?: string }) {
  return (
    <div className={cx("space-y-3", !person.active && "opacity-60")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="text-sm font-medium text-fg">{person.full_name || person.email}</span>
          <span className="ml-2 text-xs text-muted">
            {person.email}
            {managerName && ` · reports to ${managerName}`}
          </span>
        </span>
        <span className="flex gap-1.5">
          <Badge>{person.role === "executive" ? "Leadership" : person.role === "manager" ? "Manager" : "Employee"}</Badge>
          {person.is_hr && <Badge tone="secondary">HR</Badge>}
          {!person.active && <Badge>Inactive</Badge>}
        </span>
      </div>
      <HrDetailsForm person={person} warning={warning} />
    </div>
  );
}
