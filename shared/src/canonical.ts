import { z } from 'zod';
import { CredentialType, PricingBasis, PricingKind, type VendorDraft } from './draft.js';

export const Emergency = z.enum(['yes', 'by_confirmation', 'no', 'unknown']);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const text = z.string().trim().min(1).nullable();

/** Pricing item as stored. Amounts are nullable and, when present, positive: 0 is never a placeholder. */
export const PricingItem = z.object({
  kind: PricingKind,
  basis: PricingBasis,
  amount_low: z.number().positive().nullable(),
  amount_high: z.number().positive().nullable(),
  unit: z.string().nullable(),
  applies_to: z.string().trim().min(1),
  qualifier_text: z.string().nullable(),
  effective_date: isoDate.nullable(),
  source_quote: z.string().trim().min(1),
}).superRefine((p, ctx) => {
  if ((p.kind === 'quote_required' || p.basis === 'quote_required') && (p.amount_low !== null || p.amount_high !== null))
    ctx.addIssue({ code: 'custom', message: 'quote_required items must have null amounts' });
  if (p.amount_low !== null && p.amount_high !== null && p.amount_high < p.amount_low)
    ctx.addIssue({ code: 'custom', message: 'amount_high must be >= amount_low' });
});
export type PricingItem = z.infer<typeof PricingItem>;

export const CanonicalCredential = z.object({
  type: CredentialType,
  evidence_ref: text,
  expires_on: isoDate.nullable(),
  vendor_claim: z.string().nullable(),
  source_quote: z.string().nullable(),
});

/** Body of PUT /api/vendors/:id/canonical (spec §4). Unknown keys (vendor_id, status, role...) are stripped. */
export const CanonicalBody = z.object({
  draft_id: z.number().int().nullable().default(null),
  fields: z.object({
    company_name: text, contact_name: text, contact_email: text, contact_phone: text,
    w9_received: z.boolean().nullable(), agreement_accepted: z.boolean().nullable(),
  }),
  service_areas: z.array(z.object({ area: z.string().trim().min(1), source_quote: z.string().nullable() })),
  services: z.array(z.object({
    category: z.string().trim().min(1),
    availability_text: z.string().nullable(),
    emergency: Emergency.default('unknown'),
    pricing_items: z.array(PricingItem),
  })),
  credentials: z.array(CanonicalCredential),
  corrections: z.array(z.object({
    field: z.string().min(1),
    original_value: z.unknown().optional(),
    corrected_value: z.unknown().optional(),
    source_quote: z.string().nullable().default(null),
    reason: z.string().trim().min(1, 'reason is required'),
  })).default([]),
});
export type CanonicalBody = z.infer<typeof CanonicalBody>;

/**
 * Draft -> canonical values, unchanged. One draft = one service.
 * Used by the server (to diff a submission against the draft), the review UI (prefill) and tests.
 */
export function draftToCanonical(draft: VendorDraft, draftId: number | null): CanonicalBody {
  const f = (name: string) => draft.fields.find((x) => x.field === name)?.value ?? null;
  const em = f('emergency_availability');
  const emergency = em === 'yes' || em === 'by_confirmation' || em === 'no' ? em : 'unknown';
  return {
    draft_id: draftId,
    fields: {
      company_name: f('company_name'), contact_name: f('contact_name'), contact_email: f('contact_email'),
      contact_phone: f('contact_phone'),
      w9_received: draft.informational.w9_mentioned, agreement_accepted: draft.informational.agreement_mentioned,
    },
    service_areas: draft.service_areas.map((a) => ({ area: a.area, source_quote: a.source_quote })),
    services: [{
      category: f('category') ?? '', availability_text: f('availability'), emergency,
      pricing_items: draft.pricing_items.map((p) => ({ ...p })),
    }],
    credentials: draft.credentials.map((c) => ({ ...c })),
    corrections: [],
  };
}
