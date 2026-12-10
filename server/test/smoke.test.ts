import { describe, expect, it } from 'vitest';
import { makeTestApp } from './helpers.js';

describe('smoke: seed + auth', () => {
  const { api, db, as } = makeTestApp();

  it('seeds 4 users, 4 sessions, 3 vendors in_review, no packets', () => {
    const n = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    expect([n('users'), n('sessions'), n('vendors'), n('intake_packets')]).toEqual([4, 4, 3, 0]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM vendors WHERE status='in_review'").get()).toEqual({ n: 3 });
  });

  it('demo-login returns a token that works on /api/me', async () => {
    const login = await api.post('/api/demo-login').send({ user_id: 'u-staff' }).expect(200);
    const me = await api.get('/api/me').set('Authorization', `Bearer ${login.body.token}`).expect(200);
    expect(me.body).toEqual({ id: 'u-staff', role: 'staff', name: 'Office Reviewer', vendor_id: null });
  });

  it('vendor /api/me carries vendor_id from the session', async () => {
    const me = await api.get('/api/me').set(as('u-vendor-a')).expect(200);
    expect(me.body).toMatchObject({ role: 'vendor', vendor_id: 'vendor-001' });
  });

  it('401 without token or with an invalid token; 404 for unknown demo user', async () => {
    await api.get('/api/me').expect(401);
    await api.get('/api/me').set('Authorization', 'Bearer nope').expect(401);
    await api.post('/api/demo-login').send({ user_id: 'u-nobody' }).expect(404);
  });

  it('packet text is immutable at the DB level', () => {
    db.prepare("INSERT INTO intake_packets VALUES ('P-1','vendor-001','email','original','u-vendor-a','2026-12-08',NULL)").run();
    expect(() => db.prepare("UPDATE intake_packets SET raw_text='x' WHERE id='P-1'").run()).toThrow(/immutable/);
    expect(() => db.prepare("DELETE FROM intake_packets WHERE id='P-1'").run()).toThrow(/immutable/);
  });
});
