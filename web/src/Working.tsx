import { useEffect, useState } from 'react';

/** Loading banner for an AI extraction request; counts seconds so a 15-20 s live model run is visibly alive.
 *  The counter is hidden from screen readers so the live region is announced once, not every second. */
export function Working({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <p className="banner working" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span><strong>{label}</strong> <span aria-hidden="true">{seconds} s.</span> A live model run usually takes 15-20 s (timeout 90 s); fixture output is instant.</span>
    </p>
  );
}
