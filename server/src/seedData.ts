import { randomBytes } from 'node:crypto';
import type { DB } from './db/index.js';

// Spec section 2. u-vendor-c is TEST ONLY (not offered on the demo login screen).
export const DEMO_USERS = [
  { id: 'u-vendor-a', role: 'vendor', name: 'Taylor Demo (Tide HVAC)', vendor_id: 'vendor-001' },
  { id: 'u-vendor-b', role: 'vendor', name: 'Alex Demo (Marsh Garden)', vendor_id: 'vendor-002' },
  { id: 'u-staff', role: 'staff', name: 'Office Reviewer', vendor_id: null },
  { id: 'u-vendor-c', role: 'vendor', name: 'Morgan Demo (Island Clean, test only)', vendor_id: 'vendor-003' },
  { id: 'u-vendor-d', role: 'vendor', name: 'Jordan Demo (Harbor Pipe)', vendor_id: 'vendor-004' },
] as const;

export const VENDOR_IDS = ['vendor-001', 'vendor-002', 'vendor-003', 'vendor-004'] as const;

/**
 * Seed users, sessions and vendors (empty canonical data, status in_review).
 * Packets are NOT seeded: they enter only through POST /api/vendors/:id/packets (approved plan).
 */
export function seedDb(db: DB): void {
  db.transaction(() => {
    const vendor = db.prepare("INSERT INTO vendors (id, status) VALUES (?, 'in_review')");
    for (const id of VENDOR_IDS) vendor.run(id);
    const user = db.prepare('INSERT INTO users (id, role, name, vendor_id) VALUES (?, ?, ?, ?)');
    const session = db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)');
    for (const u of DEMO_USERS) {
      user.run(u.id, u.role, u.name, u.vendor_id);
      session.run(randomBytes(24).toString('hex'), u.id);
    }
  })();
}
