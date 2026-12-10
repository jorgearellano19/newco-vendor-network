import type { CredentialStatus } from '@newco/shared';

export interface CredentialFacts { expires_on: string | null; verified_at: string | null }

/**
 * Derived, never stored (spec §5). First match wins:
 * missing (no row) -> needs_review (no expiry) -> expired (expires_on < asOf; equal is valid) -> unverified -> valid.
 * Dates are YYYY-MM-DD, so string comparison is date comparison. asOf comes from policy, never the clock.
 */
export function deriveCredentialStatus(cred: CredentialFacts | undefined | null, asOf: string): CredentialStatus {
  if (!cred) return 'missing';
  if (!cred.expires_on) return 'needs_review';
  if (cred.expires_on < asOf) return 'expired';
  if (!cred.verified_at) return 'unverified';
  return 'valid';
}
