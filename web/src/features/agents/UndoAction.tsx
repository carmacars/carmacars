'use client';
import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { t } from '@/features/admin/ui';
import { changeLines, type Changes } from './activity';
import { post } from './AgentsPanel';

// REQ-1341 (7560): one agent action put back. The button asks the database what would change (it runs and rolls back), shows it, and
// the second press does it. A refusal is the database's sentence.
export function UndoAction({ call, what }: { call: number; what: string }) {
  const router = useRouter();
  const id = useId();
  const dlg = useRef<HTMLDialogElement>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (confirm: boolean) => {
    setBusy(true); setErr('');
    const r = await post({ action: confirm ? 'undo_action' : 'undo_preview', call }) as { ok: boolean; message?: string; changes?: Changes };
    setBusy(false);
    if (!r.ok) return setErr(r.message ?? 'Could not undo it.');
    if (confirm) { dlg.current?.close(); router.refresh(); return; }
    setLines(changeLines(r.changes, t));
    dlg.current?.showModal();
  };
  return (
    <div className="ag-actions">
      <button type="button" className="btn btn--ghost btn--sm" disabled={busy} title="See what changes, then undo" onClick={() => void run(false)} data-testid="ag-act-undo">Undo</button>
      {err ? <span className="ag-warn" role="alert">{err}</span> : null}
      <dialog ref={dlg} className="adm-dialog" aria-labelledby={id} data-testid="ag-act-dialog">
        <h2 className="d4" id={id}>Undo: {what}</h2>
        {lines.map((x) => <p key={x} className="ag-text">{x}</p>)}
        {err ? <p className="ag-warn" role="alert">{err}</p> : null}
        <div className="row">
          <button type="button" className="btn btn--primary btn--sm" disabled={busy} title="Put it back" onClick={() => void run(true)} data-testid="ag-act-confirm">Undo it</button>
          <button type="button" className="btn btn--ghost btn--sm" title="Leave it as it is" onClick={() => dlg.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </div>
  );
}
