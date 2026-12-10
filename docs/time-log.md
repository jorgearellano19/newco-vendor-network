# Time log (cap: 6h total, including setup, tests, README, Loom, and any planning/reading)
Session rows come from the Claude Code session log and commit times, 2026-12-10, local time (MST, UTC-7).
Each row runs from one of my prompts to the next, so it includes my reading and review between prompts.
Gaps between prompts are counted in full (reading output, reviewing the app, checking results).

| Start | End | Minutes | Activity |
|---|---|---|---|
| 11:18 | 11:20 | 2 | Agent inspects scaffold and docs, critiques spec (9 gaps), plan; I approve |
| 11:20 | 11:24 | 4 | Workspaces, SQLite schema, seed, demo auth, smoke test |
| 11:24 | 11:27 | 3 | Three required test files written first (red) |
| 11:27 | 11:33 | 6 | Approval policy, derived credential status, fixture extractor, routes (34/34) |
| 11:33 | 11:34 | 1 | Extractor failure fallback + quote verification tests, staff re-run route (44/44) |
| 11:34 | 11:42 | 8 | UI (4 screens) + browser walk-through, port and layout fixes |
| 11:42 | 12:57 | 75 | Between prompts: reviewing step 6 (app, code, output) before the live-adapter step |
| 12:57 | 13:03 | 6 | `claude --help` spike, MCP tools, CLI adapter, live trace of VN-003 (60/60) |
| 13:03 | 13:14 | 11 | Learning demo v1 -> correction -> v2, live v1 check (66/66) |
| 13:14 | 13:16 | 2 | README handoff + clean-clone run |
| 13:16 | 14:29 | 73 | Between prompts: reviewing README, trace and learning output against the brief |
| 14:29 | 14:39 | 10 | Code review vs spec; fixes: draft_id required, unstated amounts flagged, per-line flags (74/74) |
| 14:39 | 14:49 | 10 | demo:prep, saved values in review form, correction log, re-save bug, clean clone (80/80) |
| 14:49 | 14:59 | 10 | Follow-up prep notes, repo walkthrough (personal prep) |
| 14:59 | 15:12 | 13 | Requirements check against the brief, README trimmed, rejected-suggestion section |
| 15:12 | 16:04 | 52 | Time log draft, product notes, then reading the prep notes |
| 16:04 | 16:10 | 6 | Recording script |
| 16:10 | 16:22 | 12 | Bug fix: packet panel overlapping AI flags on scroll |
| 16:22 | 16:32 | 10 | Loading state for the AI extraction call |
| 16:32 | 16:37 | 5 | Private GitHub repo created, pushed |
| 16:37 | 16:45 | 8 | Time log + README actual time |
| — | — | 33 | Remaining under the cap: reading the brief before the session, kickoff email, Loom recording, submission |

Total: 327 min in the session (11:18-16:45) + 33 min = **360 min (6 h)**.
Hard stop at 360. Cut order: UI polish -> optional tests -> never the 3 required tests, trace, README, Loom.
