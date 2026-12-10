import fs from 'node:fs';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { seedDb } from '../src/seedData.js';
import { createApp } from '../src/app.js';
import type { Extractor } from '../src/extractor/index.js';
import { draftToCanonical, type CanonicalBody } from '@newco/shared';
export type { CanonicalBody };

const fixture = (name: string) => JSON.parse(fs.readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8'));

export interface FixturePacket { packet_id: string; vendor_id: string; source_type: string; text: string }
export const PACKETS: Record<string, FixturePacket> = Object.fromEntries(
  [...fixture('vendor_packets.json'), fixture('injection_packet.json')].map((p: FixturePacket) => [p.packet_id, p]),
);
export const POLICY = fixture('demo_policy.json');

/** Fresh in-memory DB + app per test file (fixture extractor, PROMPT_VERSION=v2 via vitest env). */
export function makeTestApp(opts: { extractor?: Extractor } = {}) {
  const db = openDb(':memory:');
  seedDb(db);
  const app = createApp({ db, extractor: opts.extractor });
  const tokenOf = (userId: string) =>
    (db.prepare('SELECT token FROM sessions WHERE user_id = ?').get(userId) as { token: string }).token;
  const as = (userId: string) => ({ Authorization: `Bearer ${tokenOf(userId)}` });
  const api = request(app);

  /** POST /api/vendors/:vendorId/packets with a fixture packet's text. Returns the raw response. */
  const submit = (userId: string, vendorId: string, packetId: string, extraBody: object = {}) =>
    api.post(`/api/vendors/${vendorId}/packets`).set(as(userId))
      .send({ source_type: PACKETS[packetId].source_type, raw_text: PACKETS[packetId].text, ...extraBody });

  /** Staff: latest draft for a vendor, found through the staff view of the packets list. */
  const latestDraft = async (vendorId: string) => {
    const list = await api.get(`/api/vendors/${vendorId}/packets`).set(as('u-staff')).expect(200);
    const drafts = list.body.packets.flatMap((p: { drafts: { id: number }[] }) => p.drafts);
    const draftId = drafts.at(-1).id as number;
    const res = await api.get(`/api/drafts/${draftId}`).set(as('u-staff')).expect(200);
    return res.body as DraftResponse;
  };

  /** Staff: accept the draft as-is (optionally edited), via PUT canonical. Usage: `await accept(v, edit).expect(200)`. */
  const accept = (vendorId: string, edit?: (body: CanonicalBody) => void) => ({
    expect: async (status: number) => {
      const d = await latestDraft(vendorId);
      const body = draftToCanonical(d.draft, d.id);
      edit?.(body);
      return api.put(`/api/vendors/${vendorId}/canonical`).set(as('u-staff')).send(body).expect(status);
    },
  });

  const verify = (vendorId: string, type: 'insurance' | 'license', userId = 'u-staff') =>
    api.post(`/api/vendors/${vendorId}/credentials/${type}/verify`).set(as(userId));
  const approve = (vendorId: string, userId = 'u-staff') =>
    api.post(`/api/vendors/${vendorId}/approve`).set(as(userId));

  return { db, app, api, as, submit, latestDraft, accept, verify, approve };
}

// ---- API contracts used by the tests (implemented in step 4/5) ----

export interface DraftResponse {
  id: number; packet_id: string; mode: 'fixture' | 'live'; prompt_version: string;
  simulated: boolean; controlled_mistake: boolean; draft: any;
}
