'use client';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { bookSlot, cancelBooking } from '@/server/actions/careers';
import { fmtDay, fmtSlot, MANILA, torontoDay } from './model';
import { CAREER } from './token-words';
import type { BookingView } from '@/server/careers';

import { WhyDisabled } from '@/components/WhyDisabled';
// Pick an interview time (migration 0173): the open slots grouped by day, Toronto time (and Manila time for a remote role).
// One tap chooses, Confirm books; a booked call can be moved (pick another, Confirm) or cancelled. The database locks the slot.
export function BookingPicker({ token, v }: { token: string; v: BookingView }) {
  const router = useRouter();
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const days = useMemo(() => {
    const m = new Map<string, BookingView['slots']>();
    for (const s of v.slots) { const k = torontoDay(s.starts_at); m.set(k, [...(m.get(k) ?? []), s]); }
    return [...m.entries()];
  }, [v.slots]);
  const booked = v.booked;
  const both = (iso: string) => <>{fmtSlot(iso)}{v.remote && <span className="cr-alt"> {CAREER.inManila(fmtSlot(iso, MANILA))}</span>}</>;

  async function confirm() {
    if (!pick) return;
    setBusy(true); setMsg(null);
    const r = await bookSlot(token, pick);
    setBusy(false);
    if (!r.ok) { setMsg({ tone: 'error', text: r.message }); router.refresh(); return; }
    setMsg({ tone: 'ok', text: r.moved ? CAREER.moved : CAREER.booked });
    setPick(null);
    router.refresh();
  }
  async function cancel() {
    if (!confirmCancel()) return;
    setBusy(true); setMsg(null);
    const r = await cancelBooking(token);
    setBusy(false);
    setMsg(r.ok ? { tone: 'ok', text: CAREER.cancelled } : { tone: 'error', text: r.message });
    router.refresh();
  }

  if (!v.can_book && !booked) {
    return (<><h1 className="d2">{CAREER.hi(v.first_name)}</h1>
      <p data-testid="book-closed">{v.status === 'interviewed' || v.status === 'hired' || v.status === 'rejected' ? CAREER.callDone : CAREER.cannotBook}</p></>);
  }
  return (
    <div className="stack-lg" data-testid="booking">
      <h1 className="d2">{booked ? CAREER.yourCall(v.first_name) : CAREER.bookCall(v.first_name)}</h1>
      <p className="muted">{CAREER.bookLead(v.role_title, v.remote)}</p>
      {msg && <p className={`alert${msg.tone === 'error' ? ' alert--error' : ''}`} role={msg.tone === 'error' ? 'alert' : 'status'} data-testid="book-msg"><span>{msg.text}</span></p>}
      {booked && (
        <div className="cr-booked" data-testid="book-booked">
          <p className="d4">{both(booked.starts_at)}</p>
          <p>{booked.mode === 'video'
            ? (booked.meet_url ? <>{CAREER.videoCall} <a className="link" href={booked.meet_url} rel="noopener" target="_blank">{booked.meet_url}</a>. {CAREER.videoOpen}</> : CAREER.videoInEmail)
            : CAREER.phoneCall(v.phone_last)}</p>
          <p className="row"><button type="button" className="btn btn--ghost" disabled={busy} onClick={cancel} data-testid="book-cancel">{CAREER.cancelCall}</button></p>
          <p className="small muted">{CAREER.moveHint}</p>
        </div>
      )}
      {days.length === 0
        ? <p className="alert" role="status" data-testid="book-none"><span>{CAREER.noTimes}</span></p>
        : <div className="stack-lg">
            {/* order: times to pick, by date */ days.map(([day, slots]) => (
              <fieldset key={day} className="cr-day">
                <legend className="d4">{fmtDay(day)}</legend>
                <div className="cr-slots">
                  {/* order: times to pick, by date */ slots.map((s) => {
                    const mine = booked?.slot_id === s.id;
                    return (
                      <label key={s.id} className={`cr-slot${pick === s.id ? ' is-picked' : ''}${mine ? ' is-mine' : ''}`}>
                        <input type="radio" name="slot" value={s.id} checked={pick === s.id} disabled={mine} onChange={() => setPick(s.id)} data-testid="book-slot" />
                        <span>{fmtSlot(s.starts_at, undefined, false)}{v.remote && <span className="cr-alt">{fmtSlot(s.starts_at, MANILA, false)} {CAREER.manila}</span>}{mine && <span className="cr-alt">{CAREER.yourCallMark}</span>}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            <div className="cr-confirm">
              <><button type="button" className="btn btn--primary btn--lg" disabled={!pick || busy} onClick={confirm} data-testid="book-confirm" aria-describedby="why-bookingpicker-81">
                {busy ? CAREER.booking : pick ? `${booked ? CAREER.moveTo : CAREER.book} ${fmtSlot(v.slots.find((s) => s.id === pick)!.starts_at)}` : CAREER.chooseTime}
              </button><WhyDisabled id="why-bookingpicker-81" why={((!pick)) ? CAREER.pickFirst : null} /></>
            </div>
          </div>}
    </div>
  );
}
const confirmCancel = () => (typeof window === 'undefined' ? false : window.confirm(CAREER.cancelAsk));
