import { newestFirst } from '@/ui/clients/common/rules';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Button, Card, Check, Field, H2, Small } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import type { ClientComp } from '../types';
import { useCarList } from '../common/car-filter';
import { DateTime, Go, Pick } from './parts';
import { DEPOSIT_WORDS, depositChoices, moneyLine, pastDue, type EndedRow } from '../../../../../../web/src/features/past-trips/ended.ts';
import { instantOfTorontoInput } from './pure/format';

// Close ended trips (web/src/features/past-trips/EndedTrips.tsx): tick trips past their return, mark them returned on
// time, late at a time, or a no-show, choose the deposit decision, and Close. Nothing is released by itself: the decision
// waits for an Admin to press Release.
type P = { rows: EndedRow[]; base: '/admin' | '/staff'; admin: boolean; canNoShow: boolean };

export const EndedTrips: ClientComp<P> = ({ p, ctx }) => {
  const { rows, base, admin, canNoShow } = p;
  const act = usePortalAct();
  const [sel, setSel] = useState<string[]>([]);
  const [mark, setMark] = useState<'on_time' | 'late' | 'no_show'>('on_time');
  const [at, setAt] = useState('');
  const [dep, setDep] = useState<'' | 'full' | 'balance' | 'late_fee'>('balance');
  const [waive, setWaive] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState(false);
  const { bar, rows: open, chosen } = useCarList(useMemo(() => rows.filter((r) => !r.decision), [rows])); // REQ-1356: a tick counts only while its trip is on screen
  const waiting = rows.filter((r) => r.decision);
  const picked = useMemo(() => open.filter((r) => sel.includes(r.booking_id)), [open, sel]);
  const all = picked.length === open.length && open.length > 0;
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const close = async () => {
    setPending(true); setMsg('');
    const r = await act<{ closed: number; failed: Array<{ booking: string; problem: string }> }>('ops', 'ended_trips_close_many', {
      bookings: picked.map((x) => x.booking_id), mark, deposit: dep || null, return_at: mark === 'late' && at ? instantOfTorontoInput(at) : null, deposit_waiver_reason: admin && waive ? waive : null });
    setPending(false);
    if (!r.ok) { setMsg(r.message ?? 'Not closed.'); return; }
    setMsg(`${r.data.closed} closed.${r.data.failed.length ? ` Not closed: ${r.data.failed.map((f) => `${f.booking} (${f.problem.replace(/^.*?ERROR:\s*/, '')})`).join('; ')}` : ''}`);
    setSel([]);
    ctx.reload();
  };
  const release = async (id: string, now: boolean) => {
    setPending(true);
    const r = await act('ops', 'trip_close_release', { booking: id, release_now: now });
    setPending(false);
    setMsg(r.ok ? 'Released: the deposit is settled.' : r.message ?? 'Not released.');
    ctx.reload();
  };
  const why = !picked.length ? 'Pick at least one trip first' : mark === 'late' && !at ? 'Enter when it came back first' : null;
  const time = (iso: string) => new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <View testID="ended-trips">
      <Card>
        <H2 style={{ marginTop: 0 }}>Trips ended and not closed ({open.length})</H2>
        <Small>A trip never checked out or in is closed at its booked times (or the time it came back). The renter gets no email for a back-dated close.</Small>
        {open.length > 0 ? <View style={{ marginTop: space.md }}>
          <Pick label="Mark them" value={mark} onChange={(v) => setMark(v as typeof mark)} testID="ended-mark"
            options={[['on_time', 'Returned on time'], ['late', 'Returned late, at'], ...(canNoShow ? [['no_show', 'No-show (never picked up)'] as [string, string]] : [])]} />
          {mark === 'late' ? <DateTime label="Came back at" value={at} onChange={setAt} /> : null}
          {mark !== 'no_show' ? <Pick label="Deposit" value={dep} onChange={(v) => setDep(v as typeof dep)} options={depositChoices()} testID="ended-deposit" /> : null}
          {admin && mark !== 'no_show' ? <Field label="Admin: deposit not taken, waive it because" value={waive} onChangeText={setWaive} maxLength={300} testID="ended-waive" /> : null}
          <Button label={pending ? 'Closing' : picked.length ? `Close ${picked.length} ticked` : 'Close the ticked trips'} busy={pending} disabled={!!why} hint={why ?? undefined} onPress={() => void close()} testID="ended-close" />
          {why ? <Small>{why}</Small> : null}
        </View> : null}
        {msg ? <Text accessibilityLiveRegion="polite" testID="ended-msg" style={[type.body, { marginTop: space.sm }]}>{msg}</Text> : null}
        {bar}
        {open.length === 0 ? <Small style={{ marginTop: space.sm }}>{chosen ? 'No ended trip for these cars.' : 'Every ended trip is closed.'}</Small> : (
          <View testID="ended-table" style={{ marginTop: space.md }}>
            <Check label="Tick every trip" on={all} onChange={() => setSel(all ? [] : open.map((r) => r.booking_id))} />
            {newestFirst(open, 'return_at').map((r) => (
              <View key={r.booking_id} style={{ borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.sm, marginTop: space.sm }}>
                <Check label={r.vehicle} say={`Tick ${r.booking_number}, ${r.vehicle}`} on={sel.includes(r.booking_id)} onChange={() => toggle(r.booking_id)} testID={`ended-tick-${r.booking_number}`} />
                {/* the trip's lines stand under its car's name, past the tick box */}
                <View style={{ marginLeft: 38 }}>
                  <Small>{[r.renter, r.plate, r.status === 'confirmed' ? 'Pickup not recorded' : r.status === 'on_rent' ? 'On rent' : 'Returned, not closed'].filter(Boolean).join(' · ')}</Small>
                  <Small>Return due {time(r.return_at)} · <Text style={{ color: color.red, fontFamily: font.semi }}>{pastDue(r.hours_past)} ago</Text></Small>
                  <Small>{moneyLine(r.money)}</Small>
                  <Go label={`Open ${r.booking_number}`} href={`${base}/bookings/${encodeURIComponent(r.booking_number)}`} ctx={ctx} />
                </View>
              </View>))}
          </View>)}
      </Card>
      <Card>
        <H2 style={{ marginTop: 0 }}>Deposit decisions waiting for an Admin ({waiting.length})</H2>
        {waiting.length === 0 ? <Small>None.</Small> : waiting.map((r) => (
          <View key={r.booking_id} testID={`ended-decision-${r.booking_number}`} style={{ marginBottom: space.md }}>
            <Text style={type.body}><Text style={{ fontFamily: font.semi, color: color.ink }}>{r.booking_number}</Text>: {DEPOSIT_WORDS[r.decision!.decision]} ({moneyLine(r.money)}), chosen by {r.decision!.by ?? 'staff'}</Text>
            {admin ? <View style={{ marginTop: space.sm }}>
              <Button label="Release" disabled={pending} onPress={() => void release(r.booking_id, false)} testID={`ended-release-${r.booking_number}`} />
              <Button label="Release now (tolls window)" variant="outline" disabled={pending} onPress={() => void release(r.booking_id, true)} />
            </View> : <Small>An Admin presses Release.</Small>}
          </View>))}
      </Card>
    </View>
  );
};
