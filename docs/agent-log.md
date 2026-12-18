# Coding-agent log (Claude Code). Keep SEPARATE from the product agent (extractor)
Fill during the work. Each bullet: task -> result -> my verification/decision.

- Planning/design: prompt #1 critique -> 9 spec gaps raised (seeded vs submitted packets, fixture lookup by text,
  no injection fixture draft, draft->service mapping, server-side correction diff, re-verify on evidence change,
  draft ids for staff, per-run prompt version route, CLI user-settings isolation) -> plan approved by me.
- Implementation: prompt #2 scaffold -> npm workspaces (shared/server/web), spec §3 schema verbatim, seed, auth -> smoke test 5/5.
  Decisions: seed = users/sessions/vendors only (packets via API); packet immutability enforced by DB triggers
  (so seed resets by deleting the DB file); demo-login accepts any seeded user, UI will list only a/b/staff;
  vendor routes check ownership (403) before existence (404); .env loaded with Node's process.loadEnvFile (no dotenv).
  Installed: TypeScript 7, Vitest 5, Express 5, Vite 8, zod 4 (latest at install time).
- Implementation: prompt #4 policy + routes (fixture extractor pulled forward from #5 so API tests could pass) -> 34/34 green.
  Decisions: zod VendorDraft + CanonicalBody + draftToCanonical live in shared/ (server diff, UI prefill and tests use one mapping);
  canonical validation errors -> 422; amounts must be > 0 when present (0 never a placeholder); categories must match policy on save;
  server diffs submission vs stored draft and requires a reason per changed path, original_value from the DB copy;
  correction source_quote must be verbatim in the packet; evidence_ref/expires_on change clears verification;
  any PUT canonical after approval resets to in_review; fixture adapter finds drafts by exact packet text;
  packet id = fixture id when text matches a fixture of the same vendor (-r2 on resubmit), else PKT-0001;
  vendors get `draft_created` but no draft_id; audit timestamps via clock.ts only (policy uses as_of_date).
  Added `VN-001-INJ` draft to fixtures/drafts.v2.json (VN-001 + suspicious_instruction flag).
  Check: throwaway probe test confirmed each 422 fails for the intended reason (zero amount, missing reason), then deleted.
- Implementation: prompt #5 extractor -> extractor.test.ts (10 tests) written first: 7 passed immediately (fallback +
  quote check already built in #4), 3 redraft tests red -> added staff-only `POST /api/packets/:id/drafts {prompt_version}` -> 44/44.
  Decisions: re-run failure -> 502 and the packet is untouched (extraction_error describes the original intake only);
  prompt_version must match /^v\d+$/ AND prompts/extract.<v>.md must exist (blocks path tricks); fixture v1 has only VN-003,
  other packets fall back to v2 and the draft is labeled v2 (honest label, not the requested version).
  Failure cases covered: adapter throws, schema-invalid output, timeout (LIVE_TIMEOUT_MS), FORCE_EXTRACTOR_FAILURE.
- Implementation: prompt #6 UI -> login, intake, review, approved screens (React, no router/UI lib). Draft diff moved to
  shared/ so the review screen shows "reason required" with the same paths the server enforces; pricing lines formatted
  by one shared formatPricing (one line per item, minimums shown as quantities, quote_required shows no amount).
  Intake has a "use sample packet" shortcut (fixture JSON imported by Vite) for the demo; text is still stored as submitted.
  Bug found while running it: the preview tool injects PORT=5173, so the API bound to the web port.
  Fix: API reads API_PORT (default 3001), .env.example renamed PORT -> API_PORT, Vite strictPort + proxy uses API_PORT.
- Review: browser walk-through (built-in browser, fixture mode, fresh seed) -> verified: vendor A intake VN-001; staff review
  shows SIMULATED banner, flags, quotes, focus highlights quote in packet; accept -> approve 422 INSURANCE+LICENSE unverified;
  verify both -> approve 200 -> approved list shows 4 pricing lines as stated; unknown text -> PKT-0001 extraction_error
  banner + empty manual form; VN-003 re-run v1 -> CONTROLLED MISTAKE banner + 355; correction without reason blocked,
  with reason saved (DB row checked: original from server draft, actor u-staff); VN-003 verify -> still blocked (expired).
  Every input/select has a label (checked via el.labels); Tab order follows layout with visible focus ring.
  Layout fix: review page overflowed at 1024px -> grid column min-width 0 + horizontal scroll inside the form column.
