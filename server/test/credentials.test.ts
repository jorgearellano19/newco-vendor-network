// Spec §8.3 + §5: derived credential status, approval gate, approved list.
import { describe, expect, it } from 'vitest';
import { makeTestApp, POLICY, type CanonicalBody } from './helpers.js';

const AS_OF = POLICY.as_of_date; // 2026-12-08

/** Change one credential in the canonical body, with the required correction + reason. */
const editCredential = (type: string, patch: object | null) => (b: CanonicalBody) => {
  const i = b.credentials.findIndex((c) => c.type === type);
  const corrected = patch === null ? null : { ...b.credentials[i], ...patch };
  if (patch === null) b.credentials.splice(i, 1); else b.credentials[i] = corrected as any;
  b.corrections.push({ field: `credentials.${type}`, original_value: null, corrected_value: corrected,
    source_quote: null, reason: 'test scenario' });
};

const codes = (res: { body: { unmet: { code: string }[] } }) => res.body.unmet.map((u) => u.code);
const unmet = (res: { body: { unmet: { code: string; status?: string }[] } }, code: string) => res.body.unmet.find((u) => u.code === code);

describe('derived credential status (pure)', () => {
  it('missing -> needs_review -> expired -> unverified -> valid, expiry inclusive', async () => {
    const { deriveCredentialStatus } = await import('../src/policy/credentialStatus.js');
    const v = { verified_at: '2026-12-08T10:00:00Z' };
    expect(deriveCredentialStatus(undefined, AS_OF)).toBe('missing');
    expect(deriveCredentialStatus({ expires_on: null, ...v }, AS_OF)).toBe('needs_review');
    expect(deriveCredentialStatus({ expires_on: '2026-12-07', ...v }, AS_OF)).toBe('expired');
    expect(deriveCredentialStatus({ expires_on: '2026-12-07', verified_at: null }, AS_OF)).toBe('expired');
    expect(deriveCredentialStatus({ expires_on: '2026-12-08', verified_at: null }, AS_OF)).toBe('unverified');
    expect(deriveCredentialStatus({ expires_on: '2026-12-08', ...v }, AS_OF)).toBe('valid');
  });
});

describe('evaluateApproval (pure)', () => {
  const base = () => ({
    company_name: 'Co', contact_name: 'C', contact_email: 'c@x.example', contact_phone: null,
    fields_accepted_by: 'u-staff', w9_received: false, agreement_accepted: false,
    services: [{ category: 'Cleaning', pricing_items: [{ kind: 'quote_required', basis: 'quote_required', amount_low: null, amount_high: null }] }],
    service_areas: [{ area: 'harbor island' }],
    credentials: [{ type: 'insurance', expires_on: '2027-01-01', verified_at: '2026-12-08T10:00:00Z' }],
  });
  const run = async (agg: any) => (await import('../src/policy/evaluateApproval.js')).evaluateApproval(agg, POLICY);

  it('ok with quote_required pricing, case-insensitive area, no W-9/agreement, no license for Cleaning', async () => {
    expect(await run(base())).toEqual({ ok: true, unmet: [] });
  });
  it('each rule reports its own code', async () => {
    const cases: [string, (a: any) => void][] = [
      ['COMPANY_CONTACT', (a) => { a.contact_email = null; }],
      ['CATEGORY', (a) => { a.services[0].category = 'Plumbing'; }],
      ['CATEGORY', (a) => { a.services = []; }],
      ['SERVICE_AREA', (a) => { a.service_areas = [{ area: 'Mainland District' }]; }],
      ['PRICING', (a) => { a.services[0].pricing_items = [{ kind: 'rate', basis: 'hourly', amount_low: null, amount_high: null }]; }],
      ['PRICING', (a) => { a.services[0].pricing_items = []; }],
      ['INSURANCE', (a) => { a.credentials = []; }],
      ['LICENSE', (a) => { a.services[0].category = 'HVAC'; }],
      ['FIELDS_ACCEPTED', (a) => { a.fields_accepted_by = null; }],
    ];
    for (const [code, mutate] of cases) {
      const agg = base(); mutate(agg);
      const r = await run(agg);
      expect(r.ok, code).toBe(false);
      expect(r.unmet.map((u: { code: string }) => u.code), code).toContain(code);
    }
  });
});

