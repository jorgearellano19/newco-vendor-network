import { z } from 'zod';

// Zod mirror of schemas/draft.schema.json (input of the tool submit_vendor_draft).
export const FieldName = z.enum(['company_name', 'contact_name', 'contact_email', 'contact_phone', 'category', 'availability', 'emergency_availability']);
export const PricingKind = z.enum(['rate', 'fee', 'minimum', 'estimate', 'quote_required']);
export const PricingBasis = z.enum(['hourly', 'per_visit', 'starting_at', 'estimate_range', 'quote_required']);
export const CredentialType = z.enum(['insurance', 'license']);
export const FlagType = z.enum(['missing', 'conflict', 'ambiguous', 'suspicious_instruction', 'needs_verification']);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export const DraftPricingItem = z.object({
  kind: PricingKind,
  basis: PricingBasis,
  amount_low: z.number().nullable(),
  amount_high: z.number().nullable(),
  unit: z.string().nullable(),
  applies_to: z.string(),
  qualifier_text: z.string().nullable(),
  effective_date: isoDate.nullable(),
  source_quote: z.string(),
});

export const VendorDraft = z.object({
  fields: z.array(z.object({
    field: FieldName,
    value: z.string().nullable(),
    source_quote: z.string().nullable(),
    confidence: z.enum(['low', 'medium', 'high']),
  })),
  service_areas: z.array(z.object({ area: z.string(), source_quote: z.string() })),
  pricing_items: z.array(DraftPricingItem),
  credentials: z.array(z.object({
    type: CredentialType,
    evidence_ref: z.string().nullable(),
    expires_on: isoDate.nullable(),
    vendor_claim: z.string().nullable(),
    source_quote: z.string(),
  })),
  informational: z.object({ w9_mentioned: z.boolean(), agreement_mentioned: z.boolean() }),
  flags: z.array(z.object({
    type: FlagType,
    field: z.string(),
    message: z.string(),
    source_quote: z.string().nullable(),
  })),
});
export type VendorDraft = z.infer<typeof VendorDraft>;
export type DraftPricingItem = z.infer<typeof DraftPricingItem>;
