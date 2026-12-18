# Spec: NewCo Vendor Network prototype

## 1. Workflow
Vendor (or staff on their behalf) pastes packet -> extractor creates AI DRAFT -> staff review/correct/accept
-> staff verify credentials -> staff approve (policy gate) -> approved-vendor list (staff).

Vendor status: `in_review` -> `approved`. Any canonical edit after approval resets to `in_review`.
(Rejection, renewals, directory filters: out of scope.)

## 2. Roles and demo sessions
| user id | role | vendor_id | notes |
|---|---|---|---|
| u-vendor-a | vendor | vendor-001 | Tide HVAC (VN-001) |
| u-vendor-b | vendor | vendor-002 | Marsh Garden (VN-002) |
| u-staff | staff | null | office reviewer |
| u-vendor-c | vendor | vendor-003 | TEST ONLY (VN-003), not in demo login |
| u-vendor-d | vendor | vendor-004 | Harbor Pipe, plumbing (VN-004, added after submission) |

Auth: `POST /api/demo-login {user_id}` -> `{token}`; requests send `Authorization: Bearer <token>`.
Tokens are seeded rows in `sessions`. No signup or passwords. 401 if missing/invalid.

## 3. Schema (SQLite)
```sql
CREATE TABLE users (id TEXT PRIMARY KEY, role TEXT CHECK(role IN ('vendor','staff')) NOT NULL,
  name TEXT NOT NULL, vendor_id TEXT REFERENCES vendors(id));
CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id));

CREATE TABLE vendors (
  id TEXT PRIMARY KEY,
  status TEXT CHECK(status IN ('in_review','approved')) NOT NULL DEFAULT 'in_review',
  company_name TEXT, contact_name TEXT, contact_email TEXT, contact_phone TEXT,
  w9_received INTEGER, agreement_accepted INTEGER,          -- informational only
  fields_accepted_by TEXT REFERENCES users(id), fields_accepted_at TEXT,
  approved_by TEXT REFERENCES users(id), approved_at TEXT);

CREATE TABLE intake_packets (                                -- immutable
  id TEXT PRIMARY KEY,            -- e.g. VN-001
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  source_type TEXT NOT NULL, raw_text TEXT NOT NULL,
  submitted_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
  extraction_error TEXT);                                    -- set when the extractor failed

CREATE TABLE vendor_services (
  id INTEGER PRIMARY KEY, vendor_id TEXT NOT NULL REFERENCES vendors(id),
  category TEXT NOT NULL,                                    -- validated against policy categories
  availability_text TEXT, emergency TEXT CHECK(emergency IN ('yes','by_confirmation','no','unknown')) DEFAULT 'unknown');
CREATE TABLE service_areas (
  vendor_id TEXT NOT NULL REFERENCES vendors(id), area TEXT NOT NULL, source_quote TEXT,
  PRIMARY KEY (vendor_id, area));

CREATE TABLE pricing_items (                                 -- many per service
  id INTEGER PRIMARY KEY, service_id INTEGER NOT NULL REFERENCES vendor_services(id),
  kind TEXT CHECK(kind IN ('rate','fee','minimum','estimate','quote_required')) NOT NULL,
  basis TEXT CHECK(basis IN ('hourly','per_visit','starting_at','estimate_range','quote_required')) NOT NULL,
  amount_low REAL, amount_high REAL,                         -- NULL when not stated. never 0 as placeholder
  unit TEXT,                                                 -- USD/hour, USD/visit, hours, visits per month
  applies_to TEXT NOT NULL, qualifier_text TEXT, effective_date TEXT,
  source_quote TEXT NOT NULL,
  CHECK (basis <> 'quote_required' OR (amount_low IS NULL AND amount_high IS NULL)));

CREATE TABLE credentials (
  id INTEGER PRIMARY KEY, vendor_id TEXT NOT NULL REFERENCES vendors(id),
  type TEXT CHECK(type IN ('insurance','license')) NOT NULL,
  evidence_ref TEXT, expires_on TEXT, vendor_claim TEXT, source_quote TEXT,
  verified_by TEXT REFERENCES users(id), verified_at TEXT,   -- staff only
  UNIQUE (vendor_id, type));
-- credential status is DERIVED, never stored.

CREATE TABLE ai_drafts (
  id INTEGER PRIMARY KEY, packet_id TEXT NOT NULL REFERENCES intake_packets(id),
  mode TEXT CHECK(mode IN ('fixture','live')) NOT NULL, prompt_version TEXT NOT NULL,
  model TEXT, simulated INTEGER NOT NULL, controlled_mistake INTEGER NOT NULL DEFAULT 0,
  draft_json TEXT NOT NULL, trace_json TEXT, created_at TEXT NOT NULL);

CREATE TABLE field_corrections (
  id INTEGER PRIMARY KEY, draft_id INTEGER NOT NULL REFERENCES ai_drafts(id),
  field TEXT NOT NULL, original_value TEXT NOT NULL, corrected_value TEXT NOT NULL,
  source_quote TEXT, reason TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL);
```
Notes: for `kind='minimum'` the amount is a quantity (hours, visits), not money; `unit` says which.
Do not sort/compare pricing across different `basis`/`unit`.

