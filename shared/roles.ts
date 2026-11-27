/**
 * The only two staff roles, and what each can use. Web page guards, the app's
 * tabs and the server's checks all read from here; Firestore rules
 * (isAdmin / isManager) enforce the same split on the data itself.
 */
export type StaffRole = "admin" | "manager";

export const STAFF_ROLES: readonly StaffRole[] = ["admin", "manager"];

export type StaffArea = "pos" | "bills" | "dailyClosing" | "transactions" | "admin";

const ACCESS: Record<StaffRole, readonly StaffArea[]> = {
  admin: ["pos", "bills", "dailyClosing", "transactions", "admin"],
  manager: ["pos", "bills", "dailyClosing", "transactions"],
};

export function canAccess(role: StaffRole | null | undefined, area: StaffArea): boolean {
  return !!role && ACCESS[role].includes(area);
}

export const ROLE_LABEL: Record<StaffRole, string> = { admin: "Administrator", manager: "Manager" };
