// Tiny fetch wrapper. Token lives in sessionStorage (demo sessions only, no passwords).
const KEY = 'nvn-token';
export const getToken = () => sessionStorage.getItem(KEY);
export const setToken = (t: string | null) => (t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY));

export class ApiError extends Error {
  constructor(public status: number, public body: any) {
    super(body?.error ?? `HTTP ${status}`);
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** Human-readable error text for banners. */
export function describeError(e: unknown): string {
  if (e instanceof ApiError) {
    const b = e.body ?? {};
    if (b.error === 'reason_required') return `A reason is required for changed values: ${b.fields.join(', ')}`;
    if (b.error === 'correction_quote_not_in_packet') return `Correction quote not found verbatim in the packet: ${b.fields.join(', ')}`;
    if (b.issues) return `Invalid input: ${b.issues.map((i: any) => `${i.path.join('.')}: ${i.message}`).join('; ')}`;
    if (b.problems) return `Invalid input: ${b.problems.join('; ')}`;
    if (e.status === 401) return 'Session expired. Please log in again.';
    if (e.status === 403) return 'You are not allowed to do this.';
    return `${e.status}: ${b.error ?? 'request failed'}`;
  }
  return e instanceof Error ? e.message : String(e);
}
