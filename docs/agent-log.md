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

## Suggestion I changed or rejected
- Agent suggested:
- I decided:
- Why:

## One edit-and-check trace
- Prompt/task:
- Diff (file/lines):
- Check run (command + real output):

## Product agent notes (extractor, not coding agent)
- Provider/model (CLI adapter, subscription, no API key):
- Live run result vs fixture:
- Tool chosen by model (check_expiry called? when?):
