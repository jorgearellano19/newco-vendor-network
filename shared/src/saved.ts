import type { CanonicalBody } from './canonical.js';
import { CRED_KEYS, PRICING_KEYS } from './diff.js';

const pick = (o: any, keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, o?.[k] ?? null]));

/**
 * Saved vendor record (GET /api/vendors/:id) -> canonical form values, so the review form shows what staff saved,
 * not the AI draft. null if staff never accepted fields (then the form starts from the draft or the empty manual form).
 */
export function vendorToCanonical(v: any, draftId: number | null): CanonicalBody | null {
  if (!v?.fields_accepted_by) return null;
  return {
    draft_id: draftId,
    fields: {
      company_name: v.company_name ?? null, contact_name: v.contact_name ?? null,
      contact_email: v.contact_email ?? null, contact_phone: v.contact_phone ?? null,
      w9_received: v.w9_received ?? null, agreement_accepted: v.agreement_accepted ?? null,
    },
    service_areas: (v.service_areas ?? []).map((a: any) => ({ area: a.area, source_quote: a.source_quote ?? null })),
    services: (v.services ?? []).map((s: any) => ({
      category: s.category, availability_text: s.availability_text ?? null, emergency: s.emergency ?? 'unknown',
      pricing_items: (s.pricing_items ?? []).map((p: any) => pick(p, PRICING_KEYS)),
    })),
    credentials: (v.credentials ?? []).map((c: any) => pick(c, CRED_KEYS)),
    corrections: [],
  } as CanonicalBody;
}
