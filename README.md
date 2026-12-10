# NewCo Vendor Network: assessment prototype
Fictional, synthetic data only. One workflow: **intake -> AI draft -> staff review -> approval -> approved list.**

## Run it
Node 22, npm 10. Fixture mode needs no keys.
```bash
cp .env.example .env
npm install
npm run seed             # reset DB: users, sessions, vendors (packets come in through the app)
npm test                 # 80 tests, in-memory DB, fixture mode
npm run dev              # web http://localhost:5173   api http://localhost:3001
```
Optional:
```bash
npm run demo:prep                  # recording setup: reset DB + VN-003 learning data + injection packet (stop dev first)
npm run learn                      # VN-003: v1 draft -> staff correction via API -> v2 draft; writes docs/learning.txt
npm run trace:live -- VN-003       # live model run (Claude subscription via the CLI); writes docs/trace.json
EXTRACTOR_MODE=live npm run learn  # same learning flow with real model runs; writes docs/learning.live.txt
```
Demo sessions (login screen): `u-vendor-a` (Tide HVAC), `u-vendor-b` (Marsh Garden), `u-staff` (reviewer).
`u-vendor-c` (Island Clean) exists for the VN-003 demo only. Intake has "use sample packet" buttons.

**Model config** (`.env.example`): `EXTRACTOR_MODE=fixture|live`, `PROMPT_VERSION=v1|v2`, `LIVE_PROVIDER=cli`, `CLI_BIN`,
`LIVE_MODEL` (empty = CLI default), `CLI_MAX_TURNS=4`, `LIVE_TIMEOUT_MS=90000`, `FORCE_EXTRACTOR_FAILURE=true` to demo the manual form.
Fixture drafts are labeled **SIMULATED (fixture)** in the UI; live drafts show **LIVE model + prompt version**.

**Live adapter.** The product agent is a separate headless CLI run with a local stdio MCP server exposing only
`check_expiry` and `submit_vendor_draft`. It runs in a fresh empty temp dir outside the repo, with an env allowlist (no API keys).
Exact command (flags taken from `claude --help`, CLI 2.1.341; prompt + `<packet>` on stdin):
```
claude -p --output-format stream-json --verbose --tools "" \
  --allowedTools mcp__vendor_tools__check_expiry,mcp__vendor_tools__submit_vendor_draft \
  --mcp-config '<vendor_tools stdio server JSON>' --strict-mcp-config --restricted \
  --disable-slash-commands --no-session-persistence --permission-prompts none
```
The help lists no max-turns flag, so the adapter counts assistant turns in the stream and stops the CLI above `CLI_MAX_TURNS`.
It also stops it right after an accepted `submit_vendor_draft`. No JSON-only fallback was needed or built.

## What it does
Vendors paste an intake packet. An extractor (fixture or live model) turns it into a draft with a verbatim source quote per value.
Staff review the draft next to the packet: they correct values (each change needs a reason and is logged), verify evidence and approve.
Approval is blocked until every policy requirement is met. The approved list shows pricing exactly as stated.

## Actual time
**TODO (Jorge):** total and breakdown from `docs/time-log.md` (not filled yet; not estimated here).

## Key decisions
- Staff-only canonical edits; vendors submit packets and see status only. `vendor_id` comes from the route and session;
  ownership is checked (403) before existence (404). Packet text is untrusted and stored immutably (DB triggers block update/delete).
- Credential status is derived (missing, needs_review, expired, unverified, valid), never stored. It uses `as_of_date` 2026-12-08
  from the policy file, never the clock. Expiry is inclusive. Changing evidence or expiry clears verification.
- Pricing is a list of items (rate, fee, minimum, estimate, quote_required). Amounts are nullable and positive when present;
  0 is rejected. Basis, qualifier, range and source quote are kept. "Quote required" has no amount.
- One `extract()` interface (fixture + live CLI). Post-validation applies to all adapters: zod schema, and every quote must be a
  verbatim substring of the packet or the value is dropped and flagged. Failure, timeout or invalid output saves the packet with
  `extraction_error`, and the UI shows the manual form. Amounts and expiry dates must also be stated in their own quote;
  otherwise the value is kept for staff but flagged (this catches a midpoint like 355 quoted from "$290-$420").
