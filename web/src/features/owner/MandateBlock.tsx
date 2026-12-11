import type { DebitTerms } from './types';
import { mandateText, payeeRows } from './mandate.ts';

// The pre-authorized debit agreement an owner accepted, shown on Account > Banking (REQ-689: moved out of the card form).
export function MandateBlock({ kind, terms, id }: { kind: 'personal' | 'business'; terms: DebitTerms; id: string }) {
  return (
    <section className="ow-mandate" aria-labelledby={id} tabIndex={0} data-testid="pad-agreement">
      <h3 id={id}>Pre-authorized debit agreement ({kind})</h3>
      {mandateText(kind, terms).map((t, i) => <p key={i}>{t}</p>)}
      <dl className="ow-payee" data-testid="pad-payee">{payeeRows(terms).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  );
}
