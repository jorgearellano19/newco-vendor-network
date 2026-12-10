/**
 * Learning demo (spec §9), driven ONLY through the HTTP API with demo sessions (no SQL writes):
 *  1. vendor C submits VN-003 (the app's extractor runs with PROMPT_VERSION=v1),
 *  2. staff corrects pricing_items[0] with source quote + reason via PUT canonical -> field_corrections row,
 *  3. staff re-runs the same packet with prompt v2.
 */
import fs from 'node:fs';
import path from 'node:path';
import { draftToCanonical, type DraftPricingItem } from '@newco/shared';
import { ROOT } from './config.js';
import { fixturePackets } from './extractor/fixture-adapter.js';

export interface DraftSummary {
  draft_id: number; prompt_version: string; mode: string; model: string | null;
  simulated: boolean; controlled_mistake: boolean; pricing0: DraftPricingItem | null; flags: string[];
}
export interface LearningResult {
  packetId: string; v1: DraftSummary; v2: DraftSummary;
  /** null when the v1 draft already states the range (e.g. a live model that did not err): nothing to correct. */
  correction: { field: string; corrected_value: Record<string, unknown>; source_quote: string; reason: string } | null;
  correctionsSaved: number;
  /** Other staff choices the review needed (e.g. a free-text category mapped to a policy category), each with a reason. */
  otherCorrections: { field: string; corrected_value: unknown; reason: string }[];
}

const VENDOR = 'vendor-003';
const VENDOR_USER = 'u-vendor-c';

