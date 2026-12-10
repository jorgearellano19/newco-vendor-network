import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { makeTestApp, PACKETS } from './helpers.js';
import { createExtractor } from '../src/extractor/index.js';
import { runLearningDemo, formatLearning, type LearningResult } from '../src/learning.js';

// Spec §9: VN-003 drafted with v1, staff correction through the normal API, re-run with v2.
describe('learning demo (VN-003, v1 -> correction -> v2) over real HTTP', () => {
  const t = makeTestApp({ extractor: createExtractor({ ...process.env, PROMPT_VERSION: 'v1' }) });
  let server: Server;
  let r: LearningResult;

  beforeAll(async () => {
    server = t.app.listen(0);
    const { port } = server.address() as AddressInfo;
    r = await runLearningDemo(`http://127.0.0.1:${port}`);
  });
  afterAll(() => { server.close(); });

  it('the vendor submits VN-003 and the first draft uses prompt v1 (controlled mistake: midpoint 355)', () => {
    expect(r.packetId).toBe('VN-003');
    expect(r.v1).toMatchObject({ prompt_version: 'v1', controlled_mistake: true });
    expect(r.v1.pricing0).toMatchObject({ kind: 'rate', amount_low: 355, amount_high: null });
  });

  it('the correction is saved through PUT canonical and becomes one field_corrections row', () => {
    expect(r.correctionsSaved).toBe(1);
    expect(r.otherCorrections).toEqual([]); // fixture v1 category is already a policy category
    const rows = t.db.prepare('SELECT * FROM field_corrections').all() as any[];
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row).toMatchObject({ draft_id: r.v1.draft_id, field: 'pricing_items[0]', actor_id: 'u-staff' });
    expect(JSON.parse(row.original_value)).toMatchObject({ amount_low: 355, basis: 'per_visit' });
    expect(JSON.parse(row.corrected_value)).toMatchObject({ kind: 'estimate', basis: 'estimate_range', amount_low: 290, amount_high: 420 });
    expect(PACKETS['VN-003'].text).toContain(row.source_quote);
    expect(row.reason).toMatch(/midpoint/);
  });

  it('does not save a "midpoint" correction when the v1 draft already keeps the range', async () => {
    // Like the live run: a model that keeps the range even under prompt v1 (v2 fixture content, labelled v1).
    const good = createExtractor({ ...process.env, PROMPT_VERSION: 'v2' });
    const ok = makeTestApp({ extractor: { extract: async (p) =>
      ({ ...(await good.extract({ ...p, promptVersion: 'v2' })), promptVersion: p.promptVersion ?? 'v1' }) } });
    const s2 = ok.app.listen(0);
    try {
      const r2 = await runLearningDemo(`http://127.0.0.1:${(s2.address() as AddressInfo).port}`);
      expect(r2.correction).toBeNull();
      expect(r2.correctionsSaved).toBe(0);
      expect(ok.db.prepare('SELECT COUNT(*) AS n FROM field_corrections').get()).toEqual({ n: 0 });
      expect(formatLearning(r2)).toContain('no correction');
    } finally { s2.close(); }
  });

  it('the v2 re-run of the same packet keeps the range and adds the insurance conflict flag', () => {
    expect(r.v2).toMatchObject({ prompt_version: 'v2', controlled_mistake: false });
    expect(r.v2.draft_id).not.toBe(r.v1.draft_id);
    expect(r.v2.pricing0).toMatchObject({ kind: 'estimate', basis: 'estimate_range', amount_low: 290, amount_high: 420 });
    expect(r.v1.flags).not.toContain('conflict:credentials.insurance');
    expect(r.v2.flags).toContain('conflict:credentials.insurance');
  });

  it('the packet text is stored exactly once and unchanged', () => {
    const rows = t.db.prepare('SELECT raw_text FROM intake_packets').all() as { raw_text: string }[];
    expect(rows).toEqual([{ raw_text: PACKETS['VN-003'].text }]);
  });

  it('prints a before/after diff with the SIMULATED label', () => {
    const out = formatLearning(r);
    expect(out).toContain('SIMULATED (fixture)');
    expect(out).toMatch(/amount_low\s+355\s+290\s+290/);
    expect(out).toContain('+ conflict:credentials.insurance');
  });
});
