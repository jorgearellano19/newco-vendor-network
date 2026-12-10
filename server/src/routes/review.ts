import { Router } from 'express';
import { CanonicalBody, draftToCanonical, VendorDraft, type PricingItem } from '@newco/shared';
import type { DB } from '../db/index.js';
import type { Policy } from '../policy/loadPolicy.js';
import { evaluateApproval } from '../policy/evaluateApproval.js';
import { deriveCredentialStatus } from '../policy/credentialStatus.js';
import { authorizeVendor, requireStaff } from '../auth.js';
import { loadVendor } from '../repo.js';
import { auditNow } from '../clock.js';

// ---- draft vs submission diff (server-side; the client's corrections list is never trusted for WHAT changed) ----
const PRICING_KEYS = ['kind', 'basis', 'amount_low', 'amount_high', 'unit', 'applies_to', 'qualifier_text', 'effective_date', 'source_quote'] as const;
const CRED_KEYS = ['type', 'evidence_ref', 'expires_on', 'vendor_claim', 'source_quote'] as const;
const pick = (o: any, keys: readonly string[]) => (o == null ? null : Object.fromEntries(keys.map((k) => [k, o[k] ?? null])));
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const areasKey = (a: CanonicalBody['service_areas']) =>
  [...a].map((x) => ({ area: x.area, source_quote: x.source_quote ?? null })).sort((x, y) => x.area.localeCompare(y.area));

/** Returns path -> {original, corrected} for every value that differs from the draft suggestion. */
export function diffAgainstDraft(draft: CanonicalBody, sub: CanonicalBody): Map<string, { original: unknown; corrected: unknown }> {
  const out = new Map<string, { original: unknown; corrected: unknown }>();
  const cmp = (path: string, original: unknown, corrected: unknown) => { if (!same(original, corrected)) out.set(path, { original: original ?? null, corrected: corrected ?? null }); };

  for (const k of Object.keys(draft.fields) as (keyof CanonicalBody['fields'])[]) cmp(`fields.${k}`, draft.fields[k], sub.fields[k]);
  const d0 = draft.services[0], s0 = sub.services[0];
  cmp('category', d0?.category, s0?.category);
  cmp('availability', d0?.availability_text, s0?.availability_text);
  cmp('emergency_availability', d0?.emergency, s0?.emergency);
  const dp = d0?.pricing_items ?? [], sp = s0?.pricing_items ?? [];
  for (let i = 0; i < Math.max(dp.length, sp.length); i++) cmp(`pricing_items[${i}]`, pick(dp[i], PRICING_KEYS), pick(sp[i], PRICING_KEYS));
  for (let i = 1; i < sub.services.length; i++) cmp(`services[${i}]`, null, sub.services[i]);
  cmp('service_areas', areasKey(draft.service_areas), areasKey(sub.service_areas));
  const types = new Set([...draft.credentials, ...sub.credentials].map((c) => c.type));
  for (const t of types) cmp(`credentials.${t}`, pick(draft.credentials.find((c) => c.type === t), CRED_KEYS), pick(sub.credentials.find((c) => c.type === t), CRED_KEYS));
  return out;
}