## 4. API and role matrix
| Route | vendor (own) | vendor (other) | staff |
|---|---|---|---|
| POST /api/demo-login | yes | yes | yes |
| GET /api/me | yes | yes | yes |
| GET /api/vendors | own only | n/a | all |
| GET /api/vendors/:id | 200 | **403** | 200 |
| POST /api/vendors/:id/packets (runs extractor, creates draft) | 201 | **403** | 201 |
| GET /api/vendors/:id/packets | 200 (packets + status, no drafts) | **403** | 200 |
| GET /api/drafts/:id | 403 | 403 | 200 |
| PUT /api/vendors/:id/canonical (accept/correct fields) | **403** | **403** | 200 |
| POST /api/vendors/:id/credentials/:type/verify | **403** | **403** | 200 |
| POST /api/vendors/:id/approve | **403** | **403** | 200 or 422 `{unmet:[...]}` |
| GET /api/approved | **403** | **403** | 200 |
| GET /api/policy | 403 | 403 | 200 |

Rules: `vendor_id` always from route + session check, never from packet text. 401 unauthenticated, 403 forbidden,
404 only for unknown ids after the ownership check (do not leak existence across vendors).
`PUT canonical` body: `{draft_id, fields, service_areas, services[{category,availability_text,emergency,pricing_items[]}], credentials[], corrections:[{field, original_value, corrected_value, source_quote, reason}]}`.
A changed value vs the draft suggestion REQUIRES a `reason`; it writes a `field_corrections` row (actor + time server-side).
Success sets `fields_accepted_by/at`. Verify sets `verified_by/at` for that credential.

## 5. Approval policy (pure function `evaluateApproval(vendorAgg, policy) -> {ok, unmet[]}`)
`asOf = policy.as_of_date` (2026-12-08). Each unmet entry: `{code, message}`.
1. `COMPANY_CONTACT`: company_name, contact_name and (email or phone) present.
2. `CATEGORY`: at least one service; every category in policy `service_categories`.
3. `SERVICE_AREA`: an area equal (case-insensitive) to `target_service_area` exists. "Mainland District" alone fails.
4. `PRICING`: every service has >=1 pricing item with a valid basis; non-quote items have an amount; `quote_required` is acceptable.
5. `INSURANCE`: credential status must be `valid`.
6. `LICENSE`: if any service category is in `license_required_categories` (HVAC, Plumbing), license status must be `valid`.
7. `FIELDS_ACCEPTED`: `fields_accepted_by` set (staff accepted canonical fields).
W-9 and agreement never block.

Derived credential status (first match wins):
`missing` (no row) -> `needs_review` (no expires_on) -> `expired` (expires_on < asOf; equal is VALID, inclusive)
-> `unverified` (no verified_at) -> `valid`.

Expected on fixtures: VN-001 blocked until license+insurance verified, then approvable. VN-002 approvable after insurance verified
(license not required). VN-003 blocked: insurance `expired` even if staff verified, despite "fully insured".
VN-004 (Plumbing, packet states no license) blocked with `LICENSE` (`missing`) after insurance verified; also blocked when a
staff-added license is `needs_review`, `expired` or `unverified`; approvable only with a valid license.

## 6. Extractor
```ts
interface Extractor { extract(p: {packetId: string; text: string}): Promise<ExtractResult> }
type ExtractResult = { draft: VendorDraft; mode: 'fixture'|'live'; promptVersion: string; model?: string;
                       simulated: boolean; controlledMistake?: boolean; toolChosenByModel?: boolean; trace?: unknown };
```
- Fixture adapter: reads `fixtures/drafts.<PROMPT_VERSION>.json` (fallback to v2 if packet absent). `simulated=true`.
- Post-validation (all adapters): zod-validate against `schemas/draft.schema.json`; every `source_quote` must be a verbatim
  substring of the packet, otherwise null the value and add a flag.
- Failure (throw, timeout, invalid output, no `submit_vendor_draft` call, `FORCE_EXTRACTOR_FAILURE=true`): packet still saved,
  `extraction_error` set, no draft; UI shows manual form.

### 6.1 Live adapter: CLI (default, no API key, uses the existing Claude subscription)
Tools (exactly two, same for any provider):
- `check_expiry(expires_on) -> {status:'expired'|'valid'|'invalid', days_from_as_of}` (pure, uses policy `as_of_date`, never the clock).
- `submit_vendor_draft(VendorDraft)` (schema `schemas/draft.schema.json`). Must be the last call.

Design:
1. `server/src/extractor/mcp-tools.ts`: a tiny local stdio MCP server exposing ONLY those two tools. `submit_vendor_draft` validates with zod
   and writes the draft to a temp file path given by env `DRAFT_OUT`; on validation failure it returns an error to the model so it can retry.