describe('approval gate via API', () => {
  it('VN-003: insurance expired -> 422 INSURANCE even after staff verify ("fully insured" ignored)', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-c', 'vendor-003', 'VN-003').expect(201);
    await t.accept('vendor-003').expect(200);
    const v = await t.verify('vendor-003', 'insurance').expect(200);
    expect(v.body.status).toBe('expired');
    const res = await t.approve('vendor-003').expect(422);
    expect(codes(res)).toEqual(['INSURANCE']);
    expect(unmet(res, 'INSURANCE')?.status).toBe('expired');
  });

  it('VN-001: unverified license -> 422 LICENSE', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.accept('vendor-001').expect(200);
    await t.verify('vendor-001', 'insurance').expect(200);
    const res = await t.approve('vendor-001').expect(422);
    expect(codes(res)).toEqual(['LICENSE']);
    expect(unmet(res, 'LICENSE')?.status).toBe('unverified');
  });

  it('VN-001: license row missing -> 422 LICENSE (missing); verifying a missing credential -> 404', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.accept('vendor-001', editCredential('license', null)).expect(200);
    await t.verify('vendor-001', 'license').expect(404);
    await t.verify('vendor-001', 'insurance').expect(200);
    const res = await t.approve('vendor-001').expect(422);
    expect(unmet(res, 'LICENSE')?.status).toBe('missing');
  });

  it('VN-001: insurance expiry == as_of_date is valid (inclusive) -> 200', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.accept('vendor-001', editCredential('insurance', { expires_on: AS_OF })).expect(200);
    await t.verify('vendor-001', 'insurance').expect(200);
    await t.verify('vendor-001', 'license').expect(200);
    await t.approve('vendor-001').expect(200);
  });

  it('VN-001: missing insurance expiry -> 422 INSURANCE needs_review', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.accept('vendor-001', editCredential('insurance', { expires_on: null })).expect(200);
    await t.verify('vendor-001', 'insurance').expect(200);
    await t.verify('vendor-001', 'license').expect(200);
    const res = await t.approve('vendor-001').expect(422);
    expect(unmet(res, 'INSURANCE')?.status).toBe('needs_review');
  });

  it('VN-001: verified before fields accepted -> 422 FIELDS_ACCEPTED only', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.accept('vendor-001').expect(200);
    await t.verify('vendor-001', 'insurance').expect(200);
    await t.verify('vendor-001', 'license').expect(200);
    t.db.prepare("UPDATE vendors SET fields_accepted_by = NULL, fields_accepted_at = NULL WHERE id = 'vendor-001'").run();
    expect(codes(await t.approve('vendor-001').expect(422))).toEqual(['FIELDS_ACCEPTED']);
  });

  it('changing evidence after verify clears verification', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.accept('vendor-001').expect(200);
    await t.verify('vendor-001', 'insurance').expect(200);
    await t.accept('vendor-001', editCredential('insurance', { evidence_ref: 'DEMO-COI-001-B' })).expect(200);
    const v = await t.api.get('/api/vendors/vendor-001').set(t.as('u-staff')).expect(200);
    expect(v.body.credentials.find((c: { type: string }) => c.type === 'insurance').status).toBe('unverified');
  });

  it('VN-002: approvable after insurance verified (no license needed, W-9/agreement absent)', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-b', 'vendor-002', 'VN-002').expect(201);
    await t.accept('vendor-002').expect(200);
    await t.verify('vendor-002', 'insurance').expect(200);
    await t.approve('vendor-002').expect(200);
  });

  it('VN-001 fully verified + accepted -> 200, listed in /api/approved with pricing lines intact; later edit resets to in_review', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.accept('vendor-001').expect(200);
    await t.verify('vendor-001', 'insurance').expect(200);
    await t.verify('vendor-001', 'license').expect(200);
    const ok = await t.approve('vendor-001').expect(200);
    expect(ok.body.status).toBe('approved');

    const list = await t.api.get('/api/approved').set(t.as('u-staff')).expect(200);
    expect(list.body).toHaveLength(1);
    const v = list.body[0];
    expect(v).toMatchObject({ id: 'vendor-001', company_name: 'Tide HVAC Demo LLC', approved_by: 'u-staff' });
    expect(v.approved_at).toBeTruthy();
    expect(v.services[0].category).toBe('HVAC');
    expect(v.services[0].pricing_items.map((p: { basis: string }) => p.basis)).toEqual(['hourly', 'hourly', 'per_visit', 'quote_required']);
    expect(v.service_areas.map((a: { area: string }) => a.area)).toContain('Harbor Island');
    expect(v.credentials.map((c: { type: string; expires_on: string }) => [c.type, c.expires_on]))
      .toEqual(expect.arrayContaining([['license', '2027-12-31'], ['insurance', '2027-03-31']]));

    await t.accept('vendor-001', (b) => {
      b.fields.contact_phone = '843-555-0199';
      b.corrections.push({ field: 'fields.contact_phone', original_value: null, corrected_value: '843-555-0199', source_quote: null, reason: 'phone change test' });
    }).expect(200);
    const after = await t.api.get('/api/vendors/vendor-001').set(t.as('u-staff')).expect(200);
    expect(after.body.status).toBe('in_review');
    expect((await t.api.get('/api/approved').set(t.as('u-staff')).expect(200)).body).toHaveLength(0);
  });
});
