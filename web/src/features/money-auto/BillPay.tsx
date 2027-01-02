'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { $, Badge, Card } from '@/features/admin/ui';
import { BILL_STATUS, billLimits, type BillPayView } from './model';
import { saveAuto } from './MoneyAuto';

// REQ-1554: our 407 ETR bill paid from the Airwallex wallet: the switch, its two limits, and the newest statement.
export function BillPay({ v }: { v: BillPayView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [item, setItem] = useState(v.item_cap_cents ? String(v.item_cap_cents / 100) : '');
  const [month, setMonth] = useState(v.month_cap_cents ? String(v.month_cap_cents / 100) : '');
  const act = async (bill: Record<string, unknown>) => {
    setBusy(true);
    const e = await saveAuto({ bill });
    setErr(e); setBusy(false);
    if (!e) router.refresh();
  };
  const b = v.bill;
  const failed = b?.checks.filter((c) => !c.ok) ?? [];
  const limits = billLimits(item, month);
  return (
    <Card title="407 bills from Airwallex" testId="bill-pay" aside={<Badge s={v.on ? 'paid' : 'pending'}>{v.on ? 'On' : 'Off'}</Badge>}>
      <p>{b ? <><strong>{b.amount_cents == null ? 'No amount' : $(b.amount_cents)}</strong>, statement of {b.statement_date}: {b.status ? BILL_STATUS[b.status] : v.on ? failed[0]?.label ?? 'Goes next' : 'not sent'}</> : 'No 407 statement on file.'}</p>
      {err ? <p className="small" role="alert">{err}</p> : null}
      {v.on ? (
        <div className="row">
          {b && !b.status && b.amount_cents && failed.length === 1 && failed[0]!.k === 'new'
            ? <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => { if (window.confirm(`Pay 407 ETR ${$(b.amount_cents!)} from the Airwallex wallet? Check first that it was not paid by hand.`)) void act({ act: 'allow', read: b.id, amount_cents: b.amount_cents }); }}>Pay this bill</button> : null}
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void act({ act: 'off' })}>Turn off</button>
          <span className="small muted">{$(v.item_cap_cents)} a bill, {$(v.month_cap_cents)} a month, account ending {v.account_last4}</span>
        </div>
      ) : b ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (limits) void act({ act: 'on', read: b.id, ...limits }); }}>
          <label className="label">Limit for one bill ($)<input className="input" inputMode="decimal" value={item} onChange={(e) => setItem(e.target.value)} /></label>
          <label className="label">Limit for a month ($)<input className="input" inputMode="decimal" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !limits}>Turn on for account ending {b.account_last4 ?? '?'}</button>
        </form>
      ) : null}
      {v.on && b && !b.status ? <details><summary>Every check</summary><ul>{b.checks.map((c) => <li key={c.k}>{c.ok ? '✓' : c.wait ? '…' : '✗'} {c.label}</li>)}</ul></details> : null}
    </Card>
  );
}
