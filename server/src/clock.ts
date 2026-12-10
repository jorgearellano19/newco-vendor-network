// Audit timestamps ONLY (created_at, verified_at, approved_at, ...).
// Policy decisions never use the clock: they use policy.as_of_date (CLAUDE.md rule 2).
export const auditNow = () => new Date().toISOString();
