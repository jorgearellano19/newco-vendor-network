import { useCallback, useEffect, useMemo, useState } from 'react';
import { diffAgainstDraft, draftToCanonical, formatPricing, vendorToCanonical, type CanonicalBody, type PricingItem, type VendorDraft } from '@newco/shared';
import { api, describeError } from '../api.js';
import { Working } from '../Working.js';

type Flag = VendorDraft['flags'][number];
interface Correction { id: number; draft_id: number; prompt_version: string; field: string; original_value: any; corrected_value: any;
  source_quote: string | null; reason: string; actor_id: string; created_at: string }
interface DraftSummary { id: number; mode: string; prompt_version: string; model: string | null; simulated: boolean; controlled_mistake: boolean }
interface PacketRow { id: string; source_type: string; raw_text: string; created_at: string; extraction_error: string | null; drafts: DraftSummary[] }
interface DraftDetail extends DraftSummary { packet_id: string; draft: VendorDraft; trace: any }
interface Unmet { code: string; message: string; status?: string }

const EMPTY: CanonicalBody = {
  draft_id: null,
  fields: { company_name: null, contact_name: null, contact_email: null, contact_phone: null, w9_received: null, agreement_accepted: null },
  service_areas: [], services: [{ category: '', availability_text: null, emergency: 'unknown', pricing_items: [] }], credentials: [], corrections: [],
};
const NEW_PRICE: PricingItem = { kind: 'rate', basis: 'hourly', amount_low: null, amount_high: null, unit: null, applies_to: '', qualifier_text: null, effective_date: null, source_quote: '' };
const KINDS = ['rate', 'fee', 'minimum', 'estimate', 'quote_required'] as const;
const BASES = ['hourly', 'per_visit', 'starting_at', 'estimate_range', 'quote_required'] as const;
const EMERGENCY = ['yes', 'by_confirmation', 'no', 'unknown'] as const;
const str = (v: string) => (v.trim() === '' ? null : v);
const num = (v: string) => (v.trim() === '' ? null : Number(v)); // empty stays null: never 0 as a placeholder

/** Packet text with the focused quote highlighted (first verbatim occurrence). */
function PacketText({ text, quote }: { text: string; quote: string | null }) {
  const i = quote ? text.indexOf(quote) : -1;
  if (!quote || i < 0) return <div className="packet" tabIndex={0} aria-label="Original packet text">{text}</div>;
  return (
    <div className="packet" tabIndex={0} aria-label="Original packet text, focused quote highlighted">
      {text.slice(0, i)}<mark>{text.slice(i, i + quote.length)}</mark>{text.slice(i + quote.length)}
    </div>
  );
}

