'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Card, t } from '@/features/admin/ui';
import { STATE_LABEL, STATE_TONE, channelState, type ChannelRow } from './model';

// REQ-1173: every reply channel on one page: on and connected, last message in, last automatic reply, who answered this week,
// who is still waiting, and the daily live check (Run it now).
export function ReplyChannels({ rows }: { rows: ChannelRow[] }) {
  const router = useRouter();
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setSay('Testing every channel...');
    const r = await fetch('/api/admin/reply-probe', { method: 'POST' }).then((x) => x.json() as Promise<{ ok: boolean; message?: string }>).catch(() => null);
    setBusy(false); setSay(r?.ok ? 'Done.' : r?.message ?? 'The site did not answer. Try again.');
    router.refresh();
  };
  return (
    <Card title="Reply channels" testId="rc">
      <div className="row"><button type="button" className="btn btn--sm" disabled={busy} title="Test the answer path of every channel now" onClick={() => void run()} data-testid="rc-run">Run the live check</button>{say ? <span className="small" role="status">{say}</span> : null}</div>
      <ul className="rc-list">{/* order: the channels, a fixed order */ rows.map((c) => { const st = channelState(c); return (
        <li key={c.channel} className="rc-row" data-testid="rc-row" data-channel={c.channel} data-state={st}>
          <div className="rc-row__head"><strong>{c.label}</strong><Badge s={STATE_TONE[st]}>{STATE_LABEL[st]}</Badge>{c.unanswered > 0 ? <span className="ag-warn">{c.unanswered} waiting over 10 minutes</span> : null}</div>
          {c.missing && c.on ? <div className="ag-warn">Missing: {c.missing}</div> : null}
          <div className="ag-note">Last in {c.last_in ? t(c.last_in) : 'never'} · last automatic reply {c.last_reply ? t(c.last_reply) : 'never'}</div>
          <div className="ag-note">This week: {c.code_7d} by code, {c.assistant_7d} by the assistant, {c.person_7d} sent to a person</div>
          {c.probe ? <div className="ag-note">Live check {t(c.probe.at)}: {c.probe.ok ? `answered by ${c.probe.by === 'code' ? 'code' : 'the assistant'} in ${c.probe.ms ?? 0} ms` : c.probe.note ?? 'no answer'}</div> : <div className="ag-note">No live check yet.</div>}
        </li>); })}</ul>
    </Card>
  );
}
