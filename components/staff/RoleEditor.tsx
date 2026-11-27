"use client";

/**
 * Create or edit a custom staff role: a name, and for every feature a "View"
 * and an "Edit" switch (shared/features.ts). Features are grouped (Store,
 * Finance, …); each group has quick buttons to clear it or turn on View/Edit
 * for the whole group. Some features only have one kind of access (reports
 * are view-only, Quick entry is add-only) — the other switch is not shown.
 */
import { useMemo, useState } from "react";
import {
  FEATURES,
  FEATURE_GROUPS,
  cleanPermissions,
  summarize,
  type Access,
  type FeatureKey,
  type Permissions,
  type StaffRoleDoc,
} from "@/shared/features";

export interface RoleDraft {
  id?: string;
  name: string;
  description: string;
  perms: Permissions;
}

export function RoleEditor({
  initial,
  members,
  saving,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: RoleDraft;
  members: number;
  saving: boolean;
  onSave: (draft: RoleDraft) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [perms, setPerms] = useState<Permissions>(initial.perms);
  const totals = useMemo(() => summarize(perms), [perms]);

  const has = (f: FeatureKey, a: Access) => !!perms[f]?.includes(a);
  const set = (f: FeatureKey, a: Access, on: boolean) =>
    setPerms((p) => {
      const now = new Set(p[f] ?? []);
      if (on) now.add(a);
      else now.delete(a);
      return cleanPermissions({ ...p, [f]: [...now] });
    });
  const setGroup = (group: string, mode: "none" | "view" | "edit") =>
    setPerms((p) => {
      const next: Record<string, Access[]> = { ...(p as Record<string, Access[]>) };
      for (const f of FEATURES.filter((x) => x.group === group)) {
        const modes = f.modes as readonly Access[];
        // "View all" leaves add-only features (Quick entry) off.
        next[f.key] = mode === "none" ? [] : mode === "view" ? modes.filter((m) => m === "read") : [...modes];
      }
      return cleanPermissions(next);
    });

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
          Role name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Cashier, Accountant, Kitchen lead"
            maxLength={40}
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base font-semibold normal-case tracking-normal text-slate-900"
          />
        </label>
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
          What it&apos;s for (optional)
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short note shown on the role card"
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base font-normal normal-case tracking-normal text-slate-900"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
        <span className="font-semibold text-slate-700">How it works:</span>
        <Pill on readOnly>View</Pill> opens the page and shows the data.
        <Pill on readOnly tone="edit">Edit</Pill> lets them add, change or delete.
      </div>

      {FEATURE_GROUPS.map((group) => {
        const items = FEATURES.filter((f) => f.group === group);
        const on = items.filter((f) => (perms[f.key]?.length ?? 0) > 0).length;
        return (
          <section key={group} className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-700">{group}</h3>
                <p className="text-xs text-slate-500">
                  {on} of {items.length} features
                </p>
              </div>
              <div className="flex gap-1.5">
                <GroupButton onClick={() => setGroup(group, "none")}>None</GroupButton>
                <GroupButton onClick={() => setGroup(group, "view")}>View all</GroupButton>
                <GroupButton onClick={() => setGroup(group, "edit")}>View + edit all</GroupButton>
              </div>
            </header>
            <ul className="divide-y divide-slate-100">
              {items.map((f) => {
                const modes = f.modes as readonly Access[];
                const def = f as { read?: string; write?: string };
                return (
                  <li key={f.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900">{f.label}</p>
                      <p className="text-xs text-slate-500">
                        {[has(f.key, "read") && def.read, has(f.key, "write") && def.write].filter(Boolean).join(" · ") ||
                          [def.read, def.write].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {modes.includes("read") ? (
                        <Pill on={has(f.key, "read")} onClick={() => set(f.key, "read", !has(f.key, "read"))}>
                          View
                        </Pill>
                      ) : (
                        <span className="w-[72px]" />
                      )}
                      {modes.includes("write") ? (
                        <Pill tone="edit" on={has(f.key, "write")} onClick={() => set(f.key, "write", !has(f.key, "write"))}>
                          {modes.includes("read") ? "Edit" : "Add"}
                        </Pill>
                      ) : (
                        <span className="flex w-[72px] items-center justify-center text-xs text-slate-300">view only</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <p className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
        Managing staff and roles always stays with Admins. Changes apply the next time someone opens the app or a page.
      </p>

      <div className="sticky bottom-3 flex flex-wrap items-center gap-3 rounded-3xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
        <p className="flex-1 text-sm text-slate-600">
          <span className="font-black text-slate-900">{totals.features}</span> features ·{" "}
          <span className="font-semibold">{totals.read}</span> view · <span className="font-semibold">{totals.write}</span> edit
          {members ? ` · ${members} ${members === 1 ? "person has" : "people have"} this role` : ""}
        </p>
        {onDelete ? (
          <button type="button" onClick={onDelete} disabled={saving} className="rounded-2xl px-4 py-2.5 text-sm font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-40">
            Delete role
          </button>
        ) : null}
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-2xl border border-slate-200 px-4 py-2.5 text-sm font-bold hover:bg-slate-50 disabled:opacity-40">
          Cancel
        </button>
        <button
          type="button"
          disabled={saving || !name.trim()}
          onClick={() => onSave({ id: initial.id, name: name.trim(), description: description.trim(), perms })}
          className="rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-black text-white disabled:opacity-40"
        >
          {saving ? "Saving…" : initial.id ? "Save role" : "Create role"}
        </button>
      </div>
    </div>
  );
}

function Pill({ on, onClick, tone = "view", readOnly, children }: { on: boolean; onClick?: () => void; tone?: "view" | "edit"; readOnly?: boolean; children: React.ReactNode }) {
  const onCls = tone === "edit" ? "border-orange-500 bg-orange-500 text-white" : "border-slate-900 bg-slate-900 text-white";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      disabled={readOnly}
      className={`inline-flex w-[72px] items-center justify-center gap-1 rounded-full border px-3 py-1.5 text-xs font-black transition ${
        on ? onCls : "border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:text-slate-600"
      } ${readOnly ? "pointer-events-none" : ""}`}
    >
      {on ? "✓ " : ""}
      {children}
    </button>
  );
}

function GroupButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100">
      {children}
    </button>
  );
}

/** Start a new role from an existing one ("Copy of …") or blank. */
export function draftFrom(role?: StaffRoleDoc, copy = false): RoleDraft {
  if (!role) return { name: "", description: "", perms: {} };
  return {
    id: copy ? undefined : role.id,
    name: copy ? `Copy of ${role.name}` : role.name,
    description: role.description ?? "",
    perms: role.perms,
  };
}