export async function runLearningDemo(baseUrl: string): Promise<LearningResult> {
  const call = async (method: string, url: string, token: string | null, body?: unknown, expect = 200) => {
    const res = await fetch(`${baseUrl}/api${url}`, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (res.status !== expect) throw new Error(`${method} ${url} -> ${res.status} ${JSON.stringify(json)}`);
    return json as any;
  };
  const login = async (user: string) => (await call('POST', '/demo-login', null, { user_id: user })).token as string;
  const vendor = await login(VENDOR_USER);
  const staff = await login('u-staff');

  const draftSummary = async (id: number): Promise<DraftSummary & { draft: any }> => {
    const d = await call('GET', `/drafts/${id}`, staff);
    return { draft_id: d.id, prompt_version: d.prompt_version, mode: d.mode, model: d.model, simulated: d.simulated,
      controlled_mistake: d.controlled_mistake, pricing0: d.draft.pricing_items[0] ?? null,
      flags: d.draft.flags.map((f: any) => `${f.type}:${f.field}`), draft: d.draft };
  };
  const redraft = async (packetId: string, version: string) =>
    (await call('POST', `/packets/${encodeURIComponent(packetId)}/drafts`, staff, { prompt_version: version }, 201)).draft_id as number;

  // 1. Vendor submits the packet text exactly as in the fixture.
  const fx = fixturePackets().find((p) => p.packet_id === 'VN-003')!;
  const source_type = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/vendor_packets.json'), 'utf8'))
    .find((p: any) => p.packet_id === 'VN-003').source_type;
  const sub = await call('POST', `/vendors/${VENDOR}/packets`, vendor, { source_type, raw_text: fx.text }, 201);
  const packetId: string = sub.packet.id;

  // The submit-time draft should be v1; if extraction failed or used another version, staff runs v1 explicitly.
  const list = await call('GET', `/vendors/${VENDOR}/packets`, staff);
  const atSubmit = list.packets.find((p: any) => p.id === packetId).drafts.at(-1);
  const v1Id = atSubmit && atSubmit.prompt_version === 'v1' ? atSubmit.id as number : await redraft(packetId, 'v1');
  const v1 = await draftSummary(v1Id);

  // 2. Staff correction, values from fixtures/correction_example.json, saved through the normal review route.
  const ex = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/correction_example.json'), 'utf8'));
  const body = draftToCanonical(v1.draft, v1Id);
  const items = body.services[0].pricing_items;
  if (!items[0]) throw new Error('v1 draft has no pricing item to correct');
  // Correct only what is actually wrong: the reason ("invented midpoint") must be true for THIS draft.
  const wrong = (['kind', 'basis', 'amount_low', 'amount_high'] as const)
    .some((k) => (items[0] as Record<string, unknown>)[k] !== ex.corrected_value[k]);
  let correction: LearningResult['correction'] = null;
  body.corrections = [];
  if (wrong) {
    items[0] = { ...items[0], ...ex.corrected_value, source_quote: ex.source_quote };
    correction = { field: ex.field, corrected_value: ex.corrected_value, source_quote: ex.source_quote, reason: ex.reason };
    body.corrections.push({ field: ex.field, corrected_value: items[0], source_quote: ex.source_quote, reason: ex.reason });
  }

  // As in the UI's category select: a category outside the policy list must be chosen by staff, with a reason.
  const otherCorrections: LearningResult['otherCorrections'] = [];
  const { service_categories: cats } = await call('GET', '/policy', staff) as { service_categories: string[] };
  const svc = body.services[0];
  if (!cats.includes(svc.category)) {
    const match = cats.find((c) => svc.category.toLowerCase().includes(c.toLowerCase()));
    if (!match) throw new Error(`draft category "${svc.category}" matches no policy category (${cats.join(', ')})`);
    const reason = `Draft category "${svc.category}" is free text; the policy category is "${match}".`;
    svc.category = match;
    otherCorrections.push({ field: 'category', corrected_value: match, reason });
    body.corrections.push({ field: 'category', corrected_value: match, source_quote: null, reason });
  }
  const saved = await call('PUT', `/vendors/${VENDOR}/canonical`, staff, body);

  // 3. Same packet, prompt v2.
  const v2 = await draftSummary(await redraft(packetId, 'v2'));

  const strip = ({ draft: _d, ...s }: DraftSummary & { draft: unknown }) => s;
  return { packetId, v1: strip(v1), v2: strip(v2), correction, correctionsSaved: saved.corrections_saved, otherCorrections };
}

const label = (d: DraftSummary) =>
  d.mode === 'fixture'
    ? `SIMULATED (fixture)${d.controlled_mistake ? ', CONTROLLED MISTAKE' : ''}`
    : `LIVE ${d.model ?? 'model'} + prompt ${d.prompt_version}`;
const cell = (v: unknown) => { const s = v === undefined ? '(unchanged)' : JSON.stringify(v); return s.length > 34 ? `${s.slice(0, 31)}...` : s; };
const pad = (s: string, n: number) => s.padEnd(n);

/** Before/after table for pricing_items[0] plus the flag diff (v1 -> v2). */
export function formatLearning(r: LearningResult): string {
  const keys = ['kind', 'basis', 'amount_low', 'amount_high', 'unit', 'qualifier_text', 'source_quote'] as const;
  const corr = (r.correction ? { ...r.correction.corrected_value, source_quote: r.correction.source_quote } : {}) as Record<string, unknown>;
  const rows = keys.map((k) => {
    const a = (r.v1.pricing0 as any)?.[k], b = corr[k] ?? a, c = (r.v2.pricing0 as any)?.[k];
    const mark = JSON.stringify(a) === JSON.stringify(c) ? ' ' : '*';
    return `${mark} ${pad(k, 15)} ${pad(cell(a), 36)} ${pad(cell(b), 36)} ${cell(c)}`;
  });
  const added = r.v2.flags.filter((f) => !r.v1.flags.includes(f));
  const removed = r.v1.flags.filter((f) => !r.v2.flags.includes(f));
  return [
    `Learning demo ${r.packetId} (vendor-003)`,
    `  v1 draft #${r.v1.draft_id}: ${label(r.v1)}`,
    `  v2 draft #${r.v2.draft_id}: ${label(r.v2)}`,
    '',
    `pricing_items[0]  (* = v1 and v2 differ)`,
    `  ${pad('key', 15)} ${pad('v1 draft (before)', 36)} ${pad('staff correction', 36)} v2 draft (after)`,
    ...rows,
    '',
    `Correction saved via PUT /api/vendors/vendor-003/canonical: ${r.correctionsSaved} row(s) in field_corrections`,
    ...(r.correction
      ? [`  field: ${r.correction.field}`, `  reason: ${r.correction.reason}`, `  source_quote: "${r.correction.source_quote}"`]
      : ['  pricing_items[0]: no correction, the v1 draft already keeps the stated range (kind, basis, amounts)']),
    ...r.otherCorrections.map((c) => `  also: ${c.field} -> ${JSON.stringify(c.corrected_value)} (${c.reason})`),
    '',
    'Flags v1 -> v2:',
    ...added.map((f) => `  + ${f}`), ...removed.map((f) => `  - ${f}`),
    ...(added.length + removed.length === 0 ? ['  (no change)'] : []),
    '',
    'Not proven: one packet only, no eval set; the v1 fixture is a synthetic controlled mistake; live variance not measured.',
  ].join('\n');
}
