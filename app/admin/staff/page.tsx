"use client";

/**
 * Staff & Roles (Admin only).
 *   People — who can sign in: Admins (everything) and staff, each with a role.
 *   Roles  — custom roles: per feature, View and/or Edit (components/staff/RoleEditor).
 * Every call goes to /api/staff (server checks the caller is an Admin):
 * services/staffService.ts and services/roleService.ts. The app's
 * Admin → Staff & roles screen uses the same API.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { requireAdmin } from "@/lib/roleGuard";
import { firebaseAuthedFetch } from "@/lib/firebaseAuthFetch";
import { auth } from "@/lib/firebase";
import type { StaffMember } from "@/shared/staff";
import { MANAGER_ROLE_ID, summarize, type StaffRoleDoc } from "@/shared/features";
import { RoleEditor, draftFrom, type RoleDraft } from "@/components/staff/RoleEditor";

type RoleRow = StaffRoleDoc & { members: number };

async function staffApi<T>(method: string, path = "", body?: unknown): Promise<T> {
  const res = await firebaseAuthedFetch(`/api/staff${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) throw new Error(json.error || json.message || `Request failed (${res.status})`);
  return json as T;
}

const roleSummary = (r: StaffRoleDoc) => {
  const t = summarize(r.perms);
  return t.features ? `${t.features} features · ${t.write} with edit` : "No access yet";
};

export default function StaffAndRolesPage() {
  const { authenticated, loading, isAdmin } = requireAdmin();
  const ready = authenticated && isAdmin;
  const myUid = auth.currentUser?.uid;

  const [tab, setTab] = useState<"people" | "roles">("people");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ draft: RoleDraft; members: number } | null>(null);
  const [telegramLink, setTelegramLink] = useState<{ name: string; url: string } | null>(null);

  // Give access form
  const [kind, setKind] = useState<"staff" | "admin">("staff");
  const [roleId, setRoleId] = useState(MANAGER_ROLE_ID);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const load = useCallback(async () => {
    setFetching(true);
    setError("");
    try {
      const [s, r] = await Promise.all([staffApi<{ staff: StaffMember[] }>("GET"), staffApi<{ roles: RoleRow[] }>("GET", "/roles")]);
      setStaff(s.staff);
      setRoles(r.roles);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const roleById = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);

  if (loading) return <main className="min-h-screen bg-[#fff8ed] px-4 py-10">Checking your session…</main>;
  if (!ready) return null;

  const run = async (key: string, action: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await action();
      await load();
      if (done) setNotice(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const giveAccess = (e: React.FormEvent) => {
    e.preventDefault();
    const who = name.trim();
    const label = kind === "admin" ? "Administrator" : roleById.get(roleId)?.name ?? "Staff";
    void run(
      "add",
      async () => {
        await staffApi("POST", "", { name: who, email: email.trim(), role: kind === "admin" ? "admin" : "manager", roleId, password: password || undefined });
        setName("");
        setEmail("");
        setPassword("");
      },
      `${who} can now sign in as ${label}.`,
    );
  };

  const saveRole = (draft: RoleDraft) =>
    void run(
      "role",
      async () => {
        const body = { name: draft.name, description: draft.description, perms: draft.perms };
        if (draft.id) await staffApi("PATCH", `/roles/${draft.id}`, body);
        else await staffApi("POST", "/roles", body);
        setEditing(null);
      },
      `Role "${draft.name}" saved.`,
    );

  const deleteRole = (r: RoleRow) => {
    if (!window.confirm(`Delete the role "${r.name}"?`)) return;
    void run("role", async () => {
      await staffApi("DELETE", `/roles/${r.id}`);
      setEditing(null);
    }, `Role "${r.name}" deleted.`);
  };

  const makeTelegramLink = (m: StaffMember) =>
    void run(m.uid, async () => {
      const { url } = await staffApi<{ url: string }>("POST", `/${m.uid}/telegram`);
      setTelegramLink({ name: m.name || m.email, url });
    });

  const removePerson = (m: StaffMember) => {
    if (!window.confirm(`Remove access for ${m.name || m.email}? They will no longer be able to sign in to Dajaj.`)) return;
    void run(m.uid, () => staffApi("DELETE", `/${m.uid}`), `${m.name || m.email} no longer has access.`);
  };

  // ── Role editor (full page) ────────────────────────────────────────────────
  if (editing) {
    const existing = editing.draft.id ? roleById.get(editing.draft.id) : undefined;
    return (
      <main className="min-h-screen bg-[#fff8ed] px-4 py-8 text-slate-900">
        <div className="mx-auto max-w-3xl space-y-5">
          <header>
            <button type="button" onClick={() => setEditing(null)} className="text-sm font-bold text-orange-600">
              ← Staff & Roles
            </button>
            <h1 className="mt-1 text-3xl font-black">{editing.draft.id ? `Edit role: ${existing?.name ?? ""}` : "New role"}</h1>
          </header>
          {error ? <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p> : null}
          <RoleEditor
            key={editing.draft.id ?? "new"}
            initial={editing.draft}
            members={editing.members}
            saving={busy === "role"}
            onSave={saveRole}
            onCancel={() => setEditing(null)}
            onDelete={existing && !existing.preset && existing.members === 0 ? () => deleteRole(existing) : undefined}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#fff8ed] px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="rounded-[28px] border border-orange-200 bg-white p-6 shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-[0.28em] text-orange-600">Admin</p>
          <h1 className="mt-1 text-3xl font-black">Staff &amp; Roles</h1>
          <p className="mt-2 text-sm text-slate-600">Who can sign in to the website and the Dajaj Team app, and what each role can see or change.</p>
          <div className="mt-4 inline-flex rounded-2xl bg-slate-100 p-1">
            {(["people", "roles"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-xl px-5 py-2 text-sm font-black ${tab === t ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
              >
                {t === "people" ? `People (${staff.length})` : `Roles (${roles.length})`}
              </button>
            ))}
          </div>
        </header>

        {error ? <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p> : null}
        {notice ? <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p> : null}
        {fetching && staff.length === 0 ? <p className="text-sm text-slate-500">Loading…</p> : null}

        {tab === "people" ? (
          <>
            {telegramLink ? (
              <section className="space-y-2 rounded-[28px] border border-sky-200 bg-sky-50 p-5">
                <p className="text-sm font-bold text-sky-900">Telegram link for {telegramLink.name}</p>
                <p className="text-sm text-sky-800">
                  Send this to them. They open it on their phone and tap Start. It works once and expires in 24 hours.
                </p>
                <p className="break-all rounded-xl bg-white px-3 py-2 font-mono text-sm">{telegramLink.url}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(telegramLink.url).then(() => setNotice("Link copied."))}
                    className="rounded-xl bg-sky-700 px-4 py-2 text-sm font-black text-white"
                  >
                    Copy link
                  </button>
                  <button type="button" onClick={() => setTelegramLink(null)} className="rounded-xl px-4 py-2 text-sm font-bold text-sky-800">
                    Close
                  </button>
                </div>
              </section>
            ) : null}
            <section className="rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-black">Who has access</h2>
              <ul className="mt-3 divide-y divide-slate-100">
                {staff.map((m) => (
                  <li key={m.uid} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        {m.name || m.email}
                        {m.uid === myUid ? <span className="ml-2 text-xs font-semibold text-slate-400">(you)</span> : null}
                      </p>
                      <p className="text-sm text-slate-500">
                        {m.email}
                        {m.active ? "" : " · paused"}
                      </p>
                    </div>
                    {m.role === "admin" ? (
                      <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-black text-white">Administrator</span>
                    ) : (
                      <select
                        value={m.roleId ?? MANAGER_ROLE_ID}
                        disabled={busy !== null}
                        onChange={(e) => {
                          const next = roleById.get(e.target.value);
                          void run(m.uid, () => staffApi("PATCH", `/${m.uid}`, { roleId: e.target.value }), `${m.name || m.email} is now ${next?.name ?? "updated"}.`);
                        }}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                        aria-label={`Role for ${m.name || m.email}`}
                      >
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {m.role === "manager" ? (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void run(m.uid, () => staffApi("PATCH", `/${m.uid}`, { active: !m.active }))}
                        className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold hover:bg-slate-50 disabled:opacity-40"
                      >
                        {m.active ? "Pause" : "Resume"}
                      </button>
                    ) : null}
                    {m.active ? (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => makeTelegramLink(m)}
                        className="rounded-xl border border-sky-200 px-3 py-2 text-sm font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                      >
                        Telegram link
                      </button>
                    ) : null}
                    {m.uid !== myUid ? (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => removePerson(m)}
                        className="rounded-xl px-3 py-2 text-sm font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                      >
                        Remove
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>

            <form onSubmit={giveAccess} className="space-y-4 rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-black">Give access</h2>
              <div className="flex gap-2">
                {(["staff", "admin"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={`rounded-full border px-4 py-2 text-sm font-bold ${kind === k ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600"}`}
                  >
                    {k === "staff" ? "Staff (with a role)" : "Administrator"}
                  </button>
                ))}
              </div>
              {kind === "staff" ? (
                <div className="flex flex-wrap items-center gap-3">
                  <select value={roleId} onChange={(e) => setRoleId(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold">
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-sm text-slate-500">{roleById.get(roleId) ? roleSummary(roleById.get(roleId)!) : ""}</p>
                </div>
              ) : (
                <p className="text-sm text-slate-500">Administrator: everything, including Staff &amp; Roles.</p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
                  Name
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" required className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base font-normal normal-case tracking-normal text-slate-900" />
                </label>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
                  Email
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base font-normal normal-case tracking-normal text-slate-900" />
                </label>
              </div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
                Password (only for a new account)
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base font-normal normal-case tracking-normal text-slate-900" />
              </label>
              <button type="submit" disabled={busy !== null || !name.trim() || !email.trim()} className="w-full rounded-2xl bg-slate-900 py-3 font-black text-white disabled:opacity-40">
                {busy === "add" ? "Saving…" : "Give access"}
              </button>
            </form>
          </>
        ) : (
          <section className="space-y-3">
            <button
              type="button"
              onClick={() => setEditing({ draft: draftFrom(), members: 0 })}
              className="w-full rounded-[28px] border-2 border-dashed border-orange-300 bg-white p-5 text-left font-black text-orange-600 hover:bg-orange-50"
            >
              + New role
              <span className="block text-sm font-normal text-slate-500">Pick exactly which features it can view and edit.</span>
            </button>
            {roles.map((r) => (
              <article key={r.id} className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-black">
                      {r.name}
                      {r.preset ? <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500">ready-made</span> : null}
                    </h3>
                    {r.description ? <p className="text-sm text-slate-600">{r.description}</p> : null}
                    <p className="mt-1 text-xs font-semibold text-slate-400">
                      {roleSummary(r)} · {r.members} {r.members === 1 ? "person" : "people"}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setEditing({ draft: draftFrom(r, true), members: 0 })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold hover:bg-slate-50">
                      Duplicate
                    </button>
                    <button type="button" onClick={() => setEditing({ draft: draftFrom(r), members: r.members })} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-black text-white">
                      Edit
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
