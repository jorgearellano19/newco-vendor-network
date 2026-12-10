import type { Unmet } from '@newco/shared';
import type { Policy } from './loadPolicy.js';
import { deriveCredentialStatus, type CredentialFacts } from './credentialStatus.js';

/** Everything the approval gate looks at. W-9 / agreement are carried but never evaluated (informational). */
export interface VendorAggregate {
  company_name: string | null; contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  fields_accepted_by: string | null;
  w9_received?: boolean | number | null; agreement_accepted?: boolean | number | null;
  services: { category: string; pricing_items: { kind: string; basis: string; amount_low: number | null; amount_high: number | null }[] }[];
  service_areas: { area: string }[];
  credentials: (CredentialFacts & { type: string })[];
}

const has = (s: string | null | undefined) => !!s && s.trim().length > 0;
const eqi = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const VALID_BASIS = new Set(['hourly', 'per_visit', 'starting_at', 'estimate_range', 'quote_required']);

/** Pure approval policy (spec §5). Returns every unmet requirement, in rule order. */
export function evaluateApproval(v: VendorAggregate, policy: Policy): { ok: boolean; unmet: Unmet[] } {
  const unmet: Unmet[] = [];
  const asOf = policy.as_of_date;

  if (!has(v.company_name) || !has(v.contact_name) || !(has(v.contact_email) || has(v.contact_phone)))
    unmet.push({ code: 'COMPANY_CONTACT', message: 'Company name, contact name and an email or phone are required.' });

  const badCats = v.services.filter((s) => !policy.service_categories.some((c) => eqi(c, s.category)));
  if (v.services.length === 0 || badCats.length > 0)
    unmet.push({ code: 'CATEGORY', message: v.services.length === 0 ? 'At least one service is required.'
      : `Category not in policy: ${badCats.map((s) => s.category).join(', ')}.` });

  if (!v.service_areas.some((a) => eqi(a.area, policy.target_service_area)))
    unmet.push({ code: 'SERVICE_AREA', message: `Explicit ${policy.target_service_area} coverage is required.` });

  const pricingOk = v.services.length > 0 && v.services.every((s) => s.pricing_items.length > 0 && s.pricing_items.every((p) =>
    VALID_BASIS.has(p.basis) && (p.basis === 'quote_required' || p.kind === 'quote_required' || p.amount_low !== null)));
  if (!pricingOk)
    unmet.push({ code: 'PRICING', message: 'Every service needs a pricing basis; non-quote items need a stated amount.' });

  const credStatus = (type: string) => deriveCredentialStatus(v.credentials.find((c) => c.type === type), asOf);
  const ins = credStatus('insurance');
  if (ins !== 'valid') unmet.push({ code: 'INSURANCE', message: `Insurance must be valid (is ${ins}).`, status: ins });

  const needsLicense = v.services.some((s) => policy.license_required_categories.some((c) => eqi(c, s.category)));
  if (needsLicense) {
    const lic = credStatus('license');
    if (lic !== 'valid') unmet.push({ code: 'LICENSE', message: `License must be valid for this category (is ${lic}).`, status: lic });
  }

  if (!has(v.fields_accepted_by))
    unmet.push({ code: 'FIELDS_ACCEPTED', message: 'Staff must accept the canonical fields.' });

  return { ok: unmet.length === 0, unmet };
}