2. `server/src/extractor/cli-adapter.ts` spawns the CLI headless (`CLI_BIN`, non-interactive print mode) with:
   - prompt = contents of `prompts/extract.<PROMPT_VERSION>.md` + packet inside `<packet>` tags (stdin or argument),
   - MCP config pointing at the local server, strict (no other MCP servers),
   - ALL built-in tools disabled (no file, shell, web). Allow only the two MCP tools,
   - `cwd` = a fresh empty temp dir OUTSIDE this repo (so the repo `CLAUDE.md` and project settings are NOT loaded into the product agent),
   - turn cap `CLI_MAX_TURNS`, timeout `LIVE_TIMEOUT_MS`, structured/streaming JSON output captured as the trace,
   - environment without secrets.
   Exact flag names MUST be taken from `<CLI_BIN> --help` at implementation time (do not guess); record the final command in the README.
3. Adapter reads the draft from `DRAFT_OUT`, validates, and sets `toolChosenByModel = true` only if the trace shows the model itself called
   `check_expiry` and/or `submit_vendor_draft`. Trace saved to `docs/trace.json` (model, prompt version, timestamp, tool calls and results). No secrets.
4. Fallback `CLI_TOOL_MODE=json` (only if MCP tool calling cannot be made to work): ask for the draft as JSON, validate with zod.
   Then `toolChosenByModel=false` and the README/Loom MUST state that tool choice was not demonstrated. Never present it as an agent tool run.
5. The product agent is a separate CLI invocation from the coding agent; it uses the CLI's own login only.

### 6.2 Other providers (optional, only if time remains; not required)
`anthropic` / `openai` / `ollama` adapters would implement the same two tools via native tool calling and the same post-validation.

## 7. UI (3 screens + demo login)
1. **Intake** (vendor or staff): source type select, textarea, submit. Shows status and success/error banners.
2. **Review** (staff): packet text left (highlight the quote of the focused field); right: table field | AI suggestion | source quote | flag | editable value | reason (required if changed).
   Pricing items editable rows (basis, amounts, unit, applies_to, qualifier). Credentials panel with derived status + "Mark verified". "Accept fields" then "Approve" showing unmet list on 422.
   Banner: `SIMULATED (fixture) output` or `LIVE model <name> + prompt <version>`. If `extraction_error`: banner + empty manual form.
3. **Approved list** (staff): vendor, category, areas, pricing lines as stated (basis + qualifiers; never one merged price), credential expiry, approved_by/at.

Accessibility: label every control, visible focus, full keyboard path, errors via `aria-live`/`role=alert`, no color-only status, table headers with scope.

## 8. Tests (Vitest + supertest, in-memory DB, fixture mode)
1. `access.test`: vendor B -> 403 on vendor-001 GET and POST packets; vendor A -> 403 on approve/verify/canonical/approved/drafts; 401 w/o token; vendor_id/role/status in packet text have no effect (use `fixtures/injection_packet.json`: status stays `in_review`, credentials unverified).
2. `pricing.test`: submit VN-001/002/003 via API, staff accept, read DB: VN-001 hourly 175 + minimum 1 hour + fee 65 per_visit + quote_required (amounts NULL, not 0);
   VN-002 starting_at 95 per_visit + minimum 2 visits/month + quote_required; VN-003 estimate_range 290..420, no collapsed midpoint; `raw_text` identical to fixture; `source_quote` persisted.
3. `credentials.test`: VN-003 insurance expired -> approve 422 `INSURANCE` even after verify; VN-001 unverified license -> 422; license row missing -> 422; expiry == as_of -> valid; missing expiry -> 422 `needs_review`; VN-001 fully verified + accepted -> 200 and appears in `/api/approved`.
4. `plumbing.test`: Plumbing is in `service_categories` and `license_required_categories`; pure `evaluateApproval` -> only `LICENSE` unmet for missing / needs_review / expired / unverified; VN-004 via API -> 422 `LICENSE` for each status, stays `in_review`, not in `/api/approved`; control: valid license -> 200.
Optional if time remains: extractor failure -> 201 with `extraction_error`, manual canonical save still works.

## 9. Learning demo (VN-003)
- Draft with `prompt v1` (fixture `drafts.v1.json` = labeled CONTROLLED MISTAKE, unless the real model errs on its own): midpoint 355, claim accepted.
- Staff corrects `pricing_items[0]` with source quote + reason -> `field_corrections` row (see `fixtures/correction_example.json`).
- Re-run the same packet with `v2` -> range preserved, conflict flag present. Capture before/after in README.
- State what remains unproven: one case, no eval set, fixture v1 is synthetic, live variance not measured.

## 10. Definition of done
`npm run seed && npm test && npm run dev` work from a clean clone in fixture mode; one live trace saved; README complete; Loom recorded; time log <= 6h.
