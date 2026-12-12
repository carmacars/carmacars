'use client';
import { useRef } from 'react';
import { DEMOS } from './demo';
import './preview-as.css';

// REQ-1003: "Preview as" in the Admin menu: one tap into a demo account's portal (read only, the red banner's Exit comes
// back), or the public site as a visitor sees it. Plain forms to /api/view-as/demo: they work before the page's script.
export function PreviewAs() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="btn btn--quiet btn--sm hd-act" data-testid="preview-as" onClick={() => dialog.current?.showModal()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
        <span className="hd-lbl">Preview as</span>
      </button>
      <dialog className="modal pv" ref={dialog} aria-labelledby="pv-title" onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <div className="modal__head"><h2 className="d3" id="pv-title">Preview as</h2><button type="button" className="modal__close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button></div>
        <div className="modal__body">
          <p className="small muted">A demo account of each portal, read only. Exit on the red banner brings you back.</p>
          <div className="pv__grid">
            {DEMOS.map((d) => (
              <form key={d.key} method="post" action="/api/view-as/demo">
                <input type="hidden" name="demo" value={d.key} />
                <button type="submit" className="pv__tile" data-testid={`preview-${d.key}`}><b>{d.label}</b><span>{d.hint}</span></button>
              </form>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
