import { useCallback, useEffect, useId, useState } from 'react';
import type { Me } from '@newco/shared';
import { api, describeError } from '../api.js';
import { Working } from '../Working.js';
import samplePackets from '../../../fixtures/vendor_packets.json';
import injectionPacket from '../../../fixtures/injection_packet.json';

const SOURCE_TYPES = ['vendor intake email', 'vendor intake note', 'vendor intake email and evidence note', 'staff entry on behalf of vendor'];
const SAMPLES = [...samplePackets, injectionPacket] as { packet_id: string; vendor_id: string; source_type: string; text: string }[];

interface PacketRow { id: string; source_type: string; created_at: string; extraction_error: string | null; drafts?: unknown[] }

export function Intake({ me, onOpenReview }: { me: Me; onOpenReview?: (vendorId: string) => void }) {
  const ids = { vendor: useId(), source: useId(), text: useId() };
  const [vendors, setVendors] = useState<{ id: string; company_name: string | null; status: string }[]>([]);
  const [vendorId, setVendorId] = useState<string>(me.vendor_id ?? 'vendor-001');
  const [sourceType, setSourceType] = useState(SOURCE_TYPES[0]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [packets, setPackets] = useState<{ vendor_status: string; packets: PacketRow[] } | null>(null);

  useEffect(() => { api('GET', '/vendors').then(setVendors).catch((e) => setNotice({ kind: 'error', text: describeError(e) })); }, []);
  const loadPackets = useCallback(() => {
    api('GET', `/vendors/${vendorId}/packets`).then(setPackets).catch((e) => setNotice({ kind: 'error', text: describeError(e) }));
  }, [vendorId]);
  useEffect(loadPackets, [loadPackets]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setNotice(null);
    try {
      const res = await api('POST', `/vendors/${vendorId}/packets`, { source_type: sourceType, raw_text: text });
      setNotice(res.packet.extraction_error
        ? { kind: 'error', text: `Packet ${res.packet.id} saved, but the AI draft failed (${res.packet.extraction_error}). Staff will enter the fields manually.` }
        : { kind: 'ok', text: `Packet ${res.packet.id} saved. An AI draft was created for staff review. Status: in review.` });
      setText('');
      loadPackets();
    } catch (err) { setNotice({ kind: 'error', text: describeError(err) }); }
    finally { setBusy(false); }
  };

  const samples = SAMPLES.filter((s) => s.vendor_id === vendorId);

  return (
    <section aria-labelledby="intake-h">
      <h2 id="intake-h">Intake: submit a vendor packet</h2>
      <form onSubmit={submit}>
        {me.role === 'staff' ? (
          <p><label htmlFor={ids.vendor}>Vendor </label>
            <select id={ids.vendor} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.id} {v.company_name ? `(${v.company_name})` : ''}</option>)}
            </select></p>
        ) : <p>Vendor: <strong>{vendorId}</strong></p>}
        <p><label htmlFor={ids.source}>Source type </label>
          <select id={ids.source} value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
            {SOURCE_TYPES.map((s) => <option key={s}>{s}</option>)}
          </select></p>
        <p><label htmlFor={ids.text}>Packet text (stored exactly as submitted)</label><br />
          <textarea id={ids.text} rows={8} cols={90} required value={text} onChange={(e) => setText(e.target.value)} /></p>
        {samples.length > 0 && (
          <fieldset><legend>Demo shortcut: fill with a synthetic sample packet</legend>
            {samples.map((s) => (
              <button type="button" key={s.packet_id} onClick={() => { setText(s.text); setSourceType(s.source_type); }}>Use sample {s.packet_id}</button>
            ))}
          </fieldset>
        )}
        <button type="submit" disabled={busy || !text}>{busy ? 'Submitting…' : 'Submit packet'}</button>
      </form>
      {busy && <Working label="Saving the packet and drafting it with the AI…" />}

      <div aria-live="polite" role={notice?.kind === 'error' ? 'alert' : 'status'}>
        {notice && <p className={`banner ${notice.kind}`}>{notice.kind === 'error' ? 'Problem: ' : 'Success: '}{notice.text}</p>}
      </div>

      <h3>Packets for {vendorId}{packets && <> (vendor status: <strong>{packets.vendor_status.replace('_', ' ')}</strong>)</>}</h3>
      {packets && packets.packets.length === 0 && <p>No packets yet.</p>}
      {packets && packets.packets.length > 0 && (
        <table>
          <thead><tr><th scope="col">Packet</th><th scope="col">Source</th><th scope="col">Submitted</th><th scope="col">AI draft</th>{onOpenReview && <th scope="col">Action</th>}</tr></thead>
          <tbody>
            {packets.packets.map((p) => (
              <tr key={p.id}>
                <th scope="row">{p.id}</th><td>{p.source_type}</td><td>{p.created_at}</td>
                <td>{p.extraction_error ? `Failed: ${p.extraction_error} (manual entry)` : 'Created, awaiting staff review'}</td>
                {onOpenReview && <td><button onClick={() => onOpenReview(vendorId)}>Open review</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
