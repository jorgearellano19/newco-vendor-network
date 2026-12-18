import { useState } from 'react';
import type { Me } from '@newco/shared';
import { api, describeError, setToken } from '../api.js';

// Demo sessions only (spec §2). u-vendor-c is test-only and not offered here.
const USERS = [
  { id: 'u-vendor-a', label: 'Vendor A: Tide HVAC (vendor-001)' },
  { id: 'u-vendor-b', label: 'Vendor B: Marsh Garden (vendor-002)' },
  { id: 'u-vendor-d', label: 'Vendor D: Harbor Pipe, plumbing (vendor-004)' },
  { id: 'u-staff', label: 'Staff: office reviewer' },
];

export function Login({ onLogin }: { onLogin: (me: Me) => void }) {
  const [error, setError] = useState<string | null>(null);
  const login = async (userId: string) => {
    setError(null);
    try {
      const { token } = await api<{ token: string }>('POST', '/demo-login', { user_id: userId });
      setToken(token);
      onLogin(await api<Me>('GET', '/me'));
    } catch (e) { setError(describeError(e)); }
  };
  return (
    <main>
      <h1>NewCo Vendor Network: demo login</h1>
      <p>Fictional demo sessions. No passwords, no signup.</p>
      <ul>
        {USERS.map((u) => <li key={u.id}><button onClick={() => login(u.id)}>Log in as {u.label}</button></li>)}
      </ul>
      <div role="alert">{error}</div>
    </main>
  );
}
