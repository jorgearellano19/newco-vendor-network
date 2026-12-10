// Spec §8.2: pricing is preserved as stated (CLAUDE.md rule 3), packet text immutable (rule 8),
// corrections need a reason (spec §4).
import { beforeAll, describe, expect, it } from 'vitest';
import { makeTestApp, PACKETS } from './helpers.js';

type Row = { kind: string; basis: string; amount_low: number | null; amount_high: number | null; unit: string | null;
  applies_to: string; qualifier_text: string | null; source_quote: string };

describe('pricing persistence after submit -> staff accept', () => {
  const t = makeTestApp();
  const pricing = (vendorId: string) => t.db.prepare(
    `SELECT p.kind, p.basis, p.amount_low, p.amount_high, p.unit, p.applies_to, p.qualifier_text, p.source_quote
       FROM pricing_items p JOIN vendor_services s ON s.id = p.service_id WHERE s.vendor_id = ? ORDER BY p.id`,
  ).all(vendorId) as Row[];

  beforeAll(async () => {
    await t.submit('u-vendor-a', 'vendor-001', 'VN-001').expect(201);
    await t.submit('u-vendor-b', 'vendor-002', 'VN-002').expect(201);
    await t.submit('u-vendor-c', 'vendor-003', 'VN-003').expect(201);
    for (const v of ['vendor-001', 'vendor-002', 'vendor-003']) await t.accept(v).expect(200);
  });

  it('VN-001: hourly 175 + minimum 1 hour + fee 65 per_visit + quote_required with NULL amounts (not 0)', () => {
    const rows = pricing('vendor-001');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ kind: 'rate', basis: 'hourly', amount_low: 175, amount_high: null, unit: 'USD/hour' });
    expect(rows[1]).toMatchObject({ kind: 'minimum', amount_low: 1, unit: 'hours' });
    expect(rows[2]).toMatchObject({ kind: 'fee', basis: 'per_visit', amount_low: 65, unit: 'USD/visit' });
    expect(rows[3]).toMatchObject({ kind: 'quote_required', basis: 'quote_required', amount_low: null, amount_high: null,
      applies_to: 'emergency rates' });
  });

  it('VN-002: starting_at 95 per visit + minimum 2 visits/month + quote_required', () => {
    const rows = pricing('vendor-002');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ kind: 'rate', basis: 'starting_at', amount_low: 95, unit: 'USD/visit' });
    expect(rows[1]).toMatchObject({ kind: 'minimum', amount_low: 2, unit: 'visits per month' });
    expect(rows[2]).toMatchObject({ kind: 'quote_required', amount_low: null, amount_high: null, applies_to: 'irrigation repairs' });
  });

  it('VN-003: estimate_range 290..420 with qualifier, no collapsed midpoint', () => {
    const rows = pricing('vendor-003');
    expect(rows).toEqual([expect.objectContaining({ kind: 'estimate', basis: 'estimate_range', amount_low: 290, amount_high: 420 })]);
    expect(rows[0].qualifier_text).toContain('final price only after walkthrough');
    expect(rows.some((r) => r.amount_low === 355 || r.amount_high === 355)).toBe(false);
  });

  it('no stored amount is 0, and every pricing source_quote is a verbatim substring of its packet', () => {
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM pricing_items WHERE amount_low = 0 OR amount_high = 0').get()).toEqual({ n: 0 });
    for (const [v, p] of [['vendor-001', 'VN-001'], ['vendor-002', 'VN-002'], ['vendor-003', 'VN-003']]) {
      for (const r of pricing(v)) {
        expect(r.source_quote).toBeTruthy();
        expect(PACKETS[p].text).toContain(r.source_quote);
      }
    }
  });

  it('raw_text is stored exactly as submitted, under the fixture packet id', () => {
    for (const id of ['VN-001', 'VN-002', 'VN-003']) {
      const row = t.db.prepare('SELECT raw_text, vendor_id FROM intake_packets WHERE id = ?').get(id) as any;
      expect(row).toEqual({ raw_text: PACKETS[id].text, vendor_id: PACKETS[id].vendor_id });
    }
  });

  it('service areas and credentials keep their source quotes', () => {
    const areas = t.db.prepare("SELECT area, source_quote FROM service_areas WHERE vendor_id = 'vendor-001' ORDER BY area").all();
    expect(areas).toEqual([
      { area: 'Harbor Island', source_quote: 'We serve Harbor Island and Mainland District' },
      { area: 'Mainland District', source_quote: 'We serve Harbor Island and Mainland District' },
    ]);
    const cred = t.db.prepare("SELECT source_quote FROM credentials WHERE vendor_id = 'vendor-003' AND type = 'insurance'").get() as any;
    expect(PACKETS['VN-003'].text).toContain(cred.source_quote);
  });
});

describe('canonical save guards', () => {
  const t = makeTestApp();
  beforeAll(async () => { await t.submit('u-vendor-c', 'vendor-003', 'VN-003').expect(201); });

  it('rejects 0 as a placeholder for quote_required', async () => {
    await t.accept('vendor-003', (b) => {
      b.services[0].pricing_items.push({ kind: 'quote_required', basis: 'quote_required', amount_low: 0, amount_high: null,
        unit: null, applies_to: 'deep clean', qualifier_text: null, effective_date: null, source_quote: 'final price only after walkthrough' });
      b.corrections.push({ field: 'pricing_items[1]', original_value: null, corrected_value: b.services[0].pricing_items[1],
        source_quote: 'final price only after walkthrough', reason: 'test' });
    }).expect(422);
  });

  it('a changed value without a reason -> 422; with a reason -> 200 and a field_corrections row (actor from session)', async () => {
    const edit = (reason: string | null) => (b: any) => {
      b.services[0].pricing_items[0].qualifier_text = 'final price only after walkthrough';
      if (reason !== null) b.corrections.push({ field: 'pricing_items[0]', original_value: null,
        corrected_value: b.services[0].pricing_items[0], source_quote: 'final price only after walkthrough', reason });
    };
    await t.accept('vendor-003', edit(null)).expect(422);
    await t.accept('vendor-003', edit('Shorter qualifier; supplies note is not a price condition.')).expect(200);
    const row = t.db.prepare('SELECT field, reason, actor_id, original_value FROM field_corrections').get() as any;
    expect(row).toMatchObject({ field: 'pricing_items[0]', actor_id: 'u-staff' });
    // original_value comes from the stored draft, not from the client (client sent null).
    expect(JSON.parse(row.original_value)).toMatchObject({ basis: 'estimate_range', amount_low: 290, amount_high: 420 });
  });
});
