'use client';
import { useState } from 'react';
import '@/features/bug-report/bug-report.css';
import { supportsRecording, useDictation } from '@/features/bug-report/dictate';
import { extractSpoken, type Spoken } from './extract';

// REQ-1190: "Fill by voice" for a form with many fields (an offer or quote, a rental, an invoice). The person speaks, the words are
// turned into text, the plain-code extractor (extract.ts) finds the amount, dates, days, contact and booking numbers, and a review
// panel lists each find. Nothing is put in the form until the person presses "Fill the form"; the rest of the words go to the
// note. Where the browser cannot record, nothing is shown.
const row = (k: string, v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? null : <li key={k}><span className="muted">{k}</span> <b>{v}</b></li>);

export function VoiceFill({ onApply, testId = 'voice-fill' }: { onApply: (s: Spoken) => void; testId?: string }) {
  const [heard, setHeard] = useState<Spoken | null>(null);
  const dict = useDictation((t) => setHeard(extractSpoken(t)));
  if (typeof window !== 'undefined' && !supportsRecording()) return null;
  const finds = heard ? [row('Renter', heard.name), row('Phone', heard.phone), row('Email', heard.email), row('Pickup', heard.pickup?.replace('T', ' ')), row('Return', heard.ret?.replace('T', ' ')),
    row('Days', heard.days), row('Total', heard.amount === null ? null : `$${heard.amount.toFixed(2)}`), row('Booking', heard.bookings.join(', ')), row('Plate', heard.plates.join(', '))].filter(Boolean) : [];
  return (
    <div className="stack" data-testid={testId}>
      {dict.state === 'listening'
        ? <button type="button" className="btn btn--sm br-mic br-mic--on" onClick={dict.stop} aria-pressed="true" data-testid={`${testId}-stop`}>Stop and read it</button>
        : <button type="button" className="btn btn--sm br-mic" onClick={dict.start} disabled={dict.state === 'transcribing'} data-testid={`${testId}-start`}>{dict.state === 'transcribing' ? 'Turning your voice into text…' : 'Fill by voice'}</button>}
      {dict.state === 'listening' && <span className="small muted" role="status" aria-live="polite">{dict.interim ? `Hearing: ${dict.interim}` : 'Listening. Say who, which car, the dates and the price. Press Stop when done.'}</span>}
      {dict.note ? <span className="small err" role="alert">{dict.note}</span> : null}
      {heard ? (
        <div className="pt-card" role="region" aria-label="What was heard" data-testid={`${testId}-review`}>
          <p className="small"><b>Heard:</b> {heard.text}</p>
          {finds.length ? <ul className="small">{finds}</ul> : <p className="small muted">No fields found. The words can still go in the note.</p>}
          <div className="row">
            <button type="button" className="btn btn--sm" onClick={() => { onApply(heard); setHeard(null); }} data-testid={`${testId}-apply`}>Fill the form</button>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setHeard(null)} data-testid={`${testId}-discard`}>Discard</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
