import { VendorDraft } from '@newco/shared';

type Flag = VendorDraft['flags'][number];

/**
 * Runs on EVERY adapter's output (spec §6). zod-validate (throws on invalid), then enforce rule 11:
 * every source_quote must be a verbatim substring of the packet; otherwise drop the value and add a flag.
 */
export function postValidate(raw: unknown, packetText: string): VendorDraft {
  const d = VendorDraft.parse(raw);
  const ok = (q: string | null) => q === null || packetText.includes(q);
  const added: Flag[] = [];
  const dropped = (field: string, q: string) =>
    added.push({ type: 'ambiguous', field, message: `Source quote not found verbatim in packet; value dropped: "${q.slice(0, 80)}"`, source_quote: null });

  const fields = d.fields.map((f) => {
    if (ok(f.source_quote)) return f;
    dropped(f.field, f.source_quote!);
    return { ...f, value: null, source_quote: null, confidence: 'low' as const };
  });
  const keep = <T extends { source_quote: string }>(items: T[], name: (t: T, i: number) => string) =>
    items.filter((t, i) => (ok(t.source_quote) ? true : (dropped(name(t, i), t.source_quote), false)));
  const service_areas = keep(d.service_areas, (a) => `service_areas.${a.area}`);
  const pricing_items = keep(d.pricing_items, (_p, i) => `pricing_items[${i}]`);
  const credentials = keep(d.credentials, (c) => `credentials.${c.type}`);
  const flags = d.flags.map((f) => (ok(f.source_quote) ? f : { ...f, source_quote: null }));

  return { ...d, fields, service_areas, pricing_items, credentials, flags: [...flags, ...added] };
}
