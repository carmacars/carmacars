'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { post } from './AgentsPanel';
import type { KnowledgeRow } from './model';

function useKnowledge() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (p: Record<string, unknown>) => {
    setBusy(true); setErr('');
    const r = await post({ action: 'knowledge', ...p });
    setBusy(false);
    if (r.ok) router.refresh(); else setErr(r.message ?? 'Could not save.');
    return r.ok;
  };
  return { busy, err, go };
}

/** REQ-1561: a line on or off; for two answers that disagree, the one that is right. */
export function KnowledgeChange({ row }: { row: KnowledgeRow }) {
  const { busy, err, go } = useKnowledge();
  const b = (to: 'on' | 'off', label: string, main = false) => <button type="button" className={`btn btn--sm${main ? '' : ' btn--ghost'}`} disabled={busy} onClick={() => void go({ do: to, id: row.id })} data-testid={`ag-known-${to}`}>{label}</button>;
  return (
    <div className="ag-actions">
      {row.status === 'waits' ? <>{b('on', 'Use the new answer', true)}{b('off', 'Keep the old answer')}</> : row.status === 'off' ? b('on', 'Use it again') : b('off', 'Take it away')}
      {err ? <span className="ag-warn" role="alert">{err}</span> : null}
    </div>
  );
}

export function KnowledgeAdd() {
  const { busy, err, go } = useKnowledge();
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, d = new FormData(form);
    if (await go({ do: 'add', topic: d.get('topic'), ask: d.get('ask'), answer: d.get('answer'), website: d.get('website') === 'on' })) form.reset();
  };
  return (
    <form className="ag-form" onSubmit={(e) => void save(e)}>
      <label className="field"><span>Topic</span><input className="input" name="topic" required minLength={3} maxLength={40} placeholder="Return" /></label>
      <label className="field"><span>What the customer asks</span><input className="input" name="ask" required minLength={8} maxLength={200} /></label>
      <label className="field"><span>What we answer</span><textarea className="input" name="answer" required minLength={12} maxLength={500} rows={3} /></label>
      <label className="check"><input type="checkbox" name="website" defaultChecked /> <span>The website may say it too</span></label>
      <div className="ag-actions"><button type="submit" className="btn btn--sm" disabled={busy}>Add</button>{err ? <span className="ag-warn" role="alert">{err}</span> : null}</div>
    </form>
  );
}
