'use client';
import { useEffect, useState } from 'react';
import './book-choice.css';

// REQ-711 (owner, Dec 1): "a clear pop-up that shows up when people are looking at the pricing on the request pages that
// tells them to call us for assistance ... but that should only pop up if they're stuck on a page for too long".
// A visitor who stays on a pricing step this long without moving on gets one calm note. Once closed it stays closed.
export const STUCK_AFTER_MS = 90_000;

export function StuckHelp({ active, stepKey, phone }: { active: boolean; stepKey: number; phone: { tel: string; display: string } | null }) {
  const [shownFor, setShownFor] = useState<number | null>(null);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (!active || closed || !phone) return;
    const t = setTimeout(() => setShownFor(stepKey), STUCK_AFTER_MS);
    return () => clearTimeout(t);
  }, [active, closed, stepKey, phone]);
  if (!active || shownFor !== stepKey || closed || !phone) return null;
  return (
    <div className="stuck-help" role="dialog" aria-modal="false" aria-labelledby="stuck-help-t" data-testid="stuck-help">
      <p className="stuck-help__t" id="stuck-help-t"><b>Stuck on the price or a step?</b></p>
      <p className="small">Call us and we help you through the request. It takes a few minutes, and we can answer anything about the price.</p>
      <p className="row">
        <a className="btn btn--primary btn--sm" href={`tel:${phone.tel}`} data-testid="stuck-help-call">Call {phone.display}</a>
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setClosed(true)} data-testid="stuck-help-close">No thanks, I am fine</button>
      </p>
    </div>
  );
}