- The server recomputes the correction diff against its own stored draft. The client's list is never trusted for what changed
  or for `original_value`. Every changed path needs a reason; correction quotes must appear in the packet.
  A save without `draft_id` (the manual form) is refused once the vendor has any draft, so edits can't skip the correction log.
  Re-saving a change already logged for that draft (same corrected value) needs no new reason and writes no duplicate row.
- The review form shows the saved record after staff accepted fields (the AI suggestion columns still show the draft), plus the
  correction log (staff-only `GET /api/vendors/:id/corrections`). "Mark verified" is disabled while evidence edits are unsaved.
- Shared zod schemas and the draft-to-canonical mapping live in `shared/`, so the server, UI and tests use one definition.

## Assumptions
- Evaluation date fixed to 2026-12-08 from the policy file.
- One draft maps to one service; the category must be one of the policy categories (staff pick it if the draft's is free text).
- Seed creates users, sessions and vendors only; packets enter through the app, as in real use.
- Demo login is a session picker, not authentication.

## Assumption to validate with the client
Vendors paste their own packets and staff review them (vs staff entering packets on their behalf).
The access rules and the vendor intake screen depend on it.

## Left out on purpose
Renewal reminders for expiring credentials: outside the single workflow; needs scheduling and notification decisions.

## Verified results (real output, clean clone of commit 108496c (tested as 89c550d; same code, renumbered when a local-only file was removed from history), Node v22.22.0, npm 10.9.4)
```
$ cp .env.example .env && npm install       -> found 0 vulnerabilities
$ npm run seed
Seeded .../clean-clone2/data/app.db: users=4 sessions=4 vendors=3 intake_packets=0
$ npm test
 Test Files  9 passed (9)
      Tests  80 passed (80)
$ npm run typecheck                         -> exit 0
$ npm run demo:prep
VN-003: draft #1 (v1, controlled mistake), 1 correction saved, draft #2 (v2)
VN-001-INJ: submitted by vendor A (VN-001-INJ)
Ready: users=4 sessions=4 vendors=3 intake_packets=2. Next: npm run dev
$ npm run dev                               -> [api] API on http://localhost:3001   [web] Local: http://localhost:5173/
  GET  http://localhost:5173/               -> 200
  GET  /api/vendors/vendor-003/corrections (staff, via web proxy)
       -> [{"field":"pricing_items[0]","before":355,"after":[290,420],"actor_id":"u-staff"}]
  GET  /api/vendors without session         -> 401
$ npm run learn
  v1 draft #4: SIMULATED (fixture), CONTROLLED MISTAKE
  v2 draft #5: SIMULATED (fixture)
* amount_low      355       290       290
Correction saved via PUT /api/vendors/vendor-003/canonical: 1 row(s) in field_corrections
$ npm run trace:live -- VN-003
ok: VN-003 model=claude-opus-5-5 prompt=v2 toolChosenByModel=true
tool calls: check_expiry -> submit_vendor_draft
flags after post-validation: 7; saved docs/trace.json
```
(`learn` ran after `demo:prep` without a reseed, hence drafts #4/#5. The only change `npm install` made in the clone was a
`hasInstallScript` line in package-lock.json.)
Tests cover access (vendor isolation, roles, injection packet and extra body keys cannot set vendor_id, role, status or verification), pricing (no invented or zero amounts, ranges,
quote_required), credentials (derived status, inclusive expiry, evidence received is not verified), approval requirements,
extractor failure/timeout and the manual fallback, quote verification, the CLI command/env/trace parser, and the learning flow over HTTP.

Browser walk-through (fixture mode): intake -> review -> approve blocked (insurance + license unverified) -> verify -> approved;
unknown packet -> manual form; correction without a reason blocked; VN-003 stays blocked on expired insurance.

**Known gaps.** Pricing flags that name a line (`pricing_items[0]`) show on that line; flags that name no line
(`pricing_items.effective_date`, as the fixtures write it) still show on every line. Not verified: a screen reader, colour contrast, narrow screens, the injection packet in the UI and in live mode.
Live flag wording varies between runs (5-7 flags); facts and the price range were stable across the runs made.

## Learning: correction + prompt v1 -> v2 (VN-003)
- **Before (v1, fixture, labeled CONTROLLED MISTAKE):** one `rate` of 355 per visit, a midpoint the packet never states,
  with no walkthrough qualifier, and the "fully insured" claim accepted with no conflict flag. Post-validation now flags
  both automatically (amount 355 and expiry 2026-11-30 are not stated in their own quotes); staff still make the correction.
- **Correction saved** through `PUT /api/vendors/vendor-003/canonical`: `pricing_items[0]` -> estimate_range 290-420 with
  the qualifier; quote "Typical clean estimated $290-$420 per visit, final price only after walkthrough"; reason "355 is an invented
  midpoint and drops the walkthrough qualifier"; actor `u-staff`; `original_value` taken from the server's stored draft.
- **After (v2):** estimate_range 290-420 with the qualifier, plus `conflict` (claim vs expired 2026-11-30 record) and
  `missing` effective-date flags. v2 adds explicit rules for ranges, claims vs evidence, and `check_expiry`.
- **Live check:** the real model (claude-opus-5-5) with prompt v1 did **not** make the midpoint mistake and already flagged the
  insurance conflict (`docs/learning.live.txt`). On this packet the v1 -> v2 gain is shown only by the synthetic fixture.
- **Unproven:** one packet, no eval set, the v1 mistake is synthetic, live variance not measured.

## Unfinished + next three priorities
Unfinished: pricing flags that name no line show on every line; live extraction runs inside the submit request (up to 90 s).
Checked in the browser later: the LIVE banner ("LIVE model claude-opus-5-5 + prompt v2. Tools the model chose to call:
check_expiry → submit_vendor_draft."), saved values after reload, "already logged" corrections, and verify blocked on unsaved edits.
1. A small eval set (10-20 synthetic packets with expected drafts) run against fixture and live, to measure v1 vs v2 for real.
2. Run live extraction in the background (job + status) instead of inside the submit request, with the timeout surfaced in the UI.
3. Real authentication and a hosted database before any real vendor data (demo login is a session picker).

## How coding agents helped (Claude Code; separate from the product agent)
- **Planning/design:** critiqued the spec before coding -> raised 9 gaps (e.g. fixture lookup by text, server-side correction diff,
  re-verify on evidence change, CLI user-settings isolation) -> I approved the plan before any code.
- **Implementation:** one step per prompt, each committed with green tests (5 -> 34 -> 44 -> 60 -> 66 -> 74 -> 80). The live adapter
  started with a `claude --help` spike; flags were taken from the help, and the missing max-turns flag is handled in code.
- **Testing:** tests were written before policy logic (step 3 was committed red). Live runs found two bugs the fixtures could not:
  a "midpoint" correction saved when v1 was already right, and a free-text category the API rejects.
- **Review:** a browser walk-through of the happy path and blocked paths, with DB rows checked. It found a port clash
  (the preview tool set PORT for the API) and a 1024px layout overflow, both fixed. A later code review found that a save
  without `draft_id` skipped the correction log, and that invented amounts passed the quote check; both fixed test-first.
- **Handoff:** this README was written from `docs/agent-log.md` and real command output from a clean clone; times are left for me.

**Edit-and-check trace.** Task: the learning script must not store a false correction reason.
Diff: `server/src/learning.ts:70-79` (apply the correction only if v1 kind/basis/amounts differ),
`server/test/learning.test.ts:40` (regression test with a v1 draft that keeps the range).
Check: `npm test` first failed with `AssertionError: expected { field: 'pricing_items[0]', …(3) } to be null`; that failure was
in the test setup (the script requests v1 explicitly, so the fixture mistake came back). With a correct-v1 stub, the result was `Tests 66 passed (66)`.

**Suggestion I changed or rejected:** **TODO (Jorge)**. See `docs/agent-log.md`, section "Suggestion I changed or rejected".
