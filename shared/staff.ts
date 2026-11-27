import type { StaffRole } from "./roles";

/** One person with access, as listed in Staff & roles. */
export interface StaffMember {
  uid: string;
  name: string;
  email: string;
  /** "admin" = everything; "manager" = a staff member whose access comes from roleId. */
  role: StaffRole;
  /** Staff only: the custom role (staff_roles/{roleId}); missing = the Manager preset. */
  roleId?: string;
  roleName?: string;
  /** Staff can be paused; Admins are always active. */
  active: boolean;
}
