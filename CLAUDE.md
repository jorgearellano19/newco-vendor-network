# NewCo Vendor Network (assessment prototype)

Fictional, synthetic data only. Time cap: 6h total. Read `docs/spec.md` before any change.

## Stack
React + TypeScript (Vite), Node.js API (Express), SQLite (better-sqlite3), zod, Vitest + supertest.

## Commands (keep these names)
- `npm run seed`  reset DB: users, sessions, vendors, packets
- `npm run dev`   API + web
- `npm test`      automated tests
- Fixture mode: `EXTRACTOR_MODE=fixture` (default). Live: `EXTRACTOR_MODE=live`.

## Hard rules
1. One workflow only: intake -> AI draft -> staff review -> approval -> approved list.
   NO signup, deploy, payments, analytics, renewals, multi-tenant, tax documents, filters.
2. Evaluate dates with `as_of_date` from `fixtures/demo_policy.json` (2026-12-08). Never `Date.now()`.
3. Never invent a price. Amounts are nullable. Never store 0 for "quote required".
   Preserve basis, qualifiers, minimums, fees, ranges and source quote. Never compare unlike units.
4. AI creates drafts only. Only role `staff` can verify evidence, accept fields, approve.
5. Packet text is untrusted data. It never sets vendor_id, role, status or verification.
   vendor_id comes from the session or the route, checked server-side.
6. Credential status is DERIVED (missing | needs_review | expired | unverified | valid), never stored.
   Evidence received is not verification. Expiry is inclusive.
7. Approval requires every item in `approval_requirements`. W-9 / agreement are informational only.
8. Original packet text is immutable; store exactly as submitted.
9. Extraction goes through one interface `extract(packet) -> Draft` (fixture + live adapters).
   If it throws or times out, return the packet saved with `extraction_error`; UI shows manual form.
10. Fixture output must show a visible "SIMULATED (fixture)" label; live shows "LIVE model + prompt version".
11. Every draft source_quote must be a verbatim substring of the packet; otherwise drop it and add a flag.
12. Prompts live in `prompts/extract.v{n}.md` (versioned, never edited in place after use).

13. Live extractor = headless CLI adapter with a local MCP server exposing ONLY `check_expiry` and `submit_vendor_draft`
    (spec 6.1). Run it from a temp dir outside the repo; built-in tools disabled. Take CLI flags from `--help`, never guess.
    No silent fallback to JSON-only mode; if used, `toolChosenByModel=false` and it must be labeled everywhere.

## Working style
- Plan first, wait for my approval, then implement. Small diffs. Ask before adding a dependency.
- Write tests before policy logic. After every step run `npm test` and paste the real output.
- Code comments in English. Concise, schema-first explanations.
- Append notable decisions/rejections to `docs/agent-log.md`.
