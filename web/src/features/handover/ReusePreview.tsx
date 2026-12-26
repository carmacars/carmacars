'use client';
import { WhyDisabled } from '@/components/WhyDisabled';
// REQ-684: look at the photos before they are reused. Each thumbnail is the real file (served to staff by the reuse route), and
// a photo that cannot be found says so. Nothing is copied until "Use these photos".
export interface PreviewItem { i: number; ok: boolean; label: string }
export function ReusePreview({ items, thumb, from, readings, note, busy, onUse, onCancel, testId, useLabel = 'Use these photos', cancelLabel = 'Do not use' }: {
  items: PreviewItem[]; thumb: (i: number) => string; from: string; readings: string; note?: string; busy: boolean; onUse: () => void; onCancel: () => void; testId: string; useLabel?: string; cancelLabel?: string;
}) {
  const usable = items.filter((x) => x.ok).length;
  return (
    <div className="stack ho-reuse-preview" role="group" aria-label="Photos to reuse" data-testid={testId}>
      <p className="small"><b>{usable} of {items.length} photos can be reused</b> from {from}. {readings}</p>
      <ul className="ho-reuse-preview__grid">
        {items.map((x) => (
          <li key={x.i} data-testid={`${testId}-item`} data-ok={x.ok ? '1' : '0'}>
            {x.ok
              // eslint-disable-next-line @next/next/no-img-element -- a private photo of this booking, shown at thumbnail size
              ? <img src={thumb(x.i)} alt={x.label} loading="lazy" width={96} height={72} className="ho-reuse-preview__img" />
              : <span className="small adm-late ho-reuse-preview__img">File not found</span>}
            <span className="small ho-reuse-preview__label">{x.label}</span>
          </li>))}
      </ul>
      {note && <p className="small muted">{note}</p>}
      <div className="row">
        <button className="btn btn--primary btn--sm" type="button" onClick={onUse} aria-describedby="reuse-why" disabled={busy || !usable} data-testid={`${testId}-use`}>{busy ? 'Copying the photos' : useLabel}</button><WhyDisabled id="reuse-why" why={!busy && !usable && 'None of the photos can be found.'} />
        <button className="btn btn--ghost btn--sm" type="button" onClick={onCancel} disabled={busy} data-testid={`${testId}-cancel`}>{cancelLabel}</button>
      </div>
    </div>);
}
