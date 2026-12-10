# NewCo Vendor Network: assessment prototype
> DRAFT SKELETON. Replace every `TODO` with real results. Do not invent times or outputs.

## Run it
```bash
cp .env.example .env     # fixture mode works with no keys
npm install
npm run seed
npm test                 # TODO paste real output
npm run dev              # web http://localhost:5173  api http://localhost:3001
```
Demo sessions (login screen): `u-vendor-a` (Tide HVAC), `u-vendor-b` (Marsh Garden), `u-staff` (reviewer).
Model config: `EXTRACTOR_MODE=fixture|live`, `PROMPT_VERSION=v1|v2`, `LIVE_PROVIDER`, `LIVE_MODEL` (see `.env.example`).
Live model: headless CLI adapter using an existing Claude subscription (no API key); local MCP tools `check_expiry` + `submit_vendor_draft`.
Live trace: `npm run trace:live -- VN-003` -> `docs/trace.json` (TODO). Exact CLI command used: TODO.

## What it does (3 lines)
TODO

## Actual time
TODO total from `docs/time-log.md`, with breakdown.

## Key decisions
- Staff-only canonical edits; vendors submit packets and see status only.
- Credential status derived from dates + staff verification; never stored. Evidence received != verified.
- Pricing as multiple items (rate / fee / minimum / estimate / quote_required) with nullable amounts and source quotes.
- Extractor behind one interface (fixture + live); quotes verified as substrings; failure -> manual form.
- TODO

## Assumptions
- Evaluation date fixed to 2026-12-08 from the policy file.
- TODO

## Assumption to validate with the client
Vendors paste their own packets and staff review them (vs staff entering on their behalf). TODO

## Left out on purpose
Renewal reminders for expiring credentials: outside the single workflow, needs scheduling and notification decisions.

## Verified results (real output)
TODO commands + results. Known gaps: TODO

## Learning: correction + prompt v1 -> v2 (VN-003)
- Before (v1): TODO. Correction saved: TODO. After (v2): TODO.
- Why it helped: TODO. Remains unproven: one case, no eval set, TODO.

## Unfinished + next three priorities
1. TODO 2. TODO 3. TODO

## How coding agents helped (Claude Code; separate from the product agent)
- Planning/design: TODO task -> result -> my check/decision
- Implementation: TODO
- Testing: TODO
- Review: TODO
- Handoff: TODO
Edit-and-check trace: TODO. Suggestion I changed/rejected: TODO.
