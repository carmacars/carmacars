'use client';
import { newestFirst } from '@/lib/sort';
import { useState, useTransition } from 'react';
import { useTool } from '@/features/admin/MoreMenu';
import { useRouter } from 'next/navigation';
import { staffDo } from '@/server/actions/staff-tools';
import { boxesSavedText, type BoxesSaved } from './boxes-saved';

import { WhyDisabled } from '@/components/WhyDisabled';
export function BlindSpotBoxesForm({ booking, boxes, log = [], refresh }: { booking: string; boxes: Array<{ box: string; label: string; value: string; typed: boolean; original?: string | null }>; log?: Array<{ box: string; from: string | null; to: string | null; by: string | null; at: string }>; refresh: string[] }) {
  const router = useRouter();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(boxes.map((b) => [b.box, b.value])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const tool = useTool('blindspot');
  const Wrap = (tool ? 'div' : 'details') as 'div';
  const changed = boxes.filter((b) => (v[b.box] ?? '') !== b.value);
  const save = () => start(async () => {
    const r = await staffDo<BoxesSaved>('blindspot_boxes_save', { booking, boxes: Object.fromEntries(changed.map((b) => [b.box, v[b.box] ?? ''])), originals: Object.fromEntries(changed.filter((b) => !b.typed).map((b) => [b.box, b.value])) }, refresh);
    setMsg(r.ok ? boxesSavedText(r.data, (box) => boxes.find((b) => b.box === box)?.label ?? box) : { ok: false, text: r.message });
    if (r.ok) router.refresh();
  });
  return (
    <Wrap className="stack" data-testid="blindspot-boxes">
      {tool ? <p className="pt-kicker">Type into the Blind Spot agreement</p> : <summary className="link">Type into the Blind Spot agreement</summary>}
      <p className="small muted">Each box as the form prints it; a saved value is drawn in place of the booking&apos;s; a charge rate also changes the booking. Empty a typed box to go back.</p>
      <div className="adm-fields">
        {boxes.map((b) => (
          <div className="field adm-field" key={b.box}>
            <label className="label" htmlFor={`bsb-${b.box}`}>{b.label}{b.typed ? ' (typed)' : ''}</label>
            <input className="input" id={`bsb-${b.box}`} maxLength={200} value={v[b.box] ?? ''} onChange={(e) => setV((s) => ({ ...s, [b.box]: e.target.value }))} data-testid={`bsb-${b.box}`} />
            {b.typed && b.original != null ? <p className="small muted" data-testid={`bsb-orig-${b.box}`}>Original: {b.original || 'empty'}</p> : null}
          </div>
        ))}
      </div>
      {log.length > 0 && <details data-testid="bsb-log"><summary className="link small">Edit log ({log.length})</summary>
        <ul className="adm-list">{newestFirst(log, 'at').map((l, k) => <li key={k}><span>{boxes.find((b) => b.box === l.box)?.label ?? l.box}: {l.from ?? 'not typed'} to {l.to ?? 'cleared'}</span><span className="small muted">{l.by ?? ''} {new Date(l.at).toLocaleString('en-CA', { timeZone: 'America/Toronto' })}</span></li>)}</ul></details>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <div className="row">
        <><button className="btn btn--primary btn--sm" type="button" disabled={pending || !changed.length} onClick={save} data-testid="bsb-save" aria-describedby="why-blindspotboxesform-34">{pending ? 'Saving' : 'Save the corrections'}</button><WhyDisabled id="why-blindspotboxesform-34" why={((!changed.length)) ? 'Correct at least one box first' : null} /></>
        <a className="btn btn--ghost btn--sm" href={`/api/staff/blindspot/${booking}`} target="_blank" rel="noreferrer" data-testid="bsb-preview">Preview the filled form</a>
        {tool && <button className="btn btn--quiet btn--sm" type="button" onClick={() => tool.hide()}>Close</button>}
      </div>
    </Wrap>
  );
}
