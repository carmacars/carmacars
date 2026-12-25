'use client';
import { useEffect, useState } from 'react';
import { heatWords, type HeatReason } from './model';

/** 7556 (REQ-1337): one line on a lead: Live (on the site or in the chat now) or Hot, and why. The page itself is read again by the
 *  portal's live updates when a lead turns hot or cold (app.job_lead_hot); here only the minutes move, and not in a hidden tab. */
export function LeadHeat({ hot, live, reasons }: { hot: boolean; live: boolean; reasons: HeatReason[] }) {
  const [now, setNow] = useState<number>();
  const timed = reasons.some((r) => r.since);
  useEffect(() => {
    if (!timed) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()); }, 30_000);
    return () => clearInterval(t);
  }, [timed]);
  const words = heatWords({ hot, reasons }, now);
  if (!words) return null;
  return (
    <p className="small sl-heat" data-testid="lead-heat">
      {live ? <span className="badge badge--red" data-testid="lead-live"><span className="sl-heat__dot" aria-hidden="true" />Live</span> : hot && <span className="badge badge--outline" data-testid="lead-hot">Hot</span>}
      <span className={hot ? 'sl-heat__why' : 'muted'}>{words}</span>
    </p>
  );
}
