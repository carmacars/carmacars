'use client';
import { useRef, useState } from 'react';
import '@/features/bug-report/bug-report.css';
import { supportsRecording, useDictation } from '@/features/bug-report/dictate';
import { extractSpoken, spokenFinds, type Spoken } from './extract';
import { invoiceFinds, spokenInvoice, type SpokenInvoice } from './extract-forms';

// REQ-1190: "Fill by voice" for a form with many fields (an offer or quote, a rental, an invoice). The person speaks, the words are
// turned into text, the plain-code extractor (extract.ts) finds the amount, dates, days, contact and booking numbers, and a review
// panel lists each find. Nothing is put in the form until the person presses "Fill the form"; the rest of the words go to the
// note. Where the browser cannot record, nothing is shown.

// read and finds: what the words are read as (default: a quote; extract-forms.ts has notices, invoices and expenses).
type Read<T> = { read: (t: string) => T; finds: (h: T) => Array<[string, string]>; say: string };
const QUOTE: Read<Spoken> = { read: (t) => extractSpoken(t), finds: spokenFinds, say: 'Say who, which car, the dates and the price.' };

/** The three invoice builders (general, owner, partner). */
export const INVOICE_VOICE: Read<SpokenInvoice> = { read: (t) => spokenInvoice(t), finds: invoiceFinds, say: 'Say who it is for, each line with its price, and the due date.' };

export function VoiceFill({ onApply, testId }: { onApply: (s: Spoken) => void; testId?: string }) {
  return <VoiceFillAs as={QUOTE} onApply={onApply} testId={testId} />;
}

export function VoiceFillAs<T extends { text: string }>({ as, onApply, testId = 'voice-fill' }: { as: Read<T>; onApply: (s: T) => void; testId?: string }) {
  const [heard, setHeard] = useState<T | null>(null);
  // the browser gives the words in pieces, one after each pause: all the pieces of one recording are read together
  const said = useRef('');
  const dict = useDictation((t) => { said.current = `${said.current} ${t}`.trim(); setHeard(as.read(said.current)); });
  const begin = () => { said.current = ''; setHeard(null); void dict.start(); };
  if (typeof window !== 'undefined' && !supportsRecording()) return null;
  const finds = heard ? as.finds(heard).map(([k, v]) => <li key={k}><span className="muted">{k}</span> <b>{v}</b></li>) : [];
  return (
    <div className="stack" data-testid={testId}>
      {dict.state === 'listening'
        ? <button type="button" className="btn btn--sm br-mic br-mic--on" onClick={dict.stop} aria-pressed="true" data-testid={`${testId}-stop`}>Stop and read it</button>
        : <button type="button" className="btn btn--sm br-mic" onClick={begin} disabled={dict.state === 'transcribing'} data-testid={`${testId}-start`}>{dict.state === 'transcribing' ? 'Turning your voice into text…' : 'Fill by voice'}</button>}
      {dict.state === 'listening' && <span className="small muted" role="status" aria-live="polite">{dict.interim ? `Hearing: ${dict.interim}` : `Listening. ${as.say} Press Stop when done.`}</span>}
      {dict.note ? <span className="small err" role="alert">{dict.note}</span> : null}
      {heard && dict.state === 'idle' ? (
        <div className="pt-card" role="region" aria-label="What was heard" data-testid={`${testId}-review`}>
          <p className="small"><b>Heard:</b> {heard.text}</p>
          {finds.length ? <ul className="small">{finds}</ul> : <p className="small muted">No fields found. Discard it and say it again, or type it.</p>}
          <div className="row">
            <button type="button" className="btn btn--sm" onClick={() => { onApply(heard); setHeard(null); }} data-testid={`${testId}-apply`}>Fill the form</button>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setHeard(null)} data-testid={`${testId}-discard`}>Discard</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
