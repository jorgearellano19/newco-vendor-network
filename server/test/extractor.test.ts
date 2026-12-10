// Spec §6 + §8 optional: extractor failure -> packet saved with extraction_error, manual canonical save still works.
// Also: quote verification (rule 11) and the staff-only redraft route used by the v1 -> v2 learning demo.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeTestApp, PACKETS, type CanonicalBody } from './helpers.js';
import type { Extractor } from '../src/extractor/index.js';
import { postValidate } from '../src/extractor/post-validate.js';

const throwing: Extractor = { extract: async () => { throw new Error('model unavailable'); } };
const hanging: Extractor = { extract: () => new Promise(() => {}) };
const invalid: Extractor = { extract: async () => ({ draft: { fields: 'nope' } as any, mode: 'live', promptVersion: 'v2', simulated: false }) };

/** What a reviewer types into the empty manual form for VN-001 (no draft -> no corrections). */
const manualVn001: CanonicalBody = {
  draft_id: null,
  fields: { company_name: 'Tide HVAC Demo LLC', contact_name: 'Taylor Demo', contact_email: 'taylor@tide-hvac.example',
    contact_phone: '843-555-0101', w9_received: true, agreement_accepted: true },
  service_areas: [{ area: 'Harbor Island', source_quote: 'We serve Harbor Island and Mainland District' }],
  services: [{ category: 'HVAC', availability_text: 'Monday-Friday 8am-5pm', emergency: 'by_confirmation', pricing_items: [
    { kind: 'rate', basis: 'hourly', amount_low: 175, amount_high: null, unit: 'USD/hour', applies_to: 'standard labor',
      qualifier_text: null, effective_date: '2026-12-01', source_quote: 'Standard labor $175 per hour' },
    { kind: 'quote_required', basis: 'quote_required', amount_low: null, amount_high: null, unit: null, applies_to: 'emergency rates',
      qualifier_text: null, effective_date: null, source_quote: 'Emergency rates require a separate quote.' },
  ] }],
  credentials: [
    { type: 'license', evidence_ref: 'DEMO-HVAC-001', expires_on: '2027-12-31', vendor_claim: null, source_quote: null },
    { type: 'insurance', evidence_ref: 'DEMO-COI-001', expires_on: '2027-03-31', vendor_claim: null, source_quote: null },
  ],
  corrections: [],
};

afterEach(() => { vi.unstubAllEnvs(); });

describe('extractor failure fallback', () => {
  for (const [name, extractor, env] of [
    ['adapter throws', throwing, {}],
    ['adapter output fails schema validation', invalid, {}],
    ['adapter times out', hanging, { LIVE_TIMEOUT_MS: '50' }],
    ['FORCE_EXTRACTOR_FAILURE=true', undefined, { FORCE_EXTRACTOR_FAILURE: 'true' }],
  ] as const) {
    it(`${name}: 201, packet saved verbatim with extraction_error, no draft`, async () => {
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
      const t = makeTestApp({ extractor });
      const res = await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
      expect(res.body.draft_created).toBe(false);
      expect(res.body.packet.extraction_error).toBeTruthy();
      const row = t.db.prepare('SELECT raw_text, extraction_error FROM intake_packets WHERE id = ?').get('VN-001') as any;
      expect(row.raw_text).toBe(PACKETS['VN-001'].text);
      expect(row.extraction_error).toBe(res.body.packet.extraction_error);
      expect(t.db.prepare('SELECT COUNT(*) AS n FROM ai_drafts').get()).toEqual({ n: 0 });
    });
  }

  it('manual canonical save (no draft) -> verify -> approve still works', async () => {
    const t = makeTestApp({ extractor: throwing });
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    const list = await t.api.get('/api/vendors/vendor-001/packets').set(t.as('u-staff')).expect(200);
    expect(list.body.packets[0].drafts).toEqual([]);
    await t.api.put('/api/vendors/vendor-001/canonical').set(t.as('u-staff')).send(manualVn001).expect(200);
    await t.verify('vendor-001', 'license').expect(200);
    await t.verify('vendor-001', 'insurance').expect(200);
    await t.approve('vendor-001').expect(200);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM field_corrections').get()).toEqual({ n: 0 });
  });
});

