'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { $, Badge, Card } from '@/features/admin/ui';
import { billLimits, citySays, type CityPayView } from './model';
import { saveAuto } from './MoneyAuto';

// REQ-1552: city tickets paid by a mailed cheque: the switch, its two limits, and where each open ticket stands.
export function CityPay({ v }: { v: CityPayView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [item, setItem] = useState(v.item_cap_cents ? String(v.item_cap_cents / 100) : '');
  const [week, setWeek] = useState(v.week_cap_cents ? String(v.week_cap_cents / 100) : '');
  const act = async (city: Record<string, unknown>) => {
    setBusy(true);
    const e = await saveAuto({ city });
    setErr(e); setBusy(false);
    if (!e) router.refresh();
  };
  const limits = billLimits(item, week);
  return (
    <Card title="City tickets by mailed cheque" testId="city-pay" aside={<Badge s={v.on ? 'paid' : 'pending'}>{v.on ? 'On' : 'Off'}</Badge>}>
      {v.tickets.length ? <ul className="list-plain">{/* order: the nearest due date first */ v.tickets.map((x) => (
        <li key={x.id}><strong>{x.notice ?? 'No number'}</strong> {$(x.amount_cents)}, due {x.due_on ?? 'not read'}: {citySays(v, x)}{' '}
          {x.stuck ? <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => { if (window.confirm(`Did you look in PostGrid, and is there no cheque for ${x.notice ?? 'this ticket'}? A person then pays it.`)) void act({ act: 'no_cheque', ticket: x.id }); }}>No cheque</button> : null}</li>
      ))}</ul> : <p>No ticket is waiting.</p>}
      {err ? <p className="small" role="alert">{err}</p> : null}
      {v.on ? (
        <div className="row">
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void act({ act: 'off' })}>Turn off</button>
          <span className="small muted">{$(v.item_cap_cents)} a ticket, {$(v.week_cap_cents)} a week{v.bank_last4 ? `, bank account ending ${v.bank_last4}` : ''}</span>
        </div>
      ) : (
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (limits) void act({ act: 'on', item_cap_cents: limits.item_cap_cents, week_cap_cents: limits.month_cap_cents }); }}>
          <label className="label">Limit for one ticket ($)<input className="input" inputMode="decimal" value={item} onChange={(e) => setItem(e.target.value)} /></label>
          <label className="label">Limit for a week ($)<input className="input" inputMode="decimal" value={week} onChange={(e) => setWeek(e.target.value)} /></label>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !limits}>Turn on</button>
        </form>
      )}
    </Card>
  );
}
