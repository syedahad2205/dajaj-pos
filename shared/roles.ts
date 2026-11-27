/**
 * Who someone is: an Admin, or a staff member with a custom role.
 *   admin   — every feature, always; the only one who manages roles and staff
 *   manager — "staff": what they can use comes from their role's permissions
 *             (shared/features.ts). The value stays "manager" because staff are
 *             stored in managers/{uid}; the UI calls them Staff.
 *
 * Feature-level checks use can()/canSee() from shared/features.ts.
 */
export type StaffRole = "admin" | "manager";

export const STAFF_ROLES: readonly StaffRole[] = ["admin", "manager"];

export const ROLE_LABEL: Record<StaffRole, string> = { admin: "Administrator", manager: "Staff" };
