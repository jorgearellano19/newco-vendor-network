import { describe, it, expect, beforeAll } from 'vitest';
import { makeTestApp, PACKETS } from './helpers.js';
import { postValidate } from '../src/extractor/post-validate.js';
import { draftToCanonical } from '@newco/shared';

// Review follow-ups: (1) a save can't skip the correction log by omitting draft_id;
// (2) post-validation flags amounts / expiry dates that their own source quote does not state.

describe('PUT canonical: draft_id is required once the vendor has a draft', () => {
  const t = makeTestApp();
  beforeAll(async () => { await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201); });

  it('rejects draft_id null when a draft exists (no unlogged edits)', async () => {
    const d = await t.latestDraft('vendor-001');
    const body = { ...draftToCanonical(d.draft, null) };
    body.fields.company_name = 'Changed Without Reason LLC';
    const res = await t.api.put('/api/vendors/vendor-001/canonical').set(t.as('u-staff')).send(body).expect(422);
    expect(res.body).toMatchObject({ error: 'draft_id_required', draft_ids: [d.id] });
    expect(t.db.prepare('SELECT company_name FROM vendors WHERE id = ?').get('vendor-001')).toEqual({ company_name: null });
  });

  it('still accepts the same save with the draft_id, and the change then needs a reason', async () => {
    const d = await t.latestDraft('vendor-001');
    const body = draftToCanonical(d.draft, d.id);
    body.fields.company_name = 'Changed Without Reason LLC';
    await t.api.put('/api/vendors/vendor-001/canonical').set(t.as('u-staff')).send(body).expect(422)
      .then((r) => expect(r.body.error).toBe('reason_required'));
  });

  it('manual save (draft_id null) still works for a vendor with no draft at all', async () => {
    const t2 = makeTestApp({ extractor: { extract: async () => { throw new Error('down'); } } });
    await t2.submit('u-vendor-b', 'vendor-002', 'VN-002').expect(201);
    const body = draftToCanonical({ fields: [], service_areas: [], pricing_items: [], credentials: [],
      informational: { w9_mentioned: false, agreement_mentioned: false }, flags: [] }, null);
    body.services[0].category = 'Landscaping';
    await t2.api.put('/api/vendors/vendor-002/canonical').set(t2.as('u-staff')).send(body).expect(200);
  });
});

describe('post-validation: values must be stated in their own quote', () => {
  const text = PACKETS['VN-003'].text;
  const draft = (pricing: object[], creds: object[] = []) => ({
    fields: [], service_areas: [], pricing_items: pricing, credentials: creds,
    informational: { w9_mentioned: false, agreement_mentioned: false }, flags: [],
  });
  const price = (amount_low: number | null, amount_high: number | null, source_quote: string) => ({
    kind: 'estimate', basis: 'estimate_range', amount_low, amount_high, unit: 'USD/visit', applies_to: 'clean',
    qualifier_text: null, effective_date: null, source_quote,
  });
  const ins = (expires_on: string | null, source_quote: string) =>
    ({ type: 'insurance', evidence_ref: 'DEMO-COI-003', expires_on, vendor_claim: null, source_quote });
  const guardFlags = (d: ReturnType<typeof postValidate>) => d.flags.filter((f) => f.message.includes('not stated in its source quote'));

  it('flags a midpoint amount the quote never states (the v1 mistake), keeping the value for staff', () => {
    const d = postValidate(draft([price(355, null, 'Typical clean estimated $290-$420 per visit')]), text);
    expect(d.pricing_items[0].amount_low).toBe(355);
    expect(guardFlags(d)).toEqual([expect.objectContaining({ type: 'ambiguous', field: 'pricing_items[0]',
      source_quote: 'Typical clean estimated $290-$420 per visit' })]);
    expect(guardFlags(d)[0].message).toContain('355');
  });

  it('accepts amounts that are in the quote, including number words and thousands separators', () => {
    const vn1 = PACKETS['VN-001'].text, vn2 = PACKETS['VN-002'].text;
    expect(guardFlags(postValidate(draft([price(290, 420, 'Typical clean estimated $290-$420 per visit')]), text))).toEqual([]);
    expect(guardFlags(postValidate(draft([price(1, null, 'minimum one hour')]), vn1))).toEqual([]);
    expect(guardFlags(postValidate(draft([price(2, null, 'minimum two visits per month')]), vn2))).toEqual([]);
    expect(guardFlags(postValidate(draft([price(1200, null, 'Clean')]), 'Clean $1,200 total'))).toHaveLength(1); // quote lacks it
    expect(guardFlags(postValidate(draft([price(1200, null, 'Clean $1,200 total')]), 'Clean $1,200 total'))).toEqual([]);
  });

  it('does not treat a digit inside a word or a longer number as a match', () => {
    expect(guardFlags(postValidate(draft([price(29, null, 'Typical clean estimated $290-$420 per visit')]), text))).toHaveLength(1);
  });

  it('flags an expiry date the credential quote does not state; accepts written-out dates', () => {
    const claimOnly = postValidate(draft([], [ins('2026-11-30', 'We are fully insured')]), text);
    expect(guardFlags(claimOnly)).toEqual([expect.objectContaining({ type: 'ambiguous', field: 'credentials.insurance' })]);
    const stated = postValidate(draft([], [ins('2026-11-30', 'Attached synthetic insurance record DEMO-COI-003 says expires November 30, 2026')]), text);
    expect(guardFlags(stated)).toEqual([]);
    expect(guardFlags(postValidate(draft([], [ins(null, 'We are fully insured')]), text))).toEqual([]);
  });

  it('adds no such flag to any v2 fixture draft (they are all stated)', async () => {
    const fx = await import('../../fixtures/drafts.v2.json', { with: { type: 'json' } });
    for (const [id, d] of Object.entries((fx.default as any).drafts)) {
      const p = PACKETS[id];
      expect(guardFlags(postValidate(d, p.text)), id).toEqual([]);
    }
  });
});
