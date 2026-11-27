import type { StaffRole } from "./roles";

/** One person with access (Admin or Manager), as listed in Managers & Admins. */
export interface StaffMember {
  uid: string;
  name: string;
  email: string;
  role: StaffRole;
  /** Managers can be paused; Admins are always active. */
  active: boolean;
}
