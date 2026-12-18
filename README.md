# NewCo Vendor Network: assessment prototype
Synthetic data only. One workflow: **intake -> AI draft -> staff review -> approval -> approved list.**

## Run it
Node 22, npm 10. Fixture mode needs no keys.
```bash
cp .env.example .env
npm install
npm run seed             # reset DB: users, sessions, vendors (packets come in through the app)
npm test                 # 94 tests, in-memory DB, fixture mode
npm run dev              # web http://localhost:5173   api http://localhost:3001
```
```bash
npm run demo:prep                  # optional: reset DB + VN-003 learning data + injection packet (stop dev first)
npm run learn                      # VN-003: v1 draft -> staff correction via API -> v2 draft; writes docs/learning.txt
npm run trace:live -- VN-003       # live model run through the Claude CLI; writes docs/trace.json
EXTRACTOR_MODE=live npm run learn  # learning flow with real model runs; writes docs/learning.live.txt
```
**Demo logins:** `u-vendor-a` (Tide HVAC), `u-vendor-b` (Marsh Garden), `u-vendor-d` (Harbor Pipe, plumbing), `u-staff` (reviewer); `u-vendor-c` is test-only.

**Model config** (`.env.example`): `EXTRACTOR_MODE=fixture|live`, `PROMPT_VERSION=v1|v2`, `LIVE_MODEL` (empty = CLI default),
`CLI_MAX_TURNS=4`, `LIVE_TIMEOUT_MS=90000`, `FORCE_EXTRACTOR_FAILURE=true` (demo of the manual form).
The UI labels fixture drafts **SIMULATED (fixture)** and live drafts **LIVE model + prompt version**, with the tools the model called.

**Product agent (live).** A separate headless Claude CLI run, using an existing subscription (no API key). It starts in an
empty temp folder outside the repo, gets no secrets, and sees only two tools from a local MCP server:
`check_expiry` and `submit_vendor_draft`. Flags are taken from `claude --help` (2.1.341); the prompt and `<packet>` go on stdin:
```
claude -p --output-format stream-json --verbose --tools "" \
  --allowedTools mcp__vendor_tools__check_expiry,mcp__vendor_tools__submit_vendor_draft \
  --mcp-config '<vendor_tools stdio server JSON>' --strict-mcp-config --restricted \
  --disable-slash-commands --no-session-persistence --permission-prompts none
```
The CLI has no max-turns flag, so the adapter counts turns and stops the run above the cap, or right after an accepted submit.
There is no JSON-only fallback. Trace: `docs/trace.json` (the model called `check_expiry`, then `submit_vendor_draft`).

## What it does
A vendor pastes an intake packet. The AI drafts structured fields, each with a verbatim quote from the packet, and flags missing
or conflicting information. Staff correct values (each change needs a reason and is logged), verify evidence and approve.
Approval stays blocked until the policy is met. The approved list shows each price line exactly as stated.

## Actual time
**6 h (360 min), the cap.** 5 h 27 min in the coding session (11:18-16:45, from the session log; time between prompts spent
reading and checking output counted in full), plus 33 min for reading the brief, the kickoff email, the Loom and submission.
Breakdown in `docs/time-log.md`.

## Key decisions
- **The server enforces the rules, not the UI.** Only staff edit, verify and approve. Vendors see their own packets and status;
  the vendor id comes from the URL and session, never from the packet. Packets are stored as submitted and can't be changed.
- **Credential status is computed, never stored**, from the expiry date, staff verification and the policy date (2026-12-08).
  Expiry is inclusive. Changing the evidence or the expiry clears the verification.
- **Pricing is a list of lines** (rate, fee, minimum, estimate, quote required). Amounts are empty when not stated, never 0;
  basis, qualifiers, ranges and the source quote are kept.
- **Every AI output is checked**, live or fixture: schema, quotes verbatim in the packet, and amounts and dates stated in their own
  quote (an unstated value is kept but flagged, which catches a midpoint like 355 from "$290-$420"). Any failure saves the
  packet and opens the manual form.
- **The server decides what changed**, by comparing the save with its own copy of the draft. Each change needs a reason and
  writes one log row. A save that skips the draft is refused once a draft exists; re-saving a logged change adds nothing.
- **One shared definition** of the draft, the saved record and the diff (`shared/`), used by server, UI and tests.

## Assumptions
Fixed policy date (2026-12-08). One service per vendor, from a policy category. Packets enter through the app; the seed has none.
Demo login is a session picker, not authentication.

## Assumption to validate with the client
Vendors paste their own packets and staff review them, rather than staff entering packets for vendors.
The access rules and the vendor intake screen depend on it.

