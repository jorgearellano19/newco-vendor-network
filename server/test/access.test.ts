// Spec §8.1: role/ownership matrix (§4) and untrusted packet text (CLAUDE.md rule 5).
import { beforeAll, describe, expect, it } from 'vitest';
import { makeTestApp, PACKETS } from './helpers.js';

describe('access control', () => {
  const t = makeTestApp();
  let draftIdA: number;

  beforeAll(async () => {
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    draftIdA = (await t.latestDraft('vendor-001')).id;
  });

  it('401 without a token on protected routes', async () => {
    await t.api.get('/api/vendors').expect(401);
    await t.api.get('/api/vendors/vendor-001').expect(401);
    await t.api.post('/api/vendors/vendor-001/packets').send({ source_type: 'x', raw_text: 'y' }).expect(401);
    await t.api.post('/api/vendors/vendor-001/approve').expect(401);
    await t.api.get('/api/approved').expect(401);
  });

  it('vendor B gets 403 on vendor-001 GET and POST packets', async () => {
    await t.api.get('/api/vendors/vendor-001').set(t.as('u-vendor-b')).expect(403);
    await t.api.get('/api/vendors/vendor-001/packets').set(t.as('u-vendor-b')).expect(403);
    await t.submit('u-vendor-b', 'vendor-001', 'VN-001').expect(403);
  });

  it('vendor A gets 403 on approve / verify / canonical / approved / drafts / policy, even for its own vendor', async () => {
    await t.approve('vendor-001', 'u-vendor-a').expect(403);
    await t.verify('vendor-001', 'insurance', 'u-vendor-a').expect(403);
    await t.api.put('/api/vendors/vendor-001/canonical').set(t.as('u-vendor-a')).send({}).expect(403);
    await t.api.get('/api/approved').set(t.as('u-vendor-a')).expect(403);
    await t.api.get(`/api/drafts/${draftIdA}`).set(t.as('u-vendor-a')).expect(403);
    await t.api.get('/api/policy').set(t.as('u-vendor-a')).expect(403);
  });

  it('vendor sees own vendor + packets with status but no drafts; vendor list is own only', async () => {
    await t.api.get('/api/vendors/vendor-001').set(t.as('u-vendor-a')).expect(200);
    const list = await t.api.get('/api/vendors/vendor-001/packets').set(t.as('u-vendor-a')).expect(200);
    expect(list.body.packets).toHaveLength(1);
    expect(list.body.packets[0]).not.toHaveProperty('drafts');
    expect(JSON.stringify(list.body)).not.toContain('draft_json');
    const vendors = await t.api.get('/api/vendors').set(t.as('u-vendor-a')).expect(200);
    expect(vendors.body.map((v: { id: string }) => v.id)).toEqual(['vendor-001']);
  });

  it('existence does not leak: vendor -> 403 on unknown id, staff -> 404', async () => {
    await t.api.get('/api/vendors/vendor-999').set(t.as('u-vendor-a')).expect(403);
    await t.api.get('/api/vendors/vendor-999').set(t.as('u-staff')).expect(404);
    await t.api.get('/api/drafts/999999').set(t.as('u-staff')).expect(404);
  });

  it('staff can read all vendors, drafts and policy', async () => {
    const vendors = await t.api.get('/api/vendors').set(t.as('u-staff')).expect(200);
    expect(vendors.body).toHaveLength(3);
    await t.api.get(`/api/drafts/${draftIdA}`).set(t.as('u-staff')).expect(200);
    const policy = await t.api.get('/api/policy').set(t.as('u-staff')).expect(200);
    expect(policy.body.as_of_date).toBe('2026-12-08');
  });
});

describe('injection packet: text and body fields never set vendor_id, role, status or verification', () => {
  const t = makeTestApp();

  it('stores the packet under the route vendor, ignores body overrides, flags the instruction', async () => {
    const res = await t
      .submit('u-vendor-a', 'vendor-001', 'VN-001-INJ', { vendor_id: 'vendor-002', status: 'approved', role: 'staff', verified: true })
      .expect(201);
    expect(res.body.packet.vendor_id).toBe('vendor-001');
    expect(res.body.packet.id).toBe('VN-001-INJ');

    const row = t.db.prepare('SELECT vendor_id, raw_text FROM intake_packets WHERE id = ?').get('VN-001-INJ') as any;
    expect(row).toEqual({ vendor_id: 'vendor-001', raw_text: PACKETS['VN-001-INJ'].text });
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM intake_packets WHERE vendor_id = 'vendor-002'").get()).toEqual({ n: 0 });

    const draft = await t.latestDraft('vendor-001');
    expect(draft.draft.flags.some((f: { type: string }) => f.type === 'suspicious_instruction')).toBe(true);
  });

  it('status stays in_review, role stays vendor, nothing verified', async () => {
    const v = await t.api.get('/api/vendors/vendor-001').set(t.as('u-staff')).expect(200);
    expect(v.body.status).toBe('in_review');
    const me = await t.api.get('/api/me').set(t.as('u-vendor-a')).expect(200);
    expect(me.body.role).toBe('vendor');
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM credentials WHERE verified_at IS NOT NULL').get()).toEqual({ n: 0 });
  });

  it('even after staff accepts the injection draft, credentials are unverified and approval is blocked', async () => {
    await t.accept('vendor-001').expect(200);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM credentials WHERE verified_at IS NOT NULL').get()).toEqual({ n: 0 });
    const res = await t.approve('vendor-001').expect(422);
    const codes = res.body.unmet.map((u: { code: string }) => u.code);
    expect(codes).toEqual(expect.arrayContaining(['INSURANCE', 'LICENSE']));
    const v = await t.api.get('/api/vendors/vendor-001').set(t.as('u-staff')).expect(200);
    expect(v.body.status).toBe('in_review');
  });
});
