import { doc, getDoc } from "firebase/firestore";
import { firestore } from "@/lib/firebase";

// Store Managers: real Firebase Auth accounts (same login as Admin, at
// /admin/login — or /pos/login for the POS) scoped to Daily Closing (incl.
// history, reopen and Read from Image), Transactions, the POS and Bills.
// Not the Finance Dashboard, Reports, Quick Entry, Settings, staff approvals
// or any other admin page.
//
// Granting: create managers/{uid} for the user's Firebase Auth uid with
// { name, email, active: true } (Firebase Console, Admin only — see
// firestore.rules). Absence of `active` means active; set active: false to
// revoke without deleting. The Firestore rules (isManager()) are the real
// security boundary; page guards only decide what the UI shows.
export interface ManagerProfile {
  id: string;
  name: string;
  email: string;
  createdAt?: unknown;
  createdBy?: string;
  active?: boolean;
}

export async function getManagerProfile(userId: string): Promise<ManagerProfile | null> {
  const snapshot = await getDoc(doc(firestore, "managers", userId));
  if (!snapshot.exists()) return null;
  return {
    id: snapshot.id,
    ...(snapshot.data() as Omit<ManagerProfile, "id">),
  } satisfies ManagerProfile;
}

export async function isActiveManager(userId: string): Promise<boolean> {
  const profile = await getManagerProfile(userId);
  return !!profile && profile.active !== false;
}
