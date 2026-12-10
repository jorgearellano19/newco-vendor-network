// Types shared by server and web. Consumed as TS source (tsx / Vite), no build step.
export type Role = 'vendor' | 'staff';

export interface Me {
  id: string;
  role: Role;
  name: string;
  vendor_id: string | null;
}
