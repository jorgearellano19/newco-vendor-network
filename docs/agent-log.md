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
- Testing:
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
