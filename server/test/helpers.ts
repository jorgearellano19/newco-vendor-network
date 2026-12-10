import fs from 'node:fs';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { seedDb } from '../src/seedData.js';
import { createApp } from '../src/app.js';

const fixture = (name: string) => JSON.parse(fs.readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8'));

export interface FixturePacket { packet_id: string; vendor_id: string; source_type: string; text: string }
export const PACKETS: Record<string, FixturePacket> = Object.fromEntries(
  [...fixture('vendor_packets.json'), fixture('injection_packet.json')].map((p: FixturePacket) => [p.packet_id, p]),
);
export const POLICY = fixture('demo_policy.json');

/** Fresh in-memory DB + app per test file (fixture extractor, PROMPT_VERSION=v2 via vitest env). */
export function makeTestApp() {
  const db = openDb(':memory:');
  seedDb(db);
  const app = createApp({ db });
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

export interface CanonicalBody {
  draft_id: number | null;
  fields: { company_name: string | null; contact_name: string | null; contact_email: string | null;
    contact_phone: string | null; w9_received: boolean; agreement_accepted: boolean };
  service_areas: { area: string; source_quote: string | null }[];
  services: { category: string; availability_text: string | null; emergency: string; pricing_items: any[] }[];
  credentials: { type: string; evidence_ref: string | null; expires_on: string | null; vendor_claim: string | null; source_quote: string | null }[];
  corrections: { field: string; original_value: unknown; corrected_value: unknown; source_quote: string | null; reason: string }[];
}

/**
 * Draft -> PUT canonical body, unchanged values (so no corrections are required).
 * One draft = one service (approved plan). Correction field paths: `fields.<name>`, `category`, `availability`,
 * `emergency_availability`, `service_areas`, `pricing_items[i]`, `credentials.<type>`.
 */
export function draftToCanonical(draft: any, draftId: number | null): CanonicalBody {
  const f = (name: string) => draft.fields.find((x: any) => x.field === name)?.value ?? null;
  const emergency = ['yes', 'by_confirmation', 'no'].includes(f('emergency_availability')) ? f('emergency_availability') : 'unknown';
  return {
    draft_id: draftId,
    fields: {
      company_name: f('company_name'), contact_name: f('contact_name'), contact_email: f('contact_email'),
      contact_phone: f('contact_phone'),
      w9_received: draft.informational.w9_mentioned, agreement_accepted: draft.informational.agreement_mentioned,
    },
    service_areas: draft.service_areas.map((a: any) => ({ area: a.area, source_quote: a.source_quote })),
    services: [{ category: f('category'), availability_text: f('availability'), emergency, pricing_items: structuredClone(draft.pricing_items) }],
    credentials: draft.credentials.map((c: any) => ({ ...c })),
    corrections: [],
  };
}
