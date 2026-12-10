export interface ExpiryCheck { status: 'expired' | 'valid' | 'invalid'; days_from_as_of: number | null }

const DAY_MS = 86_400_000;

/** Parses a strict YYYY-MM-DD calendar date as UTC midnight; null if malformed or not a real date. */
function parseIsoDate(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) return null;
  return t;
}

/**
 * Tool `check_expiry` (spec 6.1). Pure: compares against the policy as_of_date, never the clock.
 * Expiry is inclusive: expires_on === as_of is still valid. Never decides approval.
 */
export function checkExpiry(expiresOn: string, asOf: string): ExpiryCheck {
  const e = parseIsoDate(expiresOn);
  const a = parseIsoDate(asOf);
  if (e === null || a === null) return { status: 'invalid', days_from_as_of: null };
  const days = Math.round((e - a) / DAY_MS);
  return { status: days < 0 ? 'expired' : 'valid', days_from_as_of: days };
}
