import type { Role } from '@insurecore/shared';

export interface AuthContext {
  userId: string;
  role: Role;
  email: string;
  tokenVersion: number;
  fullName: string;
}
