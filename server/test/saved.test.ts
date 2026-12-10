import { describe, it, expect, beforeAll } from 'vitest';
import { makeTestApp, PACKETS, type CanonicalBody } from './helpers.js';
import { createExtractor } from '../src/extractor/index.js';
import { draftToCanonical, vendorToCanonical } from '@newco/shared';

// Review form shows SAVED values after a reload; re-saving an already logged correction neither asks for the reason
// again nor writes a duplicate row; staff can read the correction log.
describe('saved canonical values and the correction log', () => {
  const t = makeTestApp({ extractor: createExtractor({ ...process.env, PROMPT_VERSION: 'v1' }) });
  const quote = 'Typical clean estimated $290-$420 per visit, final price only after walkthrough';
  let draftId: number;
  let saved: CanonicalBody;

  const put = (body: CanonicalBody) => t.api.put('/api/vendors/vendor-003/canonical').set(t.as('u-staff')).send(body);
  const corrections = () => t.db.prepare('SELECT field, reason FROM field_corrections ORDER BY id').all();

  beforeAll(async () => {
    await t.submit('u-vendor-c', 'vendor-003', 'VN-003').expect(201);
    const d = await t.latestDraft('vendor-003');
    draftId = d.id;
    saved = draftToCanonical(d.draft, d.id);
    saved.services[0].pricing_items[0] = { ...saved.services[0].pricing_items[0], kind: 'estimate', basis: 'estimate_range',
      amount_low: 290, amount_high: 420, qualifier_text: 'final price only after walkthrough', source_quote: quote };
    saved.corrections = [{ field: 'pricing_items[0]', source_quote: quote, reason: '355 is an invented midpoint' }];
    await put(saved).expect(200);
  });

  it('vendorToCanonical(GET /vendors/:id) gives back exactly what was saved', async () => {
    const v = await t.api.get('/api/vendors/vendor-003').set(t.as('u-staff')).expect(200);
    expect(vendorToCanonical(v.body, draftId)).toEqual({ ...saved, corrections: [] });
  });

  it('vendorToCanonical returns null for a vendor whose fields were never accepted', async () => {
    const v = await t.api.get('/api/vendors/vendor-001').set(t.as('u-staff')).expect(200);
    expect(vendorToCanonical(v.body, null)).toBeNull();
  });

  it('re-saving the same corrected value needs no new reason and writes no duplicate row', async () => {
    const res = await put({ ...saved, corrections: [] }).expect(200);
    expect(res.body.corrections_saved).toBe(0);
    expect(corrections()).toEqual([{ field: 'pricing_items[0]', reason: '355 is an invented midpoint' }]);
  });

  it('a different value on the same path is a new change and needs its own reason', async () => {
    const body = structuredClone(saved);
    body.services[0].pricing_items[0].amount_high = 400;
    body.corrections = [];
    expect((await put(body).expect(422)).body).toMatchObject({ error: 'reason_required', fields: ['pricing_items[0]'] });
  });

  it('GET /api/vendors/:id/corrections lists the log for staff, with parsed values', async () => {
    const res = await t.api.get('/api/vendors/vendor-003/corrections').set(t.as('u-staff')).expect(200);
    expect(res.body).toEqual([expect.objectContaining({
      draft_id: draftId, prompt_version: 'v1', field: 'pricing_items[0]', actor_id: 'u-staff', reason: '355 is an invented midpoint',
      source_quote: quote,
      original_value: expect.objectContaining({ amount_low: 355 }),
      corrected_value: expect.objectContaining({ amount_low: 290, amount_high: 420 }),
    })]);
    expect(PACKETS['VN-003'].text).toContain(res.body[0].source_quote);
  });

  it('the correction log is staff-only (vendor 403, even for their own vendor)', async () => {
    await t.api.get('/api/vendors/vendor-003/corrections').set(t.as('u-vendor-c')).expect(403);
    await t.api.get('/api/vendors/vendor-003/corrections').set(t.as('u-vendor-a')).expect(403);
    await t.api.get('/api/vendors/vendor-003/corrections').expect(401);
  });
});
