'use client';
import { useSyncExternalStore } from 'react';
import { clock, longDate, torontoInstant } from '@/lib/dates';
import { money } from '@/lib/format';
import { rentalDays } from '@/lib/rental-days';
import { SENT } from './sent-copy';

// What the person asked for, kept in this tab by the wizard right after sending (nothing is read
// back from the database: requests are private). The request number is in the address.
type Last = { number: string; car: string; from: string; to: string; tf: string; tt: string; deliver: boolean; total: number | null; deposit: number | null; days: number | null; email: string; first: string; coverage: string };

export function useLast(number: string) {
  const raw = useSyncExternalStore(() => () => {}, () => { try { return sessionStorage.getItem('cc.lastRequest'); } catch { return null; } }, () => undefined);
  if (raw === undefined) return undefined;
  try { const v = JSON.parse(raw ?? 'null') as Last | null; return v && v.number === number ? v : null; } catch { return null; }
}

export function ConfName({ number }: { number: string }) { const r = useLast(number); return <>{r?.first ? `, ${r.first}` : ''}</>; }
export function ConfEmail({ number }: { number: string }) { const r = useLast(number); return r?.email ? <> to <b>{r.email}</b></> : null; }
export function ConfCoverage({ number }: { number: string }) {
  const r = useLast(number);
  if (!r) return null;
  return <>{SENT.coverageOption[r.coverage] ?? null}</>;
}
/** REQ-1442: the sent page says other things to an insurance replacement, which has no price. */
export function ConfByInsurer({ number, insurer, other }: { number: string; insurer: React.ReactNode; other: React.ReactNode }) {
  return <>{useLast(number)?.coverage === '5' ? insurer : other}</>;
}
export function ConfRows({ number, depWhen }: { number: string; depWhen: string }) {
  const r = useLast(number);
  if (r === undefined) return null;
  if (!r) return <p className="alert"><span className="alert__title">{SENT.withUs}</span><span>{SENT.withUsBody}</span></p>;
  const rows: [string, string][] = [
    [SENT.rows.car, r.car], [SENT.rows.pickup, `${longDate(r.from)}, ${clock(r.tf)}${r.deliver ? SENT.rows.delivered : ''}`], [SENT.rows.ret, `${longDate(r.to)}, ${clock(r.tt)}`],
    ...(r.days ? [[SENT.rows.length, rentalDays(r.days, torontoInstant(r.from, r.tf), torontoInstant(r.to, r.tt))] as [string, string]] : []),
    ...(r.total !== null ? [[SENT.rows.total, `${money(r.total, { cents: true })}${SENT.rows.totalNote}`] as [string, string]] : []),
    ...(r.deposit !== null ? [[SENT.rows.deposit(depWhen), money(r.deposit)] as [string, string]] : [])
  ];
  return <div className="stack"><h2 className="d4">{SENT.asked}</h2><table className="spec"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table></div>;
}

/** r50 (3900): Book instantly was chosen but the car could not be booked at once: it came to us as a request (?instant=no). */
export function ConfInstantNo() {
  const no = useSyncExternalStore(() => () => {}, () => { try { return new URLSearchParams(window.location.search).get('instant') === 'no'; } catch { return false; } }, () => false);
  if (!no) return null;
  return <p className="alert alert--info" data-testid="sent-instant-no"><span className="alert__title">{SENT.instantNo}</span><span>{SENT.instantNoBody}</span></p>;
}
