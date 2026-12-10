-- Verbatim from docs/spec.md section 3. Credential status is DERIVED, never stored.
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

-- Rule 8: original packet text is immutable (enforced in the DB, not only in code).
CREATE TRIGGER intake_packets_no_text_update BEFORE UPDATE OF raw_text, vendor_id, source_type, submitted_by, created_at ON intake_packets
BEGIN SELECT RAISE(ABORT, 'intake_packets is immutable'); END;
CREATE TRIGGER intake_packets_no_delete BEFORE DELETE ON intake_packets
BEGIN SELECT RAISE(ABORT, 'intake_packets is immutable'); END;
