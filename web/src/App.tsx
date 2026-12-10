import { useEffect, useState } from 'react';
import type { Me } from '@newco/shared';
import { api, getToken, setToken } from './api.js';
import { Login } from './screens/Login.js';
import { Intake } from './screens/Intake.js';
import { Review } from './screens/Review.js';
import { Approved } from './screens/Approved.js';

type Screen = 'intake' | 'review' | 'approved';

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [screen, setScreen] = useState<Screen>('intake');
  const [reviewVendor, setReviewVendor] = useState<string | null>(null);

  useEffect(() => {
    if (getToken()) api<Me>('GET', '/me').then(setMe).catch(() => setToken(null));
  }, []);

  if (!me) return <Login onLogin={setMe} />;

  const screens: [Screen, string][] = me.role === 'staff'
    ? [['intake', 'Intake'], ['review', 'Review'], ['approved', 'Approved vendors']]
    : [['intake', 'Intake']];
  const openReview = (vendorId: string) => { setReviewVendor(vendorId); setScreen('review'); };

  return (
    <>
      <header>
        <h1>NewCo Vendor Network <small>(demo, synthetic data)</small></h1>
        <nav aria-label="Main">
          <ul>
            {screens.map(([id, label]) => (
              <li key={id}><button aria-current={screen === id ? 'page' : undefined} onClick={() => setScreen(id)}>{label}</button></li>
            ))}
          </ul>
        </nav>
        <span>Signed in as <strong>{me.name}</strong> ({me.role})</span>
        <button onClick={() => { setToken(null); setMe(null); setScreen('intake'); }}>Log out</button>
      </header>
      <main>
        {screen === 'intake' && <Intake me={me} onOpenReview={me.role === 'staff' ? openReview : undefined} />}
        {screen === 'review' && me.role === 'staff' && <Review vendorId={reviewVendor} onVendorChange={setReviewVendor} />}
        {screen === 'approved' && me.role === 'staff' && <Approved />}
      </main>
    </>
  );
}