## Left out on purpose
Renewal reminders for expiring credentials: outside the single workflow, and it needs scheduling and notification decisions.

## Change after submission: Plumbing (license required)
`fixtures/demo_policy.json` adds `Plumbing` to `service_categories` and `license_required_categories` (and to the license
requirement line). No policy code changed: approval, the save check and the review dropdown already read the policy.
New synthetic packet VN-004 (Harbor Pipe, no license stated) with its v2 fixture draft, seeded `vendor-004` / `u-vendor-d`.
`server/test/plumbing.test.ts` proves an unlicensed plumbing vendor cannot be approved (missing, needs_review, expired,
unverified), with a valid-license control. The old "unknown category" test example is now `Roofing`. 94 tests pass.
The results below are from before this change.

## Verified results (clean clone of 108496c, Node 22.22.0, npm 10.9.4)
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
The three required outcomes are covered by `access.test.ts` (a vendor can't read another vendor or approve; packet text changes
nothing), `pricing.test.ts` (basis and qualifiers survive extraction and saving; "quote required" is stored empty, not 0) and
`credentials.test.ts` (missing, unverified or expired credentials block approval). Also tested: model failure, quote checks,
the CLI command, the learning flow. In the browser: happy path, blocked approvals, manual form, LIVE banner, saved values.

**Known gaps.** Price flags that name no specific line show on every line. Not checked: screen reader, contrast, narrow screens,
the injection packet in live mode. Live flags vary between runs (5-7); facts and the price range were stable.

## Learning: one correction, prompt v1 -> v2 (VN-003)
- **Before (v1, labeled CONTROLLED MISTAKE):** a flat 355 per visit, a midpoint the packet never states, without the
  walkthrough qualifier; the "fully insured" claim accepted. The new checks now flag the 355 automatically.
- **Correction** (saved via the review API): 290-420 per visit with the qualifier; quote "Typical clean estimated $290-$420 per
  visit, final price only after walkthrough"; reason "355 is an invented midpoint…"; `u-staff`, time; original from the server's draft.
- **After (v2):** the range and qualifier are kept, and the claim is flagged as a conflict with the expired record.
- **Why it helped:** v2 states the rules v1 left implicit: copy ranges as ranges, never pick a midpoint, treat a claim as a claim
  and check expiry dates.
- **Unproven:** one packet, no evaluation set. The real model with v1 didn't make the mistake (`docs/learning.live.txt`),
  so the before/after gain rests on the planted fixture.

## Unfinished + next three priorities
Unfinished: the AI call runs inside the submit request (up to 90 s); price flags without a line show on every line.
1. A 10-20 packet evaluation set, run on every prompt change, to measure v1 vs v2 for real.
2. Background extraction (job + status), with the timeout shown in the UI.
3. Real authentication and a hosted database before any real vendor data.

## How coding agents helped (Claude Code; separate from the product agent above)
- **Planning/design:** spec critique before coding -> 9 gaps raised (e.g. server-side correction diff, re-verify on evidence
  change, CLI settings isolation) -> I approved the plan before any code.
- **Implementation:** one step per prompt, each committed green (5 -> 34 -> 44 -> 60 -> 66 -> 74 -> 80 tests). The live adapter
  began with a `claude --help` spike -> flags taken from the help; the missing max-turns flag handled in code.
- **Testing:** tests before policy logic (step 3 committed red). Live runs found two bugs fixtures couldn't: a "midpoint"
  correction saved when v1 was right, and a free-text category the API rejects -> both fixed with tests.
- **Review:** browser walk-through with DB rows checked -> port clash and layout overflow fixed. Code review -> a save without the
  draft skipped the correction log, and invented amounts passed the quote check -> both fixed test-first.
- **Handoff:** README from `docs/agent-log.md` and real output from a clean clone -> I verified the commands; I filled in the time log from the session log.

**Edit-and-check trace.** Task: the learning script must not store a false correction reason. Diff: `server/src/learning.ts:70-79`
(correct only if v1's kind/basis/amounts differ), `server/test/learning.test.ts:40` (regression test). Check: `npm test` first
failed with `AssertionError: expected { field: 'pricing_items[0]', …(3) } to be null` (my test setup requested v1, so the planted
mistake came back); with a stub returning a correct v1 draft: `Tests 66 passed (66)`.

**Suggestion I changed:** the agent suggested stopping after four small fixes and checking my time budget before fixing the
review form's reload behaviour (it showed the AI draft, not the saved record). I decided to do it, because it was the gap a
reviewer would hit first. It paid off: building it exposed a re-save bug (reason asked again, duplicate correction row),
caught by a failing test and fixed.
