# Claude Code prompts (run in order; plan mode first for #1)
Before starting: `git init`, commit this scaffold, open `docs/time-log.md` and start the clock.

## 1. Plan (no code)
Read CLAUDE.md, docs/spec.md, schemas/draft.schema.json and fixtures/*.json. Do NOT write code yet.
Critique the spec: list anything ambiguous, over-built for 6 hours, or inconsistent (schema vs routes vs tests).
Propose repo layout (server/, web/, shared types) and the minimal dependency list. Wait for my approval.
> You: change/reject at least one suggestion; log it in docs/agent-log.md ("suggestion changed or rejected").

## 2. Scaffold + schema + seed + auth
Set up the monorepo (npm workspaces), SQLite schema exactly as spec section 3, `npm run seed`
(users, sessions, vendors vendor-001/002/003 with empty canonical data, intake packets NOT yet extracted),
and auth middleware (401/403) plus `GET /api/me`. Show `npm test` output (smoke test only).

## 3. Tests first
Write the three test files from spec section 8 against the not-yet-implemented routes/policy.
Run them and show the failures. Do not implement logic yet.

## 4. Policy + routes
Implement `evaluateApproval`, derived credential status, canonical save, verify, approve, approved list,
until all three tests pass. No UI. Show test output. Use policy.as_of_date, never the system clock.

## 5. Extractor (fixture) + pricing persistence
Implement the Extractor interface, fixture adapter, quote verification, packet submission route,
and failure fallback (extraction_error). Re-run tests. Add the optional failure test.

## 6. UI
Build the 3 screens from spec section 7 with accessible labels, keyboard navigation, aria-live messages and the SIMULATED banner.
Keep styling minimal. Then run through the happy path in the browser and tell me what you could not verify.

## 7. Live adapter (CLI) + trace
First, a 10-minute spike BEFORE writing the adapter: run `claude --help` and report the exact flags for headless print mode,
strict MCP config, disabling built-in tools, allowing only specific MCP tools, max turns and JSON/stream output.
Then build, per docs/spec.md 6.1: the local stdio MCP server with `check_expiry` and `submit_vendor_draft`, `cli-adapter.ts`,
zod validation, quote verification, timeout and turn cap. Run the CLI from an empty temp dir outside the repo.
Add `npm run trace:live -- VN-003` that saves `docs/trace.json` (no secrets).
Constraints: no other tools for the model, no network, no DB access, no approval tool. If MCP tool calling cannot work in 30 minutes,
STOP and tell me; do not silently fall back to JSON mode.
> You: run it yourself, read `docs/trace.json`, confirm the model itself called `check_expiry` and then `submit_vendor_draft`.
> Check your usage meter after the run.

## 8. Learning
Add a script/flow to run VN-003 with PROMPT_VERSION=v1 then v2 and store both drafts; save the reviewer correction
through the normal API (not a manual SQL insert). Print a before/after diff.

## 9. Handoff
Fill the README from my notes in docs/agent-log.md and docs/time-log.md (do not invent times or results).
Run the full command list in the README from a clean clone and paste the real output.
