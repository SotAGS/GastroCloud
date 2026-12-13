export interface AuthUser {
  id: string;
  authVersion?: number;
  roleId: string;
  fullName: string;
  role: string;
  permissions: string[];
  companyWideAccess?: boolean;
  companyId?: string | null;
  companyName?: string | null;
  localId?: string | null;
  subscriptionPlan?: string | null;
}