export function Review({ vendorId, onVendorChange }: { vendorId: string | null; onVendorChange: (id: string) => void }) {
  const [vendors, setVendors] = useState<{ id: string; company_name: string | null; status: string }[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [packets, setPackets] = useState<PacketRow[]>([]);
  const [packetId, setPacketId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftDetail | null>(null);
  const [vendor, setVendor] = useState<any>(null);
  const [form, setForm] = useState<CanonicalBody>(EMPTY);
  const [reasons, setReasons] = useState<Record<string, { reason: string; quote: string }>>({});
  const [focusQuote, setFocusQuote] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [unmet, setUnmet] = useState<Unmet[] | null>(null);
  const [rerunVersion, setRerunVersion] = useState('v2');
  const [extracting, setExtracting] = useState(false);
  const [formSource, setFormSource] = useState<'saved' | 'draft' | 'empty'>('empty');
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const fail = (e: unknown) => setNotice({ kind: 'error', text: describeError(e) });

  useEffect(() => {
    api('GET', '/vendors').then(setVendors).catch(fail);
    api('GET', '/policy').then((p) => setCategories(p.service_categories)).catch(fail);
  }, []);

  const loadVendor = useCallback(() => {
    if (!vendorId) return;
    api('GET', `/vendors/${vendorId}`).then(setVendor).catch(fail);
    api<Correction[]>('GET', `/vendors/${vendorId}/corrections`).then(setCorrections).catch(fail);
  }, [vendorId]);
  const loadPackets = useCallback(async (keepSelection = false) => {
    if (!vendorId) return;
    const res = await api<{ packets: PacketRow[] }>('GET', `/vendors/${vendorId}/packets`);
    setPackets(res.packets);
    if (!keepSelection) {
      const last = res.packets.at(-1);
      setPacketId(last?.id ?? null);
      setDraftId(last?.drafts.at(-1)?.id ?? null);
    }
    return res.packets;
  }, [vendorId]);

  useEffect(() => { setNotice(null); setUnmet(null); loadVendor(); loadPackets().catch(fail); }, [loadVendor, loadPackets]);

  // Load the selected draft. The form shows the SAVED record when staff already accepted fields (so a reload keeps
  // their corrections); otherwise the draft, or the empty manual form. The diff baseline is always the draft.
  useEffect(() => {
    setReasons({}); setUnmet(null); setFocusQuote(null);
    if (!vendorId) return;
    const vendorP = api<any>('GET', `/vendors/${vendorId}`);
    const draftP = draftId === null ? Promise.resolve(null) : api<DraftDetail>('GET', `/drafts/${draftId}`);
    let current = true; // ignore a slower response after the vendor or draft selection changed
    Promise.all([vendorP, draftP]).then(([v, d]) => {
      if (!current) return;
      setVendor(v); setDraft(d);
      const saved = vendorToCanonical(v, d?.id ?? null);
      if (saved) { setForm(saved); setFormSource('saved'); }
      else if (d) { setForm(draftToCanonical(d.draft, d.id)); setFormSource('draft'); }
      else { setForm(structuredClone(EMPTY)); setFormSource('empty'); }
    }).catch(fail);
    return () => { current = false; };
  }, [draftId, vendorId]);

  const packet = packets.find((p) => p.id === packetId) ?? null;
  const baseline = useMemo(() => (draft ? draftToCanonical(draft.draft, draft.id) : null), [draft]);
  const changes = useMemo(() => (baseline ? diffAgainstDraft(baseline, form) : new Map()), [baseline, form]);
  // Flags for one row. A line key like "pricing_items[0]" gets its own flags ("pricing_items[0]", "pricing_items[0].x")
  // plus flags that name no line ("pricing_items", "pricing_items.effective_date"), since those may apply to any line.
  const flagsFor = (key: string) => {
    const base = key.replace(/\[\d+\]$/, '');
    return (draft?.draft.flags ?? []).filter((f: Flag) =>
      f.field === key || f.field.startsWith(`${key}.`) || key.startsWith(`${f.field}.`) || key.startsWith(`${f.field}[`)
      || (base !== key && f.field.startsWith(`${base}.`) && !f.field.includes('[')));
  };
  const suggestion = (name: string) => draft?.draft.fields.find((f) => f.field === name);

  const svc = form.services[0];
  const setSvc = (patch: Partial<CanonicalBody['services'][number]>) => setForm((f) => ({ ...f, services: [{ ...f.services[0], ...patch }, ...f.services.slice(1)] }));
  const setPrice = (i: number, patch: Partial<PricingItem>) => setSvc({ pricing_items: svc.pricing_items.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const setCred = (i: number, patch: Partial<CanonicalBody['credentials'][number]>) =>
    setForm((f) => ({ ...f, credentials: f.credentials.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  // ---- cells ----
  const FlagCell = ({ k }: { k: string }) => {
    const fl = flagsFor(k);
    return <td className="flag">{fl.length === 0 ? '—' : fl.map((f, i) => <div key={i}><strong>{f.type}</strong>: {f.message}</div>)}</td>;
  };
  // A change already in the log for this draft with the same corrected value needs no new reason (server skips it too).
  const logged = (path: string) => {
    const last = corrections.filter((c) => c.draft_id === draft?.id && c.field === path).at(-1);
    return last && JSON.stringify(last.corrected_value) === JSON.stringify(changes.get(path)?.corrected) ? last : undefined;
  };
  const reasonCell = (path: string, label: string) => {
    if (!changes.has(path)) return <td>{draft ? 'unchanged' : '—'}</td>;
    const done = logged(path);
    if (done) return <td><strong>Changed, already logged</strong><div className="quote">{done.reason} ({done.actor_id})</div></td>;
    const r = reasons[path] ?? { reason: '', quote: '' };
    const set = (patch: Partial<typeof r>) => setReasons((x) => ({ ...x, [path]: { ...r, ...patch } }));
    return (
      <td>
        <strong>Changed: reason required</strong>
        <label className="sr-only" htmlFor={`reason-${path}`}>Reason for changing {label}</label>
        <input id={`reason-${path}`} placeholder="Reason (required)" required aria-invalid={!r.reason.trim()} value={r.reason} onChange={(e) => set({ reason: e.target.value })} />
        <label className="sr-only" htmlFor={`rq-${path}`}>Supporting quote from packet for {label} (optional)</label>
        <input id={`rq-${path}`} placeholder="Supporting quote (verbatim, optional)" value={r.quote} onChange={(e) => set({ quote: e.target.value })} />
      </td>
    );
  };

  // ---- actions ----
  const accept = async () => {
    setNotice(null); setUnmet(null);
    const missing = [...changes.keys()].filter((p) => !logged(p) && !reasons[p]?.reason.trim());
    if (missing.length) return setNotice({ kind: 'error', text: `A reason is required for changed values: ${missing.join(', ')}` });
    const body: CanonicalBody = {
      ...form,
      corrections: [...changes.entries()].filter(([field]) => !logged(field)).map(([field, v]) => ({
        field, original_value: v.original, corrected_value: v.corrected, source_quote: str(reasons[field]?.quote ?? ''), reason: reasons[field].reason,
      })),
    };
    try {
      const res = await api('PUT', `/vendors/${vendorId}/canonical`, body);
      setVendor(res.vendor); setFormSource('saved'); setReasons({});
      api<Correction[]>('GET', `/vendors/${vendorId}/corrections`).then(setCorrections).catch(fail);
      setNotice({ kind: 'ok', text: `Fields accepted. ${res.corrections_saved} correction(s) recorded. Vendor status: ${res.vendor.status.replace('_', ' ')}.` });
    } catch (e) { fail(e); }
  };
  const verify = async (type: string) => {
    setNotice(null);
    try {
      const c = await api('POST', `/vendors/${vendorId}/credentials/${type}/verify`);
      loadVendor();
      setNotice({ kind: c.status === 'valid' ? 'ok' : 'error', text: `${type} marked verified by staff. Derived status: ${c.status}.` });
    } catch (e) { fail(e); }
  };
  const approve = async () => {
    setNotice(null); setUnmet(null);
    try {
      await api('POST', `/vendors/${vendorId}/approve`);
      loadVendor();
      setNotice({ kind: 'ok', text: 'Vendor approved. It now appears in the approved list.' });
    } catch (e: any) {
      if (e.status === 422 && e.body?.unmet) setUnmet(e.body.unmet); else fail(e);
    }
  };
  const rerun = async () => {
    if (!packetId || extracting) return;
    setNotice(null); setExtracting(true);
    try {
      const r = await api('POST', `/packets/${packetId}/drafts`, { prompt_version: rerunVersion });
      await loadPackets(true);
      setDraftId(r.draft_id);
      setNotice({ kind: 'ok', text: `New draft #${r.draft_id} created with prompt ${r.prompt_version} (${r.mode}).` });
    } catch (e) { fail(e); }
    finally { setExtracting(false); }
  };

  const savedCred = (type: string) => vendor?.credentials?.find((c: any) => c.type === type);

  return (
    <section aria-labelledby="review-h">
      <h2 id="review-h">Review (staff)</h2>
      <p>
        <label htmlFor="rv-vendor">Vendor </label>
        <select id="rv-vendor" disabled={extracting} value={vendorId ?? ''} onChange={(e) => onVendorChange(e.target.value)}>
          <option value="" disabled>Choose a vendor</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.id} {v.company_name ? `(${v.company_name})` : ''}</option>)}
        </select>
        {vendor && <> Status: <strong>{vendor.status.replace('_', ' ')}</strong>
          {vendor.fields_accepted_by ? `; fields accepted by ${vendor.fields_accepted_by}` : '; fields not accepted yet'}
          {vendor.approved_by ? `; approved by ${vendor.approved_by} at ${vendor.approved_at}` : ''}</>}
      </p>

      {vendorId && packets.length === 0 && <p>No packets for this vendor yet. Submit one on the Intake screen.</p>}
      {packets.length > 0 && (
        <p>
          <label htmlFor="rv-packet">Packet </label>
          <select id="rv-packet" disabled={extracting} value={packetId ?? ''} onChange={(e) => { const p = packets.find((x) => x.id === e.target.value)!; setPacketId(p.id); setDraftId(p.drafts.at(-1)?.id ?? null); }}>
            {packets.map((p) => <option key={p.id} value={p.id}>{p.id} ({p.source_type})</option>)}
          </select>
          {packet && packet.drafts.length > 0 && <>
            {' '}<label htmlFor="rv-draft">Draft </label>
            <select id="rv-draft" value={draftId ?? ''} onChange={(e) => setDraftId(Number(e.target.value))}>
              {packet.drafts.map((d) => <option key={d.id} value={d.id}>#{d.id} prompt {d.prompt_version}, {d.mode}{d.controlled_mistake ? ', controlled mistake' : ''}</option>)}
            </select></>}
          {packet && <>
            {' '}<label htmlFor="rv-rerun">Re-run with prompt </label>
            <select id="rv-rerun" disabled={extracting} value={rerunVersion} onChange={(e) => setRerunVersion(e.target.value)}><option>v1</option><option>v2</option></select>
            <button onClick={rerun} disabled={extracting}>{extracting ? 'Running extractor…' : 'Re-run extractor'}</button></>}
        </p>
      )}
      {extracting && <Working label={`Running the extractor on ${packetId} with prompt ${rerunVersion}…`} />}

      {packet && draft && (draft.mode === 'fixture'
        ? <p className="banner sim" role="note"><strong>SIMULATED (fixture) output</strong>, prompt {draft.prompt_version}. Not a model run.
            {draft.controlled_mistake && <> <strong>CONTROLLED MISTAKE</strong>: planted for the learning demo.</>}</p>
        : <p className="banner live" role="note"><strong>LIVE model {draft.model ?? '(default)'} + prompt {draft.prompt_version}</strong>
            {draft.trace?.toolChosenByModel === false && <> . Tool choice NOT demonstrated (JSON fallback).</>}
            {draft.trace?.toolChosenByModel === true && Array.isArray(draft.trace.trace?.tool_calls) && <>
              {' '}Tools the model chose to call: {draft.trace.trace.tool_calls
                .map((c: { name: string; is_error?: boolean }) => `${c.name.replace(/^mcp__vendor_tools__/, '')}${c.is_error ? ' (error)' : ''}`).join(' → ')}.</>}</p>)}
      {packet?.extraction_error && !draft && (
        <p className="banner error" role="alert"><strong>AI extraction failed</strong>: {packet.extraction_error}. Enter the fields manually below.</p>)}

      <div aria-live="polite" role={notice?.kind === 'error' ? 'alert' : 'status'}>
        {notice && <p className={`banner ${notice.kind}`}>{notice.kind === 'error' ? 'Problem: ' : 'Success: '}{notice.text}</p>}
      </div>
      <div role="alert">
        {unmet && <div className="banner error"><strong>Approval blocked. Unmet requirements:</strong>
          <ul>{unmet.map((u, i) => <li key={i}><strong>{u.code}</strong>: {u.message}</li>)}</ul></div>}
      </div>

      {packet && formSource === 'saved' && vendor && (
        <p className="banner sim" role="note">The form shows the <strong>saved record</strong> (accepted by {vendor.fields_accepted_by} at {vendor.fields_accepted_at}).
          The AI suggestion columns show draft {draft ? `#${draft.id}` : '(none)'}; differences from it are marked as changes.
          {draft && <> <button onClick={() => { setForm(draftToCanonical(draft.draft, draft.id)); setFormSource('draft'); setReasons({}); }}>Reset form to draft #{draft.id}</button></>}</p>)}

      {packet && (
        <div className="review">
          <div className="review-side">
            <h3>Original packet {packet.id}</h3>
            <PacketText text={packet.raw_text} quote={focusQuote} />
            {draft && draft.draft.flags.length > 0 && <>
              <h3>All AI flags</h3>
              <ul>{draft.draft.flags.map((f, i) => <li key={i} className="flag"><strong>{f.type}</strong> ({f.field}): {f.message}</li>)}</ul></>}
          </div>

          <div>
            <h3>Fields</h3>
            <table>
              <thead><tr><th scope="col">Field</th><th scope="col">AI suggestion</th><th scope="col">Source quote</th><th scope="col">Flags</th><th scope="col">Value</th><th scope="col">Reason</th></tr></thead>
              <tbody>
                {(['company_name', 'contact_name', 'contact_email', 'contact_phone'] as const).map((k) => {
                  const s = suggestion(k);
                  return (
                    <tr key={k} className={changes.has(`fields.${k}`) ? 'changed' : undefined}>
                      <th scope="row">{k.replace('_', ' ')}</th><td>{s?.value ?? '—'}</td><td className="quote">{s?.source_quote ?? '—'}</td><FlagCell k={k} />
                      <td><label className="sr-only" htmlFor={`f-${k}`}>{k}</label>
                        <input id={`f-${k}`} value={form.fields[k] ?? ''} onFocus={() => setFocusQuote(s?.source_quote ?? null)}
                          onChange={(e) => setForm((f) => ({ ...f, fields: { ...f.fields, [k]: str(e.target.value) } }))} /></td>
                      {reasonCell(`fields.${k}`, k)}
                    </tr>
                  );
                })}
                <tr className={changes.has('category') ? 'changed' : undefined}>
                  <th scope="row">category</th><td>{suggestion('category')?.value ?? '—'}</td><td className="quote">{suggestion('category')?.source_quote ?? '—'}</td><FlagCell k="category" />
                  <td><label className="sr-only" htmlFor="f-category">Service category</label>
                    <select id="f-category" value={svc.category} onFocus={() => setFocusQuote(suggestion('category')?.source_quote ?? null)} onChange={(e) => setSvc({ category: e.target.value })}>
                      <option value="">Choose…</option>{categories.map((c) => <option key={c}>{c}</option>)}
                    </select></td>
                  {reasonCell('category', 'category')}
                </tr>
                <tr className={changes.has('availability') ? 'changed' : undefined}>
                  <th scope="row">availability</th><td>{suggestion('availability')?.value ?? '—'}</td><td className="quote">{suggestion('availability')?.source_quote ?? '—'}</td><FlagCell k="availability" />
                  <td><label className="sr-only" htmlFor="f-availability">Availability</label>
                    <input id="f-availability" value={svc.availability_text ?? ''} onFocus={() => setFocusQuote(suggestion('availability')?.source_quote ?? null)} onChange={(e) => setSvc({ availability_text: str(e.target.value) })} /></td>
                  {reasonCell('availability', 'availability')}
                </tr>
                <tr className={changes.has('emergency_availability') ? 'changed' : undefined}>
                  <th scope="row">emergency</th><td>{suggestion('emergency_availability')?.value ?? '—'}</td><td className="quote">{suggestion('emergency_availability')?.source_quote ?? '—'}</td><FlagCell k="emergency_availability" />
                  <td><label className="sr-only" htmlFor="f-emergency">Emergency availability</label>
                    <select id="f-emergency" value={svc.emergency} onFocus={() => setFocusQuote(suggestion('emergency_availability')?.source_quote ?? null)} onChange={(e) => setSvc({ emergency: e.target.value as any })}>
                      {EMERGENCY.map((x) => <option key={x}>{x}</option>)}
                    </select></td>
                  {reasonCell('emergency_availability', 'emergency availability')}
                </tr>
                {(['w9_received', 'agreement_accepted'] as const).map((k) => (
                  <tr key={k} className={changes.has(`fields.${k}`) ? 'changed' : undefined}>
                    <th scope="row">{k.replace('_', ' ')} (informational, never blocks)</th>
                    <td>{draft ? String(draft.draft.informational[k === 'w9_received' ? 'w9_mentioned' : 'agreement_mentioned']) : '—'}</td><td>—</td><FlagCell k="informational" />
                    <td><input type="checkbox" id={`f-${k}`} checked={!!form.fields[k]} onChange={(e) => setForm((f) => ({ ...f, fields: { ...f.fields, [k]: e.target.checked } }))} />
                      <label htmlFor={`f-${k}`}> {form.fields[k] ? 'yes' : 'no'}</label></td>
                    {reasonCell(`fields.${k}`, k)}
                  </tr>
                ))}
              </tbody>
            </table>

            <h3>Service areas</h3>
            <table>
              <thead><tr><th scope="col">Area</th><th scope="col">Source quote</th><th scope="col">Action</th></tr></thead>
              <tbody>
                {form.service_areas.map((a, i) => (
                  <tr key={i}>
                    <td><label className="sr-only" htmlFor={`sa-${i}`}>Service area {i + 1}</label>
                      <input id={`sa-${i}`} value={a.area} onFocus={() => setFocusQuote(a.source_quote)} onChange={(e) => setForm((f) => ({ ...f, service_areas: f.service_areas.map((x, j) => (j === i ? { ...x, area: e.target.value } : x)) }))} /></td>
                    <td className="quote">{a.source_quote ?? '—'}</td>
                    <td><button onClick={() => setForm((f) => ({ ...f, service_areas: f.service_areas.filter((_, j) => j !== i) }))}>Remove area {a.area || i + 1}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row-actions">
              <button onClick={() => setForm((f) => ({ ...f, service_areas: [...f.service_areas, { area: '', source_quote: null }] }))}>Add service area</button>
            </div>
            <table><tbody><tr className={changes.has('service_areas') ? 'changed' : undefined}><th scope="row">Service areas change</th><FlagCell k="service_areas" />{reasonCell('service_areas', 'service areas')}</tr></tbody></table>

            <h3>Pricing (each line kept as stated; never merged)</h3>
            {svc.pricing_items.map((p, i) => {
              const sug = baseline?.services[0].pricing_items[i];
              const path = `pricing_items[${i}]`;
              const id = (k: string) => `p${i}-${k}`;
              return (
                <fieldset key={i} className={changes.has(path) ? 'changed' : undefined} onFocus={() => setFocusQuote(p.source_quote || sug?.source_quote || null)}>
                  <legend>Pricing line {i + 1}</legend>
                  <p className="quote">AI suggestion: {sug ? formatPricing(sug) : '— (new line)'}</p>
                  <table><tbody><tr><th scope="row">Flags</th><FlagCell k={path} /></tr></tbody></table>
                  <div className="row-actions">
                    <label htmlFor={id('kind')}>Kind <select id={id('kind')} value={p.kind} onChange={(e) => setPrice(i, { kind: e.target.value as any })}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
                    <label htmlFor={id('basis')}>Basis <select id={id('basis')} value={p.basis} onChange={(e) => setPrice(i, { basis: e.target.value as any })}>{BASES.map((k) => <option key={k}>{k}</option>)}</select></label>
                    <label htmlFor={id('low')}>Amount low <input id={id('low')} type="number" min="0" step="any" size={8} value={p.amount_low ?? ''} onChange={(e) => setPrice(i, { amount_low: num(e.target.value) })} /></label>
                    <label htmlFor={id('high')}>Amount high <input id={id('high')} type="number" min="0" step="any" size={8} value={p.amount_high ?? ''} onChange={(e) => setPrice(i, { amount_high: num(e.target.value) })} /></label>
                    <label htmlFor={id('unit')}>Unit <input id={id('unit')} value={p.unit ?? ''} onChange={(e) => setPrice(i, { unit: str(e.target.value) })} /></label>
                    <label htmlFor={id('applies')}>Applies to <input id={id('applies')} value={p.applies_to} onChange={(e) => setPrice(i, { applies_to: e.target.value })} /></label>
                    <label htmlFor={id('qual')}>Qualifier <input id={id('qual')} size={40} value={p.qualifier_text ?? ''} onChange={(e) => setPrice(i, { qualifier_text: str(e.target.value) })} /></label>
                    <label htmlFor={id('eff')}>Effective date <input id={id('eff')} type="date" value={p.effective_date ?? ''} onChange={(e) => setPrice(i, { effective_date: str(e.target.value) })} /></label>
                    <label htmlFor={id('quote')}>Source quote (verbatim) <input id={id('quote')} size={50} value={p.source_quote} onChange={(e) => setPrice(i, { source_quote: e.target.value })} /></label>
                    <button onClick={() => setSvc({ pricing_items: svc.pricing_items.filter((_, j) => j !== i) })}>Remove pricing line {i + 1}</button>
                  </div>
                  <table><tbody><tr><th scope="row">Reason</th>{reasonCell(path, `pricing line ${i + 1}`)}</tr></tbody></table>
                </fieldset>
              );
            })}
            <div className="row-actions"><button onClick={() => setSvc({ pricing_items: [...svc.pricing_items, { ...NEW_PRICE }] })}>Add pricing line</button></div>

            <h3>Credentials (evidence received is not verification)</h3>
            <table>
              <thead><tr><th scope="col">Type</th><th scope="col">AI suggestion</th><th scope="col">Flags</th><th scope="col">Evidence ref</th><th scope="col">Expires on</th><th scope="col">Vendor claim</th><th scope="col">Saved status (derived)</th><th scope="col">Verify</th><th scope="col">Reason</th></tr></thead>
              <tbody>
                {form.credentials.map((c, i) => {
                  const sug = baseline?.credentials.find((x) => x.type === c.type);
                  const saved = savedCred(c.type);
                  return (
                    <tr key={c.type} className={changes.has(`credentials.${c.type}`) ? 'changed' : undefined} onFocus={() => setFocusQuote(c.source_quote)}>
                      <th scope="row">{c.type}</th>
                      <td className="quote">{sug ? `${sug.evidence_ref ?? '—'}, expires ${sug.expires_on ?? 'not stated'}${sug.vendor_claim ? `, claim "${sug.vendor_claim}"` : ''}` : '—'}</td>
                      <FlagCell k={`credentials.${c.type}`} />
                      <td><label className="sr-only" htmlFor={`c-${c.type}-ref`}>{c.type} evidence reference</label><input id={`c-${c.type}-ref`} size={14} value={c.evidence_ref ?? ''} onChange={(e) => setCred(i, { evidence_ref: str(e.target.value) })} /></td>
                      <td><label className="sr-only" htmlFor={`c-${c.type}-exp`}>{c.type} expires on</label><input id={`c-${c.type}-exp`} type="date" value={c.expires_on ?? ''} onChange={(e) => setCred(i, { expires_on: str(e.target.value) })} /></td>
                      <td><label className="sr-only" htmlFor={`c-${c.type}-claim`}>{c.type} vendor claim</label><input id={`c-${c.type}-claim`} size={12} value={c.vendor_claim ?? ''} onChange={(e) => setCred(i, { vendor_claim: str(e.target.value) })} /></td>
                      <td><strong>{saved?.status ?? 'not saved yet'}</strong>{saved?.verified_by && <div className="quote">verified by {saved.verified_by}</div>}</td>
                      <td>{(() => {
                        // Verify acts on the SAVED evidence. Same rule as the server: ref or expiry edits must be saved first.
                        const unsaved = !!saved && (saved.evidence_ref !== c.evidence_ref || saved.expires_on !== c.expires_on);
                        return <>
                          <button disabled={!saved || unsaved} aria-describedby={unsaved ? `c-${c.type}-unsaved` : undefined} onClick={() => verify(c.type)}>Mark {c.type} verified</button>
                          {unsaved && <div id={`c-${c.type}-unsaved`} className="quote">Evidence edited: Accept fields first.</div>}
                        </>;
                      })()}</td>
                      {reasonCell(`credentials.${c.type}`, `${c.type} credential`)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="row-actions">
              {(['insurance', 'license'] as const).filter((t) => !form.credentials.some((c) => c.type === t)).map((t) => (
                <button key={t} onClick={() => setForm((f) => ({ ...f, credentials: [...f.credentials, { type: t, evidence_ref: null, expires_on: null, vendor_claim: null, source_quote: null }] }))}>Add {t} credential</button>
              ))}
              {form.credentials.map((c) => (
                <button key={c.type} onClick={() => setForm((f) => ({ ...f, credentials: f.credentials.filter((x) => x.type !== c.type) }))}>Remove {c.type} credential</button>
              ))}
            </div>
            <p className="quote">"Mark verified" acts on the saved record. Save (Accept fields) first; changing an evidence ref or expiry clears verification.</p>

            <div className="row-actions">
              <button onClick={accept}>Accept fields{changes.size ? ` (${changes.size} change${changes.size > 1 ? 's' : ''})` : ''}</button>
              <button onClick={approve}>Approve vendor</button>
            </div>

            <h3>Correction log ({corrections.length})</h3>
            {corrections.length === 0 ? <p>No corrections recorded for this vendor.</p> : (
              <table>
                <thead><tr><th scope="col">Draft</th><th scope="col">Field</th><th scope="col">AI value (before)</th><th scope="col">Corrected</th><th scope="col">Reason and quote</th><th scope="col">By, when</th></tr></thead>
                <tbody>{corrections.map((c) => {
                  const show = (v: any) => (v && typeof v === 'object' && 'basis' in v ? formatPricing(v) : v === null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
                  return (
                    <tr key={c.id}>
                      <td>#{c.draft_id} ({c.prompt_version})</td><th scope="row">{c.field}</th>
                      <td>{show(c.original_value)}</td><td>{show(c.corrected_value)}</td>
                      <td>{c.reason}{c.source_quote && <div className="quote">"{c.source_quote}"</div>}</td>
                      <td>{c.actor_id}<div className="quote">{c.created_at}</div></td>
                    </tr>);
                })}</tbody>
              </table>)}
          </div>
        </div>
      )}
    </section>
  );
}