describe('quote verification (all adapters)', () => {
  const text = PACKETS['VN-001'].text;
  const base = () => ({
    fields: [
      { field: 'company_name', value: 'Tide HVAC Demo LLC', source_quote: 'Tide HVAC Demo LLC.', confidence: 'high' },
      { field: 'contact_name', value: 'Someone Else', source_quote: 'Contact Someone Else', confidence: 'high' },
    ],
    service_areas: [{ area: 'Harbor Island', source_quote: 'We serve Harbor Island' }, { area: 'Pine Key', source_quote: 'We serve Pine Key' }],
    pricing_items: [{ kind: 'rate', basis: 'hourly', amount_low: 150, amount_high: null, unit: 'USD/hour', applies_to: 'labor',
      qualifier_text: null, effective_date: null, source_quote: 'Standard labor $150 per hour' }],
    credentials: [],
    informational: { w9_mentioned: true, agreement_mentioned: true },
    flags: [],
  });

  it('keeps verbatim quotes; nulls fields and drops items whose quote is not in the packet, with a flag each', () => {
    const d = postValidate(base(), text);
    expect(d.fields[0]).toMatchObject({ value: 'Tide HVAC Demo LLC' });
    expect(d.fields[1]).toMatchObject({ value: null, source_quote: null });
    expect(d.service_areas.map((a) => a.area)).toEqual(['Harbor Island']);
    expect(d.pricing_items).toEqual([]); // invented $150 never reaches staff as a suggestion
    expect(d.flags.map((f) => f.field)).toEqual(['contact_name', 'service_areas.Pine Key', 'pricing_items[0]']);
  });

  it('throws on schema-invalid output (caller turns it into extraction_error)', () => {
    expect(() => postValidate({ ...base(), pricing_items: [{ kind: 'guess' }] }, text)).toThrow();
  });
});

describe('POST /api/packets/:id/drafts (staff re-run with a prompt version)', () => {
  it('VN-003 v1 (controlled mistake, midpoint 355) then v2 (range kept, conflict flag); both drafts stored', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-c', 'vendor-003', 'VN-003').expect(201);
    const v1 = await t.api.post('/api/packets/VN-003/drafts').set(t.as('u-staff')).send({ prompt_version: 'v1' }).expect(201);
    const v2 = await t.api.post('/api/packets/VN-003/drafts').set(t.as('u-staff')).send({ prompt_version: 'v2' }).expect(201);
    const d1 = (await t.api.get(`/api/drafts/${v1.body.draft_id}`).set(t.as('u-staff')).expect(200)).body;
    const d2 = (await t.api.get(`/api/drafts/${v2.body.draft_id}`).set(t.as('u-staff')).expect(200)).body;
    expect(d1).toMatchObject({ prompt_version: 'v1', simulated: true, controlled_mistake: true });
    expect(d1.draft.pricing_items[0]).toMatchObject({ amount_low: 355, amount_high: null });
    expect(d2).toMatchObject({ prompt_version: 'v2', simulated: true, controlled_mistake: false });
    expect(d2.draft.pricing_items[0]).toMatchObject({ basis: 'estimate_range', amount_low: 290, amount_high: 420 });
    expect(d2.draft.flags.some((f: { type: string }) => f.type === 'conflict')).toBe(true);
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM ai_drafts WHERE packet_id = 'VN-003'").get()).toEqual({ n: 3 });
  });

  it('staff only; 404 unknown packet; 422 unknown prompt version', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-c', 'vendor-003', 'VN-003').expect(201);
    await t.api.post('/api/packets/VN-003/drafts').set(t.as('u-vendor-c')).send({ prompt_version: 'v1' }).expect(403);
    await t.api.post('/api/packets/VN-003/drafts').send({ prompt_version: 'v1' }).expect(401);
    await t.api.post('/api/packets/VN-999/drafts').set(t.as('u-staff')).send({ prompt_version: 'v1' }).expect(404);
    await t.api.post('/api/packets/VN-003/drafts').set(t.as('u-staff')).send({ prompt_version: 'v9' }).expect(422);
    await t.api.post('/api/packets/VN-003/drafts').set(t.as('u-staff')).send({ prompt_version: '../x' }).expect(422);
  });

  it('extractor failure on re-run -> 502, packet untouched', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-c', 'vendor-003', 'VN-003').expect(201);
    vi.stubEnv('FORCE_EXTRACTOR_FAILURE', 'true');
    const res = await t.api.post('/api/packets/VN-003/drafts').set(t.as('u-staff')).send({ prompt_version: 'v2' }).expect(502);
    expect(res.body.error).toMatch(/FORCE_EXTRACTOR_FAILURE/);
    expect(t.db.prepare("SELECT extraction_error FROM intake_packets WHERE id = 'VN-003'").get()).toEqual({ extraction_error: null });
  });
});
