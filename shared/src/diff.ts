import type { CanonicalBody } from './canonical.js';

// Draft-vs-submission diff. Server uses it to decide which changes need a reason; the review UI uses it
// to show "reason required" before submitting. Paths: fields.<name>, category, availability,
// emergency_availability, pricing_items[i], services[i], service_areas, credentials.<type>.
export const PRICING_KEYS = ['kind', 'basis', 'amount_low', 'amount_high', 'unit', 'applies_to', 'qualifier_text', 'effective_date', 'source_quote'] as const;
export const CRED_KEYS = ['type', 'evidence_ref', 'expires_on', 'vendor_claim', 'source_quote'] as const;
const pick = (o: any, keys: readonly string[]) => (o == null ? null : Object.fromEntries(keys.map((k) => [k, o[k] ?? null])));
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const areasKey = (a: CanonicalBody['service_areas']) =>
  [...a].map((x) => ({ area: x.area, source_quote: x.source_quote ?? null })).sort((x, y) => x.area.localeCompare(y.area));

export type Changes = Map<string, { original: unknown; corrected: unknown }>;

export function diffAgainstDraft(draft: CanonicalBody, sub: CanonicalBody): Changes {
  const out: Changes = new Map();
  const cmp = (path: string, original: unknown, corrected: unknown) => {
    if (!same(original, corrected)) out.set(path, { original: original ?? null, corrected: corrected ?? null });
  };
  for (const k of Object.keys(draft.fields) as (keyof CanonicalBody['fields'])[]) cmp(`fields.${k}`, draft.fields[k], sub.fields[k]);
  const d0 = draft.services[0], s0 = sub.services[0];
  cmp('category', d0?.category, s0?.category);
  cmp('availability', d0?.availability_text, s0?.availability_text);
  cmp('emergency_availability', d0?.emergency, s0?.emergency);
  const dp = d0?.pricing_items ?? [], sp = s0?.pricing_items ?? [];
  for (let i = 0; i < Math.max(dp.length, sp.length); i++) cmp(`pricing_items[${i}]`, pick(dp[i], PRICING_KEYS), pick(sp[i], PRICING_KEYS));
  for (let i = 1; i < sub.services.length; i++) cmp(`services[${i}]`, null, sub.services[i]);
  cmp('service_areas', areasKey(draft.service_areas), areasKey(sub.service_areas));
  const types = new Set([...draft.credentials, ...sub.credentials].map((c) => c.type));
  for (const t of types) cmp(`credentials.${t}`, pick(draft.credentials.find((c) => c.type === t), CRED_KEYS), pick(sub.credentials.find((c) => c.type === t), CRED_KEYS));
  return out;
}
