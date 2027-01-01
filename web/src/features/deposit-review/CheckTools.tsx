'use client';
import { useState } from 'react';
import Link from '@/components/Link';

// REQ-617 (5630): what Finance needs open for the tolls and tickets check, in one place: the company RIN with Copy, the 407
// ETR account (statements download there) and the upload of a statement or a screenshot (read, then matched to the
// booking by plate, date and time), and one button per city or region's ticket page. Used on the sweep and on one
// booking's deposit review.
export function CheckTools({ rin, tollUrl, places, readHref, settingsHref }: {
  rin: string | null | undefined; tollUrl: string; places: Array<{ key: string; name: string; url: string }>; /** null for a colleague who does not read statements: Finance and Admins do */ readHref: string | null; settingsHref: string | null;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack" data-testid="check-tools">
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'center' }}>
        <span className="small">Our RIN:</span>
        {rin ? <>
          <code data-testid="check-rin">{rin}</code>
          <button type="button" className="btn btn--ghost btn--sm" data-testid="check-rin-copy"
            onClick={() => { void navigator.clipboard?.writeText(rin).then(() => setCopied(true)).catch(() => setCopied(false)); }}>{copied ? 'Copied' : 'Copy RIN'}</button>
        </> : <span className="small muted" data-testid="check-rin-missing">Not set yet.{settingsHref ? <> Add it in <Link prefetch={false} className="link" href={settingsHref}>Program settings</Link> (company RIN).</> : ' Ask an Admin to add it in Program settings.'}</span>}
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        <a className="btn btn--primary btn--sm" href={tollUrl} target="_blank" rel="noreferrer" data-testid="check-407">Open the 407 ETR account</a>
        {readHref && <Link prefetch={false} className="btn btn--ghost btn--sm" href={readHref} data-testid="check-upload">Upload a statement or screenshot</Link>}
      </div>
      <p className="xs muted">{readHref ? 'In the 407 account, download the statement (PDF or CSV) and upload it here. For a ticket, take a screenshot of what the city shows and upload it.' : 'Finance uploads the statements and screenshots.'}</p>
      {places.length > 0 && <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }} data-testid="check-places">
        {places.map((p) => <a key={p.key} className="btn btn--ghost btn--sm" href={p.url} target="_blank" rel="noreferrer" data-testid={`check-place-${p.key}`}>{p.name}</a>)}
      </div>}
    </div>
  );
}