export function reviewRoutes(db: DB, policy: Policy) {
  const r = Router();
  const guard = authorizeVendor(db);

  r.get('/policy', requireStaff, (_req, res) => res.json(policy));

  // Staff accepts/corrects canonical fields. Changed-vs-draft values require a reason -> field_corrections row.
  r.put('/vendors/:id/canonical', requireStaff, guard, (req, res) => {
    const vendorId = req.params.id;
    const parsed = CanonicalBody.safeParse(req.body);
    if (!parsed.success) return res.status(422).json({ error: 'invalid_body', issues: parsed.error.issues });
    const body = parsed.data;

    const problems: string[] = [];
    for (const s of body.services) if (!policy.service_categories.includes(s.category)) problems.push(`unknown category: ${s.category}`);
    const credTypes = body.credentials.map((c) => c.type);
    if (new Set(credTypes).size !== credTypes.length) problems.push('duplicate credential type');
    const areas = body.service_areas.map((a) => a.area.trim().toLowerCase());
    if (new Set(areas).size !== areas.length) problems.push('duplicate service area');
    if (problems.length) return res.status(422).json({ error: 'invalid_body', problems });

    // Diff against the stored draft (if any). Original values always come from the server's copy.
    let changes = new Map<string, { original: unknown; corrected: unknown }>();
    let packetText = '';
    if (body.draft_id !== null) {
      const row = db.prepare(
        'SELECT d.draft_json, p.vendor_id, p.raw_text FROM ai_drafts d JOIN intake_packets p ON p.id = d.packet_id WHERE d.id = ?')
        .get(body.draft_id) as { draft_json: string; vendor_id: string; raw_text: string } | undefined;
      if (!row || row.vendor_id !== vendorId) return res.status(422).json({ error: 'draft_not_for_vendor' });
      packetText = row.raw_text;
      changes = diffAgainstDraft(draftToCanonical(VendorDraft.parse(JSON.parse(row.draft_json)), body.draft_id), body);
    }
    const byField = new Map(body.corrections.map((c) => [c.field, c]));
    const missingReason = [...changes.keys()].filter((f) => !byField.get(f)?.reason);
    if (missingReason.length) return res.status(422).json({ error: 'reason_required', fields: missingReason });
    const badQuote = [...changes.keys()].filter((f) => { const q = byField.get(f)!.source_quote; return q !== null && !packetText.includes(q); });
    if (badQuote.length) return res.status(422).json({ error: 'correction_quote_not_in_packet', fields: badQuote });

    const now = auditNow();
    const actor = req.user!.id;
    db.transaction(() => {
      const f = body.fields;
      const b = (x: boolean | null) => (x === null ? null : x ? 1 : 0);
      // Any canonical edit after approval resets to in_review (spec §1).
      db.prepare(`UPDATE vendors SET company_name=?, contact_name=?, contact_email=?, contact_phone=?, w9_received=?, agreement_accepted=?,
                  fields_accepted_by=?, fields_accepted_at=?, status='in_review', approved_by=NULL, approved_at=NULL WHERE id=?`)
        .run(f.company_name, f.contact_name, f.contact_email, f.contact_phone, b(f.w9_received), b(f.agreement_accepted), actor, now, vendorId);

      db.prepare('DELETE FROM service_areas WHERE vendor_id = ?').run(vendorId);
      const insArea = db.prepare('INSERT INTO service_areas (vendor_id, area, source_quote) VALUES (?,?,?)');
      for (const a of body.service_areas) insArea.run(vendorId, a.area.trim(), a.source_quote);

      db.prepare('DELETE FROM pricing_items WHERE service_id IN (SELECT id FROM vendor_services WHERE vendor_id = ?)').run(vendorId);
      db.prepare('DELETE FROM vendor_services WHERE vendor_id = ?').run(vendorId);
      const insSvc = db.prepare('INSERT INTO vendor_services (vendor_id, category, availability_text, emergency) VALUES (?,?,?,?)');
      const insPrice = db.prepare(`INSERT INTO pricing_items (service_id, kind, basis, amount_low, amount_high, unit, applies_to, qualifier_text, effective_date, source_quote)
                                   VALUES (?,?,?,?,?,?,?,?,?,?)`);
      for (const s of body.services) {
        const sid = insSvc.run(vendorId, s.category, s.availability_text, s.emergency).lastInsertRowid;
        for (const p of s.pricing_items as PricingItem[])
          insPrice.run(sid, p.kind, p.basis, p.amount_low, p.amount_high, p.unit, p.applies_to, p.qualifier_text, p.effective_date, p.source_quote);
      }

      // Credentials: keep staff verification only if the evidence (ref + expiry) is unchanged.
      const existing = new Map((db.prepare('SELECT * FROM credentials WHERE vendor_id = ?').all(vendorId) as any[]).map((c) => [c.type, c]));
      for (const c of body.credentials) {
        const old = existing.get(c.type);
        const keepVerified = old && old.evidence_ref === c.evidence_ref && old.expires_on === c.expires_on;
        db.prepare(`INSERT INTO credentials (vendor_id, type, evidence_ref, expires_on, vendor_claim, source_quote, verified_by, verified_at)
                    VALUES (?,?,?,?,?,?,?,?)
                    ON CONFLICT (vendor_id, type) DO UPDATE SET evidence_ref=excluded.evidence_ref, expires_on=excluded.expires_on,
                      vendor_claim=excluded.vendor_claim, source_quote=excluded.source_quote,
                      verified_by=excluded.verified_by, verified_at=excluded.verified_at`)
          .run(vendorId, c.type, c.evidence_ref, c.expires_on, c.vendor_claim, c.source_quote,
            keepVerified ? old.verified_by : null, keepVerified ? old.verified_at : null);
        existing.delete(c.type);
      }
      for (const type of existing.keys()) db.prepare('DELETE FROM credentials WHERE vendor_id = ? AND type = ?').run(vendorId, type);

      const insCorr = db.prepare(`INSERT INTO field_corrections (draft_id, field, original_value, corrected_value, source_quote, reason, actor_id, created_at)
                                  VALUES (?,?,?,?,?,?,?,?)`);
      for (const [field, v] of changes) {
        const c = byField.get(field)!;
        insCorr.run(body.draft_id, field, JSON.stringify(v.original), JSON.stringify(v.corrected), c.source_quote, c.reason, actor, now);
      }
    })();
    res.json({ vendor: loadVendor(db, vendorId, policy), corrections_saved: changes.size });
  });

  r.post('/vendors/:id/credentials/:type/verify', requireStaff, guard, (req, res) => {
    const { id, type } = req.params as { id: string; type: string };
    const now = auditNow();
    const info = db.prepare('UPDATE credentials SET verified_by = ?, verified_at = ? WHERE vendor_id = ? AND type = ?').run(req.user!.id, now, id, type);
    if (info.changes === 0) return res.status(404).json({ error: 'credential_not_found' });
    const c = db.prepare('SELECT type, expires_on, verified_by, verified_at FROM credentials WHERE vendor_id = ? AND type = ?').get(id, type) as any;
    res.json({ ...c, status: deriveCredentialStatus(c, policy.as_of_date) });
  });

  r.post('/vendors/:id/approve', requireStaff, guard, (req, res) => {
    const id = req.params.id;
    const result = evaluateApproval(loadVendor(db, id, policy)!, policy);
    if (!result.ok) return res.status(422).json({ unmet: result.unmet });
    const now = auditNow();
    db.prepare("UPDATE vendors SET status='approved', approved_by=?, approved_at=? WHERE id=?").run(req.user!.id, now, id);
    res.json({ id, status: 'approved', approved_by: req.user!.id, approved_at: now });
  });

  // Pricing lines are returned as stated (basis + qualifiers), never merged into one price.
  r.get('/approved', requireStaff, (_req, res) => {
    const ids = db.prepare("SELECT id FROM vendors WHERE status = 'approved' ORDER BY company_name, id").all() as { id: string }[];
    res.json(ids.map(({ id }) => {
      const v = loadVendor(db, id, policy)!;
      return {
        id: v.id, company_name: v.company_name, contact_name: v.contact_name, contact_email: v.contact_email, contact_phone: v.contact_phone,
        services: v.services, service_areas: v.service_areas,
        credentials: v.credentials.map((c: any) => ({ type: c.type, evidence_ref: c.evidence_ref, expires_on: c.expires_on, status: c.status })),
        approved_by: v.approved_by, approved_at: v.approved_at,
      };
    }));
  });

  return r;
}
