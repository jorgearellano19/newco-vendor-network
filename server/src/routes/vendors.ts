import { Router } from 'express';
import { z } from 'zod';
import type { DB } from '../db/index.js';
import type { Policy } from '../policy/loadPolicy.js';
import type { Extractor } from '../extractor/index.js';
import { runExtraction } from '../extractor/index.js';
import { fixturePackets } from '../extractor/fixture-adapter.js';
import { authorizeVendor, requireStaff } from '../auth.js';
import { loadVendor } from '../repo.js';
import { auditNow } from '../clock.js';

// Only these two keys are read from the body. vendor_id comes from the route (+ session check), never the body/text.
const PacketBody = z.object({ source_type: z.string().trim().min(1).max(100), raw_text: z.string().min(1).max(20000) });

export function vendorRoutes(db: DB, policy: Policy, extractor: Extractor) {
  const r = Router();
  const guard = authorizeVendor(db);
  const fixtures = fixturePackets();

  r.get('/vendors', (req, res) => {
    const rows = req.user!.role === 'staff'
      ? db.prepare('SELECT id, status, company_name FROM vendors ORDER BY id').all()
      : db.prepare('SELECT id, status, company_name FROM vendors WHERE id = ?').all(req.user!.vendor_id);
    res.json(rows);
  });

  r.get('/vendors/:id', guard, (req, res) => res.json(loadVendor(db, req.params.id, policy)));

  /**
   * Packet id: if the text is exactly a known fixture packet of THIS vendor, keep its id (VN-001...; "-r2" on resubmit),
   * so evidence ids are preserved. Otherwise PKT-0001... Ids are never read from the packet text.
   */
  const assignPacketId = (vendorId: string, text: string) => {
    const taken = (id: string) => !!db.prepare('SELECT 1 FROM intake_packets WHERE id = ?').get(id);
    const fx = fixtures.find((p) => p.text === text && p.vendor_id === vendorId);
    if (fx) {
      if (!taken(fx.packet_id)) return fx.packet_id;
      for (let n = 2; ; n++) if (!taken(`${fx.packet_id}-r${n}`)) return `${fx.packet_id}-r${n}`;
    }
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM intake_packets WHERE id LIKE 'PKT-%'").get() as { n: number };
    return `PKT-${String(n + 1).padStart(4, '0')}`;
  };

  r.post('/vendors/:id/packets', guard, async (req, res) => {
    const body = PacketBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'invalid_body', issues: body.error.issues });
    const vendorId = req.params.id;
    const { source_type, raw_text } = body.data;
    const packetId = assignPacketId(vendorId, raw_text);

    const outcome = await runExtraction(extractor, { packetId, text: raw_text });
    const now = auditNow();
    const draftId = db.transaction(() => {
      // raw_text stored exactly as submitted (no trim/normalize). Immutable afterwards (DB trigger).
      db.prepare('INSERT INTO intake_packets (id, vendor_id, source_type, raw_text, submitted_by, created_at, extraction_error) VALUES (?,?,?,?,?,?,?)')
        .run(packetId, vendorId, source_type, raw_text, req.user!.id, now, outcome.ok ? null : outcome.error);
      if (!outcome.ok) return null;
      const x = outcome.result;
      return Number(db.prepare(
        `INSERT INTO ai_drafts (packet_id, mode, prompt_version, model, simulated, controlled_mistake, draft_json, trace_json, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`).run(packetId, x.mode, x.promptVersion, x.model ?? null, x.simulated ? 1 : 0,
        x.controlledMistake ? 1 : 0, JSON.stringify(x.draft),
        x.trace === undefined && x.toolChosenByModel === undefined ? null : JSON.stringify({ toolChosenByModel: x.toolChosenByModel ?? null, trace: x.trace ?? null }),
        now).lastInsertRowid);
    })();

    res.status(201).json({
      packet: { id: packetId, vendor_id: vendorId, source_type, created_at: now, extraction_error: outcome.ok ? null : outcome.error },
      draft_created: draftId !== null,
      ...(req.user!.role === 'staff' ? { draft_id: draftId } : {}),
    });
  });

  // Vendors: packets + status only. Staff: plus draft summaries (to open the review screen).
  r.get('/vendors/:id/packets', guard, (req, res) => {
    const vendorId = req.params.id;
    const status = (db.prepare('SELECT status FROM vendors WHERE id = ?').get(vendorId) as { status: string }).status;
    const packets = db.prepare(
      'SELECT id, source_type, raw_text, created_at, extraction_error FROM intake_packets WHERE vendor_id = ? ORDER BY created_at, rowid').all(vendorId) as any[];
    const isStaff = req.user!.role === 'staff';
    const drafts = db.prepare(
      'SELECT id, mode, prompt_version, model, simulated, controlled_mistake, created_at FROM ai_drafts WHERE packet_id = ? ORDER BY id');
    res.json({
      vendor_id: vendorId, vendor_status: status,
      packets: packets.map((p) => (isStaff ? { ...p, drafts: (drafts.all(p.id) as any[]).map((d) => ({ ...d, simulated: !!d.simulated, controlled_mistake: !!d.controlled_mistake })) } : p)),
    });
  });

  r.get('/drafts/:draftId', requireStaff, (req, res) => {
    const d = db.prepare(
      `SELECT d.*, p.vendor_id, p.raw_text FROM ai_drafts d JOIN intake_packets p ON p.id = d.packet_id WHERE d.id = ?`).get(Number(req.params.draftId)) as any;
    if (!d) return res.status(404).json({ error: 'not_found' });
    const { draft_json, trace_json, ...rest } = d;
    res.json({ ...rest, simulated: !!d.simulated, controlled_mistake: !!d.controlled_mistake,
      draft: JSON.parse(draft_json), trace: trace_json ? JSON.parse(trace_json) : null });
  });

  return r;
}
