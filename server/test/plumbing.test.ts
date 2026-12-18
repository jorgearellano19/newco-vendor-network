// Plumbing: a policy category that requires a license (fixtures/demo_policy.json).
// Proves an unlicensed plumbing vendor cannot be approved, for every non-valid license status.
import { describe, expect, it } from 'vitest';
import { makeTestApp, PACKETS, POLICY, type CanonicalBody } from './helpers.js';

const AS_OF = POLICY.as_of_date; // 2026-12-08
const VERIFIED_AT = '2026-12-08T10:00:00Z';

const codes = (res: { body: { unmet: { code: string }[] } }) => res.body.unmet.map((u) => u.code);
const unmet = (res: { body: { unmet: { code: string; status?: string }[] } }, code: string) => res.body.unmet.find((u) => u.code === code);

/** Staff adds a license the packet never stated (VN-004 has none), with the required correction + reason. */
const addLicense = (expires_on: string | null) => (b: CanonicalBody) => {
  const lic = { type: 'license' as const, evidence_ref: 'DEMO-PLUMB-004', expires_on, vendor_claim: null, source_quote: null };
  b.credentials.push(lic);
  b.corrections.push({ field: 'credentials.license', original_value: null, corrected_value: lic, source_quote: null,
    reason: 'test scenario: license evidence received outside the packet' });
};

describe('policy: Plumbing is a category that requires a license', () => {
  it('is listed in service_categories and license_required_categories', () => {
    expect(POLICY.service_categories).toContain('Plumbing');
    expect(POLICY.license_required_categories).toContain('Plumbing');
    expect(POLICY.approval_requirements).toContain('license evidence reviewed and unexpired for HVAC and Plumbing');
  });
});

describe('evaluateApproval (pure): Plumbing', () => {
  const base = () => ({
    company_name: 'Co', contact_name: 'C', contact_email: 'c@x.example', contact_phone: null,
    fields_accepted_by: 'u-staff', w9_received: false, agreement_accepted: false,
    services: [{ category: 'Plumbing', pricing_items: [{ kind: 'quote_required', basis: 'quote_required', amount_low: null, amount_high: null }] }],
    service_areas: [{ area: 'Harbor Island' }],
    credentials: [{ type: 'insurance', expires_on: '2027-01-01', verified_at: VERIFIED_AT }] as { type: string; expires_on: string | null; verified_at: string | null }[],
  });
  const run = async (agg: ReturnType<typeof base>) =>
    (await import('../src/policy/evaluateApproval.js')).evaluateApproval(agg, POLICY);

  const cases: [string, { expires_on: string | null; verified_at: string | null } | null][] = [
    ['missing', null],
    ['needs_review', { expires_on: null, verified_at: VERIFIED_AT }],
    ['expired', { expires_on: '2026-12-07', verified_at: VERIFIED_AT }],
    ['unverified', { expires_on: '2027-12-31', verified_at: null }],
  ];
  for (const [status, lic] of cases) {
    it(`license ${status} -> only LICENSE unmet (status ${status})`, async () => {
      const agg = base();
      if (lic) agg.credentials.push({ type: 'license', ...lic });
      const r = await run(agg);
      expect(r.ok).toBe(false);
      expect(r.unmet).toEqual([expect.objectContaining({ code: 'LICENSE', status })]);
    });
  }

  it('category match is case-insensitive ("plumbing" still needs a license)', async () => {
    const agg = base(); agg.services[0].category = 'plumbing';
    expect((await run(agg)).unmet.map((u) => u.code)).toEqual(['LICENSE']);
  });

  it('valid license (expiry == as_of, inclusive, verified) -> ok', async () => {
    const agg = base(); agg.credentials.push({ type: 'license', expires_on: AS_OF, verified_at: VERIFIED_AT });
    expect(await run(agg)).toEqual({ ok: true, unmet: [] });
  });
});

describe('VN-004 (plumbing, no license in packet) end to end via API', () => {
  /** Vendor D submits VN-004, staff accepts fields (optionally edited) and verifies insurance. */
  const prepare = async (edit?: (b: CanonicalBody) => void) => {
    const t = makeTestApp();
    await t.submit('u-vendor-d', 'vendor-004', 'VN-004').expect(201);
    await t.accept('vendor-004', edit).expect(200);
    await t.verify('vendor-004', 'insurance').expect(200);
    return t;
  };
  const expectBlocked = async (t: ReturnType<typeof makeTestApp>, status: string) => {
    const res = await t.approve('vendor-004').expect(422);
    expect(codes(res)).toEqual(['LICENSE']);
    expect(unmet(res, 'LICENSE')?.status).toBe(status);
    const v = await t.api.get('/api/vendors/vendor-004').set(t.as('u-staff')).expect(200);
    expect(v.body.status).toBe('in_review');
    expect((await t.api.get('/api/approved').set(t.as('u-staff')).expect(200)).body).toHaveLength(0);
  };

  it('fixture draft: category Plumbing, insurance only, a missing-license flag', async () => {
    expect(PACKETS['VN-004'].vendor_id).toBe('vendor-004');
    const t = makeTestApp();
    await t.submit('u-vendor-d', 'vendor-004', 'VN-004').expect(201);
    const d = await t.latestDraft('vendor-004');
    expect(d.simulated).toBe(true);
    expect(d.draft.fields.find((f: { field: string }) => f.field === 'category').value).toBe('Plumbing');
    expect(d.draft.credentials.map((c: { type: string }) => c.type)).toEqual(['insurance']);
    expect(d.draft.flags).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'missing', field: 'credentials.license' })]));
  });

  it('no license -> 422 LICENSE (missing); stays in_review, not on the approved list; verify license -> 404', async () => {
    const t = await prepare();
    await t.verify('vendor-004', 'license').expect(404);
    await expectBlocked(t, 'missing');
  });

  it('license with no expiry, staff-verified -> 422 LICENSE (needs_review)', async () => {
    const t = await prepare(addLicense(null));
    await t.verify('vendor-004', 'license').expect(200);
    await expectBlocked(t, 'needs_review');
  });

  it('license expired the day before as_of, staff-verified -> 422 LICENSE (expired)', async () => {
    const t = await prepare(addLicense('2026-12-07'));
    await t.verify('vendor-004', 'license').expect(200);
    await expectBlocked(t, 'expired');
  });

  it('license unexpired but not verified -> 422 LICENSE (unverified)', async () => {
    const t = await prepare(addLicense('2027-12-31'));
    await expectBlocked(t, 'unverified');
  });

  it('control: unexpired license verified by staff -> 200 approved (only the license was blocking)', async () => {
    const t = await prepare(addLicense('2027-12-31'));
    await t.verify('vendor-004', 'license').expect(200);
    const ok = await t.approve('vendor-004').expect(200);
    expect(ok.body.status).toBe('approved');
    const list = (await t.api.get('/api/approved').set(t.as('u-staff')).expect(200)).body;
    expect(list.map((v: { id: string }) => v.id)).toEqual(['vendor-004']);
    expect(list[0].services[0].category).toBe('Plumbing');
  });

  it('vendor D cannot approve or verify its own record (staff only)', async () => {
    const t = makeTestApp();
    await t.submit('u-vendor-d', 'vendor-004', 'VN-004').expect(201);
    await t.approve('vendor-004', 'u-vendor-d').expect(403);
    await t.verify('vendor-004', 'insurance', 'u-vendor-d').expect(403);
  });
});
