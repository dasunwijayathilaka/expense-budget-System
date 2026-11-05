export type Role = 'admin' | 'manager' | 'employee';

export interface SafeUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
}
