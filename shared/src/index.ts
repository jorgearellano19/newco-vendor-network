// Types shared by server and web. Consumed as TS source (tsx / Vite), no build step.
export * from './draft.js';
export * from './canonical.js';
export * from './diff.js';
export * from './format.js';
export * from './saved.js';

export type Role = 'vendor' | 'staff';

export interface Me {
  id: string;
  role: Role;
  name: string;
  vendor_id: string | null;
}

export type CredentialStatus = 'missing' | 'needs_review' | 'expired' | 'unverified' | 'valid';
export interface Unmet { code: string; message: string; status?: CredentialStatus }