- Implementation: prompt #7 live CLI adapter -> spike first: `claude --help` (2.1.341) gives `-p`, `--output-format stream-json`
  (+ `--verbose`), `--tools ""` (no built-ins), `--allowedTools`, `--mcp-config` + `--strict-mcp-config`, `--restricted`
  (ignores user/project/local settings), `--disable-slash-commands`, `--no-session-persistence`, `--permission-prompts none`.
  Help lists NO max-turns flag -> turn cap enforced in the adapter (count assistant messages in the stream, kill on > CLI_MAX_TURNS).
  Rejected `--bare` (needs ANTHROPIC_API_KEY, no subscription login) and `--safe-mode` (would also drop our MCP server).
  Spike run in an empty temp dir showed tools=[], mcp_servers=[], skills=[], apiKeySource=none. Built-in plugins
  (cc-plugin-*) still load; they add no tools (tools list stays exactly our two).
  Added dependency @modelcontextprotocol/sdk (approved). check_expiry = pure policy function, tested first (inclusive, invalid dates).
  Adapter stops the CLI right after a successful submit_vendor_draft (saves a turn); CLI env = allowlist (no API keys, no app config);
  draft file lives in a separate temp dir; MCP config replaced by a label in the trace (no local paths). CLI_TOOL_MODE=json not built.
- Implementation: prompt #8 learning flow -> `npm run learn` (server/src/learning.ts): in-process app on the dev DB with
  PROMPT_VERSION=v1, everything over real HTTP with demo sessions: vendor C submits VN-003 -> staff PUT canonical with the
  correction from fixtures/correction_example.json -> staff re-runs v2 via POST /packets/:id/drafts. No SQL writes.
  Output: docs/learning.txt (fixture), docs/learning.live.txt (EXTRACTOR_MODE=live). Test learning.test.ts runs it over HTTP.
  Fixture result: v1 rate 355 (CONTROLLED MISTAKE) -> correction row (original from server draft, u-staff) -> v2 290-420 + conflict flag.
  LIVE finding: claude-opus-5-5 with prompt v1 did NOT make the midpoint mistake (kept 290-420 + walkthrough qualifier) and
  already flagged the insurance conflict (field name "insurance" vs v2 "credentials.insurance"). So on this packet the v1->v2
  improvement is shown only by the synthetic fixture; the live diff is mostly flag naming/coverage.
  Bug caught by the live run: my first script saved the "355 is an invented midpoint" correction even when v1 was right ->
  fixed: the correction is applied only if v1 kind/basis/amounts differ from it (regression test added).
  Live v1 category "House cleaning" is not a policy category -> PUT 422; script now maps it like the UI select would
  ("Cleaning") with its own reason, saved as a second correction row (live only).
- Handoff: prompt #9 README -> written from this log, commit history and real output only. Clean clone of b7522c9
  (Node v22.22.0, npm 10.9.4): cp .env.example .env, npm install, seed, test (66/66), typecheck (exit 0), dev (web 200,
  login through proxy ok, unauthenticated API 401), learn, trace:live (toolChosenByModel=true) all ran. Checked that the
  inline comments in .env.example parse to clean values with process.loadEnvFile. Clean install only added
  `hasInstallScript` metadata to package-lock.json (harmless; not committed). Time and the rejected suggestion left as TODO for me.
