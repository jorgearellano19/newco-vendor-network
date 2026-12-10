import type { PricingItem } from './canonical.js';

// One line per pricing item, exactly as stated. Never merges items into a single price.
const money = (n: number) => `$${n.toLocaleString('en-US')}`;
export function formatPricing(p: Pick<PricingItem, 'kind' | 'basis' | 'amount_low' | 'amount_high' | 'unit' | 'applies_to' | 'qualifier_text'>): string {
  let amount: string;
  if (p.basis === 'quote_required' || p.kind === 'quote_required') amount = 'quote required (no amount)';
  else if (p.amount_low === null) amount = 'amount not stated';
  else if (p.kind === 'minimum') amount = `minimum ${p.amount_low}${p.amount_high !== null ? `-${p.amount_high}` : ''}`; // quantity, not money
  else if (p.amount_high !== null) amount = `${money(p.amount_low)}-${money(p.amount_high)}`;
  else amount = money(p.amount_low);
  const basis = p.basis.replace('_', ' ');
  return [`${p.applies_to}: ${amount}`, p.unit, `(${p.kind}, ${basis})`, p.qualifier_text ? `- ${p.qualifier_text}` : null]
    .filter(Boolean).join(' ');
}
