import { VendorDraft } from '@newco/shared';

type Flag = VendorDraft['flags'][number];

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** Every number a quote states: whole numerals ("$1,200", "290"; never a prefix of a longer one) and small number words. */
function numbersIn(quote: string): Set<number> {
  const out = new Set<number>();
  for (const m of quote.matchAll(/(?<![A-Za-z\d.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![A-Za-z\d.,])\d+(?:\.\d+)?/g)) out.add(Number(m[0].replace(/,/g, '')));
  for (const w of quote.toLowerCase().match(/[a-z]+/g) ?? []) if (w in WORDS) out.add(WORDS[w]);
  return out;
}

/** True if the quote states this YYYY-MM-DD date as ISO, "November 30, 2026", "Nov 30 2026", "30 November 2026" or "11/30/2026". */
function dateStatedIn(iso: string, quote: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  const month = MONTHS[m - 1];
  if (!month) return false;
  const q = quote.toLowerCase().replace(/\s+/g, ' ');
  const names = [month, month.slice(0, 3), ...(month === 'september' ? ['sept'] : [])];
  const forms = [iso, `${m}/${d}/${y}`, `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`,
    ...names.flatMap((n) => [`${n} ${d}, ${y}`, `${n} ${d} ${y}`, `${n}. ${d}, ${y}`, `${d} ${n} ${y}`])];
  return forms.some((f) => q.includes(f));
}

/**
 * Runs on EVERY adapter's output (spec §6). zod-validate (throws on invalid), then enforce rule 11:
 * every source_quote must be a verbatim substring of the packet; otherwise drop the value and add a flag.
 * Then amounts and expiry dates must be stated in their own quote; otherwise keep the value and flag it.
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

  // Rule 3 "never invent a price": a kept item's amounts and expiry must be stated in its OWN quote.
  // The value stays (staff decide) but gets a flag, e.g. a midpoint 355 quoted from "$290-$420".
  const unstated = (field: string, what: string, quote: string) => added.push({ type: 'ambiguous', field,
    message: `${what} is not stated in its source quote; check it against the packet before accepting.`, source_quote: quote });
  pricing_items.forEach((p, i) => {
    const nums = numbersIn(p.source_quote);
    for (const a of [p.amount_low, p.amount_high]) if (a !== null && !nums.has(a)) unstated(`pricing_items[${i}]`, `Amount ${a}`, p.source_quote);
  });
  for (const c of credentials) {
    if (c.expires_on && !dateStatedIn(c.expires_on, c.source_quote)) unstated(`credentials.${c.type}`, `Expiry ${c.expires_on}`, c.source_quote);
  }

  return { ...d, fields, service_areas, pricing_items, credentials, flags: [...flags, ...added] };
}
