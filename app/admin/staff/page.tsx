"use client";

/**
 * Managers & Admins — who can sign in to Dajaj (website + Dajaj Team app) and
 * with which role. Admin-only: the page uses requireAdmin(), and every call
 * goes to /api/staff, which checks the caller is an Admin on the server
 * (services/staffService.ts). The app's Admin → Managers & Admins screen uses
 * the same API.
 */
import { useCallback, useEffect, useState } from "react";
import { requireAdmin } from "@/lib/roleGuard";
import { firebaseAuthedFetch } from "@/lib/firebaseAuthFetch";
import { auth } from "@/lib/firebase";
import { ROLE_LABEL, type StaffRole } from "@/shared/roles";
import type { StaffMember } from "@/shared/staff";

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

const ROLE_HELP: Record<StaffRole, string> = {
  manager: "Manager: POS, Bills and Daily Closing.",
  admin: "Admin: everything, including this page.",
};

export default function AdminStaffPage() {
  const { authenticated, loading, role: myRole } = requireAdmin();
  const isAdmin = authenticated && myRole === "admin";
  const myUid = auth.currentUser?.uid;

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<StaffRole>("manager");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setFetching(true);
    setError("");
    try {
      const data = await staffApi<{ staff: StaffMember[] }>("GET");
      setStaff(data.staff);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (loading) return <main className="min-h-screen bg-[#fff8ed] px-4 py-10">Checking your session…</main>;
  if (!isAdmin) return null;

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const giveAccess = (e: React.FormEvent) => {
    e.preventDefault();
    const who = name.trim();
    void run("add", async () => {
      await staffApi("POST", "", { name: who, email: email.trim(), role, password: password || undefined });
      setNotice(`${who} can now sign in as ${ROLE_LABEL[role]}.`);
      setName("");
      setEmail("");
      setPassword("");
    });
  };

  const remove = (m: StaffMember) => {
    if (!window.confirm(`Remove access for ${m.name || m.email}? They will no longer be able to sign in to Dajaj.`)) return;
    void run(m.uid, () => staffApi("DELETE", `/${m.uid}`));
  };

  return (
    <main className="min-h-screen bg-[#fff8ed] px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="rounded-[28px] border border-orange-200 bg-white p-6 shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-[0.28em] text-orange-600">Admin</p>
          <h1 className="mt-1 text-3xl font-black">Managers &amp; Admins</h1>
          <p className="mt-2 text-sm text-slate-600">Who can sign in to the website and the Dajaj Team app.</p>
        </header>

        {error ? <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p> : null}

        <section className="rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-black">Who has access</h2>
          {fetching && staff.length === 0 ? <p className="mt-3 text-sm text-slate-500">Loading…</p> : null}
          <ul className="mt-3 divide-y divide-slate-100">
            {staff.map((m) => (
              <li key={m.uid} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{m.name || m.email}</p>
                  <p className="text-sm text-slate-500">
                    {m.email} · {ROLE_LABEL[m.role]}
                    {m.active ? "" : " · paused"}
                  </p>
                </div>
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
                {m.uid === myUid ? (
                  <span className="text-xs text-slate-500">This is you</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => remove(m)}
                    className="rounded-xl bg-rose-600 px-3 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-40"
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <form onSubmit={giveAccess} className="space-y-4 rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-black">Give access</h2>
          <div className="flex gap-2">
            {(["manager", "admin"] as StaffRole[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                className={`rounded-full border px-4 py-2 text-sm font-bold ${role === r ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600"}`}
              >
                {ROLE_LABEL[r]}
              </button>
            ))}
          </div>
          <p className="text-sm text-slate-500">{ROLE_HELP[role]}</p>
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
          {notice ? <p className="text-sm font-semibold text-emerald-700">{notice}</p> : null}
          <button type="submit" disabled={busy !== null || !name.trim() || !email.trim()} className="w-full rounded-2xl bg-slate-900 py-3 font-black text-white disabled:opacity-40">
            {busy === "add" ? "Saving…" : `Give ${ROLE_LABEL[role]} access`}
          </button>
        </form>
      </div>
    </main>
  );
}
