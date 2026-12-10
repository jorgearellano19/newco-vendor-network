import type { DB } from './db/index.js';
import type { Policy } from './policy/loadPolicy.js';
import { deriveCredentialStatus } from './policy/credentialStatus.js';
import type { VendorAggregate } from './policy/evaluateApproval.js';

/** Full canonical vendor record with derived credential status (computed on read, never stored). */
export function loadVendor(db: DB, id: string, policy: Policy) {
  const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!v) return undefined;
  const services = (db.prepare('SELECT id, category, availability_text, emergency FROM vendor_services WHERE vendor_id = ? ORDER BY id').all(id) as any[])
    .map((s) => ({ ...s, pricing_items: db.prepare(
      `SELECT kind, basis, amount_low, amount_high, unit, applies_to, qualifier_text, effective_date, source_quote
         FROM pricing_items WHERE service_id = ? ORDER BY id`).all(s.id) }));
  const service_areas = db.prepare('SELECT area, source_quote FROM service_areas WHERE vendor_id = ? ORDER BY rowid').all(id);
  const credentials = (db.prepare(
    `SELECT type, evidence_ref, expires_on, vendor_claim, source_quote, verified_by, verified_at
       FROM credentials WHERE vendor_id = ? ORDER BY type`).all(id) as any[])
    .map((c) => ({ ...c, status: deriveCredentialStatus(c, policy.as_of_date) }));
  return {
    ...v,
    w9_received: v.w9_received === null ? null : !!v.w9_received,
    agreement_accepted: v.agreement_accepted === null ? null : !!v.agreement_accepted,
    services, service_areas, credentials,
  } as VendorAggregate & Record<string, any>;
}
