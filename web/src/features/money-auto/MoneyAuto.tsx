'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { $, Badge, Tiles, t } from '@/features/admin/ui';
import { KIND, RAIL, type AutoRow, type Mode, type MoneyAutoView } from './model';

// REQ-1446: one switch, the items with what each one passed or failed, and the two limits.
const MODES: Array<[Mode, string, string]> = [['off', 'Off', 'Nothing is checked and nothing is sent'], ['report', 'Report only', 'Every item is checked, nothing is sent'], ['on', 'On', 'Items that pass every check are sent by themselves']];

export async function saveAuto(body: unknown): Promise<string> {
  const r = await fetch('/api/admin/money-auto', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { ok: boolean; message?: string } | null;
  return j?.ok ? '' : j?.message ?? 'The site did not answer. Try again.';
}

export function MoneyAuto({ v }: { v: MoneyAutoView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const act = async (body: unknown) => {
    setBusy(true);
    const e = await saveAuto(body);
    setErr(e); setBusy(false);
    if (!e) router.refresh();
  };
  const passing = v.items.filter((i) => i.passed).length;
  return (<>
    <div className="row" role="group" aria-label="Automatic money releases">
      {MODES.map(([m, label, title]) => (
        <button key={m} type="button" className={`btn btn--sm ${v.mode === m ? 'btn--primary' : 'btn--ghost'}`} aria-pressed={v.mode === m} disabled={busy} title={title}
          onClick={() => { if (m !== v.mode && (m !== 'on' || window.confirm('Send money by itself when every check passes? Card holds already waiting that pass are released at once.'))) void act({ mode: m }); }} data-testid={`money-auto-${m}`}>{label}</button>
      ))}
      {v.set_by ? <span className="small muted">{v.set_by}, {t(v.set_at)}</span> : null}
    </div>
    {err ? <p className="small" role="alert">{err}</p> : null}
    <Tiles items={[
      { k: v.mode === 'on' ? 'Passing' : 'Would go', v: passing }, { k: 'Held', v: v.items.length - passing },
      { k: 'Renter limit', v: $(v.renter_item_cap_cents), sub: `${$(v.renter_day_cap_cents)} a day` },
      { k: 'Payout limit', v: $(v.payout_item_cap_cents), sub: `${$(v.payout_day_cap_cents)} a day` },
    ]} />
    {v.items.length ? <ul className="list-plain">{v.items.map((i) => <OpenRow key={`${i.kind}-${i.id}`} i={i} busy={busy} onAllow={(reason) => void act({ allow: { kind: i.kind, id: i.id, reason } })} />)}</ul>
      : <p className="muted">{v.mode === 'off' ? 'Switched off. Choose Report only to see what would go.' : 'Nothing is waiting.'}</p>}
  </>);
}

function OpenRow({ i, busy, onAllow }: { i: AutoRow; busy: boolean; onAllow: (reason: string) => void }) {
  const failed = i.checks.filter((c) => !c.ok);
  const over = failed.some((c) => c.k === 'item_limit');
  return (
    <li>
      <details>
        <summary><strong>{KIND[i.kind]} {i.booking_number ?? i.payee ?? ''}</strong> {$(i.amount_cents)}{' '}
          <Badge s={i.passed ? 'paid' : 'pending'}>{i.outcome === 'sent' || i.outcome === 'done' ? 'Sent' : i.passed ? 'Passes' : 'Held'}</Badge>{' '}
          <span className="small muted">{failed[0]?.label ?? RAIL[i.rail] ?? i.rail}{failed.length > 1 ? `, and ${failed.length - 1} more` : ''}</span></summary>
        <ul>{i.checks.map((c) => <li key={c.k}>{c.ok ? '✓' : c.wait ? '…' : '✗'} {c.label}</li>)}</ul>
        {over ? <button type="button" className="btn btn--ghost btn--sm" disabled={busy} title="Let this one go over the one-item limit"
          onClick={() => { const why = window.prompt('Why may this one go over the limit?'); if (why) onAllow(why); }}>Allow over the limit</button> : null}
      </details>
    </li>
  );
}
