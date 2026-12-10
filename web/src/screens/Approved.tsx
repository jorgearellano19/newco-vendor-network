import { useEffect, useState } from 'react';
import { formatPricing } from '@newco/shared';
import { api, describeError } from '../api.js';

export function Approved() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api('GET', '/approved').then(setRows).catch((e) => setError(describeError(e))); }, []);

  return (
    <section aria-labelledby="approved-h">
      <h2 id="approved-h">Approved vendors</h2>
      <div role="alert">{error && <p className="banner error">Problem: {error}</p>}</div>
      {rows && rows.length === 0 && <p>No approved vendors yet.</p>}
      {rows && rows.length > 0 && (
        <table>
          <caption className="sr-only">Approved vendors with pricing lines as stated</caption>
          <thead><tr>
            <th scope="col">Vendor</th><th scope="col">Category</th><th scope="col">Service areas</th>
            <th scope="col">Pricing (as stated, one line each)</th><th scope="col">Credential expiry</th><th scope="col">Approved</th>
          </tr></thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.id}>
                <th scope="row">{v.company_name}<div className="quote">{v.id}; {v.contact_name}, {v.contact_email ?? v.contact_phone}</div></th>
                <td>{v.services.map((s: any) => s.category).join(', ')}</td>
                <td>{v.service_areas.map((a: any) => a.area).join(', ')}</td>
                <td><ul>{v.services.flatMap((s: any) => s.pricing_items).map((p: any, i: number) => <li key={i}>{formatPricing(p)}</li>)}</ul></td>
                <td><ul>{v.credentials.map((c: any) => <li key={c.type}>{c.type}: {c.expires_on ?? 'not stated'} ({c.status})</li>)}</ul></td>
                <td>{v.approved_by}<div className="quote">{v.approved_at}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