- Review: code re-read against spec §4/§5/§8 + checklist (after #9) -> 2 real gaps, fixed test-first (guards.test.ts,
  8 tests; 5 red before the fix, 3 green ones guard unchanged behaviour) -> 74/74:
  (1) PUT canonical with draft_id null skipped the diff, so a staff save could change values with no reason/correction row.
      Now 422 `draft_id_required` (+ the vendor's draft ids) when any draft exists; manual form still works with no drafts.
  (2) Post-validation checked only that a quote is in the packet, not that the amount is in the quote: 355 quoted from
      "$290-$420" passed. Now every amount must be a whole number stated in its own quote (numerals, "1,200", one..twelve)
      and every expires_on a date stated in its quote (ISO, "November 30, 2026", "Nov 30 2026", "30 November 2026", 11/30/2026);
      else an `ambiguous` flag. Decision: flag, not null: the value stays visible for staff (nulling would hide what the model claimed).
  Checked: fixture v1 VN-003 now gets both flags; all v2 fixtures and a fresh live VN-003 run get none (no false positives).
  Also checked the LIVE banner in the browser (EXTRACTOR_MODE=live, re-run VN-003 v2) -> "LIVE model claude-opus-5-5 + prompt v2".
  Browser check of the new flag found every pricing line used the key "pricing_items", so `pricing_items[0]` flags showed on
  no line (only in "All AI flags"). Fixed in Review.tsx: line i shows its own flags + flags naming no line. Checked in the
  browser: v1 line 1 -> "ambiguous: Amount 355 is not stated...", v2 line 1 -> the effective-date flag.
- Implementation: post-review items 1-5 -> 80/80.
  `npm run demo:prep` (reset + VN-003 learning data + injection packet, all via API; refuses if the API is running, since a
  running server keeps the deleted DB file open). seed.ts now shares resetDb() with it.
  LIVE banner lists the tools the model called (from the stored trace). "Mark verified" disabled while ref/expiry edits are unsaved.
  Review form shows the saved record: shared vendorToCanonical() (round-trip test: PUT body == vendorToCanonical(GET vendor)).
  Bug found while designing it: every save re-diffs against the draft, so re-saving a logged correction asked for the reason again
  and would have written a duplicate row (test was red with 422). Fix: skip a change whose last logged corrected_value for that
  draft+field is identical. New staff-only GET /vendors/:id/corrections + "Correction log" table (recording no longer needs sqlite3).
  Browser check (demo:prep, live mode): v1 draft shows saved 290-420 as "Changed, already logged"; re-save -> 0 corrections, log
  stays 1; editing insurance expiry disables verify with "Evidence edited: Accept fields first."; live re-run banner lists
  check_expiry -> submit_vendor_draft. Against v2 the insurance row shows as changed (saved record came from v1's shorter quote): correct.
- Testing: prompt #3 tests-first -> access/pricing/credentials test files (29 new tests) written before any route/policy code;
  run shows 15 failed + 14 skipped (beforeAll failed), all from 404 routes or missing policy modules.
  One failure was a bug in my own test helper (`accept()` returned a Promise without `.expect`); fixed before committing.
  API contracts fixed by the tests: submit -> 201 `{packet, ...}`; staff finds drafts via `GET /vendors/:id/packets` (`packets[].drafts[]`),
  vendors get no `drafts` key; 422 `unmet[]` entries carry `status` for credentials; correction paths `fields.<name>`,
  `pricing_items[i]`, `credentials.<type>`; server takes `original_value` from the stored draft, never the client.
  Beyond spec §8 (small): quote_required with 0 -> 422, change w/o reason -> 422, evidence change clears verification,
  post-approval edit resets to in_review, pure evaluateApproval cases (Mainland-only area fails, W-9 never blocks).
- Review:
- Handoff:

- Change after submission: Plumbing as a license-required category, end to end (2026-12-18). Plan + 6 questions first;
  answers: edit the policy file in place, UI demo too, cover missing/needs_review/expired/unverified, unknown-category
  example -> Roofing, keep US "license", update spec/README. Tests first: plumbing.test.ts red (15 failing incl. vendor count)
  -> policy entries -> pure tests green -> VN-004 packet + v2 fixture draft + vendor-004/u-vendor-d -> 94/94.
  Decisions: no code change in evaluateApproval (already policy-driven, case-insensitive); VN-004 text is synthetic and
  states no license, so the AI draft carries a `missing` flag for credentials.license; no v1 fixture draft (v1 falls back
  to v2, labeled v2); seed count tests updated (5 users, 4 vendors). Browser check on a throwaway instance (scratch DB,
  ports 3011/5183) so the running dev server and data/app.db were untouched: approve -> "LICENSE ... (is missing)", approved list empty.

## Suggestion I changed or rejected
- Agent suggested: do post-review items 1-4 (clean-clone rerun, demo:prep, tool calls in the LIVE banner, block verify on
  unsaved edits), then check the time log before item 5 (review form shows the saved record after a reload).
- I decided: do items 1-5 together.
- Why: the reload gap was the one a reviewer would hit first. Result: building it exposed a re-save bug (reason asked again,
  duplicate correction row); saved.test.ts went red (422), fixed, then checked in the browser.

## One edit-and-check trace
- Prompt/task: prompt #8 learning script; the live run showed it saved "355 is an invented midpoint" when v1 was right.
- Diff (file/lines): server/src/learning.ts:70-79 (apply the correction only if v1 kind/basis/amounts differ);
  server/test/learning.test.ts:40 (regression test).
- Check run (command + real output): `npm test` -> `AssertionError: expected { field: 'pricing_items[0]', …(3) } to be null`
  (my test setup was wrong: the script requests v1 explicitly and got the fixture mistake) -> stub returning a correct
  draft labeled v1 -> `Test Files 7 passed (7)  Tests 66 passed (66)`.

## Product agent notes (extractor, not coding agent)
- Provider/model (CLI adapter, subscription, no API key): Claude Code CLI 2.1.341, model claude-opus-5-5 (CLI default),
  apiKeySource=none, prompt v2. `npm run trace:live -- VN-003` -> docs/trace.json, ~15 s, 2 turns (cap 4).
- Live run result vs fixture: same insurance facts (DEMO-COI-003, 2026-11-30, claim "fully insured" kept separate),
  pricing kept as estimate_range 290-420 per visit with the walkthrough qualifier (no 355 midpoint), license missing flag,
  conflict + needs_verification flags. Flag count varies by run (5-7): wording/extra ambiguity flags are not deterministic.
- Tool chosen by model (check_expiry called? when?): yes. Trace shows the model's own tool_use blocks:
  turn 1 check_expiry({expires_on:"2026-11-30"}) -> {"status":"expired","days_from_as_of":-8};
  turn 2 submit_vendor_draft(full draft) -> accepted. toolChosenByModel=true. Usage meter after runs: 5h window 1%, 7d 2%.
  Trace usage is partial (stream events report output tokens before a message ends; result event skipped by early stop).
