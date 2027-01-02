// Mirrors features/meetings/MeetingsDesk.tsx (and SlotPicker.tsx): book a meeting, the meetings ahead, the person's weekly hours.
import { InnerScroll } from '@/ui/modal';
import { newestFirst } from '@/ui/clients/common/rules';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, Check, Chip, Field, H3, Line, Notice, Row, Small, Wrap } from '@/ui/kit';

import { WhenField } from '@/ui/inputs';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, Disclosure, Label, MsgLine, useBusy, usePeopleFn, type Msg } from './bits';
import { LENGTHS, WEEKDAYS, extraBlocks, groupSlots, hoursRows, span, type Meeting, type MeetingsPage } from './rules';

type Ctx = { open: (h: string) => void };

function SlotPicker({ slots, value, onPick, testId }: { slots: string[]; value: string; onPick: (iso: string) => void; testId: string }) {
  const days = useMemo(() => groupSlots(slots), [slots]);
  const [day, setDay] = useState(0);
  if (!days.length) return <View testID={`${testId}-none`}><Small>No available time in the next days. Try a shorter meeting or fewer people.</Small></View>;
  const i = Math.min(day, days.length - 1);
  const d = days[i]!;
  return (
    <View testID={testId}>
      <Choice label="Day" value={i} testID={`${testId}-day`} onChange={setDay} options={days.map((g, k) => ({ v: k, l: `${g.label} (${g.times.length} open)` }))} />
      <Wrap>{d.times.map((t) => <Chip key={t.iso} label={t.label} on={value === t.iso} onPress={() => onPick(t.iso)} />)}</Wrap>
    </View>
  );
}

function BookForm({ v, lead, onDone }: { v: MeetingsPage; lead: { id: string; name: string } | null; onDone: (m: Msg) => void }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'video' | 'phone'>('video');
  const [minutes, setMinutes] = useState(v.minutes);
  const [people, setPeople] = useState<string[]>([]);
  const [find, setFind] = useState('');
  const [slots, setSlots] = useState<string[] | null>(null);
  const [at, setAt] = useState('');
  const [manualDay, setManualDay] = useState('');
  const [manualTime, setManualTime] = useState('');
  const [outside, setOutside] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const shown = v.people.filter((p) => !find || p.name.toLowerCase().includes(find.toLowerCase()));
  const reset = () => { setSlots(null); setAt(''); };
  const load = () => void run(async () => {
    setMsg(null);
    const r = await fn<{ slots: string[] }>('meetingSlots', { people, minutes });
    if (r.ok) setSlots(r.data.slots); else setMsg({ ok: false, text: r.message });
  });
  const book = () => void run(async () => {
    const local = outside && manualDay && manualTime ? `${manualDay}T${manualTime}` : '';
    if (!local && !at) { setMsg({ ok: false, text: 'Pick an available time first.' }); return; }
    const r = await fn('meetingAct', { action: 'meeting_book', p: { title, mode, minutes, ...(local ? { starts_local: local } : { starts_at: at }), people, note, outside_hours: outside, ...(lead ? { lead: lead.id } : {}) } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setTitle(''); setPeople([]); setNote(''); reset(); setManualDay(''); setManualTime(''); setOutside(false);
    onDone({ ok: true, text: 'Booked. Everyone in it gets an email with the calendar invite.' });
  });
  return (
    <Card testID="meeting-book">
      <H3>{lead ? `Book a meeting with ${lead.name}` : 'Book a meeting'}</H3>
      {lead ? <Small style={{ marginBottom: space.sm }}>The owner gets a branded email with the calendar invite and their own page to move, cancel or join. They never see your email or phone number.</Small> : null}
      <Field label={`Title${lead ? ' (optional)' : ''}`} maxLength={120} value={title} placeholder={lead ? `Call with ${lead.name}` : 'What is it about?'} onChangeText={setTitle} testID="meeting-title" />
      <Label>Call</Label>
      <Check label="Video call in the site, with screen sharing" on={mode === 'video'} onChange={() => setMode('video')} testID="meeting-mode-video" />
      <Check label={`Phone call${lead ? ': you call the owner from the lead page' : ''}`} on={mode === 'phone'} onChange={() => setMode('phone')} testID="meeting-mode-phone" />
      <Choice label="Length" value={minutes} testID="meeting-minutes" onChange={(m) => { setMinutes(m); reset(); }} options={[...new Set([v.minutes, ...LENGTHS])].sort((a, b) => a - b).map((m) => ({ v: m, l: `${m} minutes` }))} />
      <Label>{lead ? 'Others from the team (optional)' : 'Who to meet'}</Label>
      <Field label="Find a person" placeholder="Find a person" value={find} onChangeText={setFind} />
      <InnerScroll testID="meeting-people" style={{ maxHeight: 240, marginBottom: 12 }}>
        {shown.slice(0, 40).map((p) => <Check key={p.user_id} label={`${p.name}${p.admin ? ' (Admin)' : ''}`} on={people.includes(p.user_id)} onChange={(on) => { setPeople(on ? [...people, p.user_id] : people.filter((x) => x !== p.user_id)); reset(); }} />)}
        {!shown.length ? <Small>Nobody matches.</Small> : null}
      </InnerScroll>
      <Button label="Show available times" variant="outline" disabled={busy || (!lead && !people.length)} hint={!lead && !people.length ? 'Tick who to meet first' : undefined} onPress={load} testID="meeting-find" />
      {slots ? <SlotPicker slots={slots} value={at} onPick={setAt} testId="meeting-slots" /> : null}
      {v.admin ? (
        <Disclosure title="Admin: book outside their hours">
          <Check label="Book this exact time (a clash is still refused)" on={outside} onChange={setOutside} />
          {outside ? <><WhenField label="Day" mode="date" value={manualDay} onChange={setManualDay} /><WhenField label="Time" mode="time" value={manualTime} onChange={setManualTime} /></> : null}
        </Disclosure>) : null}
      <Field label="Note for the team (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} />
      <Button label="Book the meeting" onPress={book} busy={busy} testID="meeting-save" />
      <MsgLine m={msg} />
    </Card>
  );
}

function MeetingRow({ m, me, portal, onDone, ctx }: { m: Meeting; me: string; portal: string; onDone: (m: Msg) => void; ctx: Ctx }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [open, setOpen] = useState<'move' | 'cancel' | null>(null);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [at, setAt] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const others = m.people.filter((p) => p.user_id !== me).map((p) => p.name);
  const loadMove = () => { setOpen(open === 'move' ? null : 'move'); setErr(null); if (open !== 'move') void run(async () => {
    const r = await fn<{ slots: string[] }>('meetingSlots', { people: m.people.map((p) => p.user_id), minutes: m.minutes, except: m.id });
    if (r.ok) setSlots(r.data.slots); else setErr(r.message);
  }); };
  const move = () => void run(async () => {
    const r = await fn('meetingAct', { action: 'meeting_move', p: { id: m.id, starts_at: at } });
    if (r.ok) { setOpen(null); onDone({ ok: true, text: 'Moved. Everyone gets the updated invite.' }); } else setErr(r.message);
  });
  const cancel = () => void run(async () => {
    const r = await fn('meetingAct', { action: 'meeting_cancel', p: { id: m.id, reason } });
    if (r.ok) { setOpen(null); onDone({ ok: true, text: 'Cancelled. Everyone gets the cancellation for their calendar.' }); } else setErr(r.message);
  });
  return (
    <View testID={`meeting-${m.id}`} style={{ paddingVertical: space.sm }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><Text style={[type.body, { fontFamily: font.semi, flex: 1 }]}>{m.title}</Text><Small>{m.status === 'cancelled' ? 'Cancelled' : m.mode === 'video' ? 'Video call' : 'Phone call'}</Small></Row>
      <Small>{span(m.starts_at, m.ends_at)}</Small>
      <Small>With {others.join(', ') || (m.lead ? '' : 'you only')}{m.lead ? `${others.length ? ' and ' : ''}${m.lead.name} (owner lead)` : ''}{m.booked_by === 'lead' ? ', booked by the owner' : ''}</Small>
      {m.status === 'cancelled' && m.cancel_reason ? <Small>Why: {m.cancel_reason}</Small> : null}
      {m.status === 'booked' ? (
        <Row style={{ flexWrap: 'wrap', marginTop: space.xs }}>
          <Button label={m.join_open ? 'Join' : 'Open'} variant={m.join_open ? 'primary' : 'outline'} onPress={() => ctx.open(`${portal}/meetings/${m.id}`)} />
          {m.lead ? <Button label="The lead" variant="outline" onPress={() => ctx.open(`${portal}/sales-leads/${m.lead!.id}`)} /> : null}
          {m.can_change ? <Button label="Move" variant="outline" disabled={busy} onPress={loadMove} testID={`meeting-move-${m.id}`} /> : null}
          {m.can_change ? <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => { setOpen(open === 'cancel' ? null : 'cancel'); setErr(null); }} testID={`meeting-cancel-${m.id}`} /> : null}
        </Row>) : null}
      {open === 'move' && slots ? (
        <View>
          <SlotPicker slots={slots} value={at} onPick={setAt} testId={`meeting-move-slots-${m.id}`} />
          <Button label="Move it there" onPress={move} disabled={busy || !at} hint={!at ? 'Pick a time first.' : undefined} />
        </View>) : null}
      {open === 'cancel' ? (
        <View>
          <Field label="Why (everyone in it sees this)" value={reason} onChangeText={setReason} maxLength={300} />
          <Button label="Cancel the meeting" onPress={cancel} busy={busy} testID={`meeting-cancel-yes-${m.id}`} />
        </View>) : null}
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
      <Line />
    </View>
  );
}

function HoursForm({ v, onDone }: { v: MeetingsPage; onDone: (m: Msg) => void }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [rows, setRows] = useState(() => hoursRows(v.hours));
  const [err, setErr] = useState<string | null>(null);
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const save = () => void run(async () => {
    const r = await fn('meetingAct', { action: 'meeting_hours_set', p: { hours: [...rows.filter((x) => x.on).map(({ weekday, from, to }) => ({ weekday, from, to })), ...extraBlocks(v.hours).filter((b) => rows.some((x) => x.on && x.weekday === b.weekday))] } });
    if (r.ok) { setErr(null); onDone({ ok: true, text: 'Your meeting hours are saved.' }); } else setErr(r.message);
  });
  return (
    <Card testID="meeting-hours">
      <H3>My meeting hours</H3>
      <Small style={{ marginBottom: space.sm }}>{v.hours.length ? 'People can book you inside these hours only (Toronto time).' : 'Not set yet: people can book you Monday to Friday, 9 am to 5 pm. Set your own below.'}</Small>
      {rows.map((r, i) => (
        <View key={r.weekday}>
          <Check label={WEEKDAYS[i]!} on={r.on} onChange={(on) => set(i, { on })} />
          {r.on ? <Row><WhenField label={`${WEEKDAYS[i]} from`} mode="time" value={r.from} onChange={(x) => set(i, { from: x })} /><WhenField label={`${WEEKDAYS[i]} to`} mode="time" value={r.to} onChange={(x) => set(i, { to: x })} /></Row> : null}
        </View>))}
      <Button label="Save my hours" onPress={save} busy={busy} testID="meeting-hours-save" />
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </Card>
  );
}

export const MeetingsDesk: ClientComp<{ v: MeetingsPage; portal: '/admin' | '/staff'; lead: { id: string; name: string } | null }> = ({ p: { v, portal, lead }, ctx }) => {
  const [msg, setMsg] = useState<Msg>(null);
  const done = (m: Msg) => { setMsg(m); ctx.reload(); };
  return (
    <View>
      {msg ? <View testID="meeting-msg"><MsgLine m={msg} /></View> : null}
      {!v.in_site ? <Notice tone="warn">Calls in the site are switched off right now (Townhall page): video meetings open there once they are back on.</Notice> : null}
      <Card testID="meetings-upcoming">
        <Row style={{ justifyContent: 'space-between' }}>
          <H3>{v.scope === 'all' ? 'Every meeting ahead' : 'My meetings ahead'}</H3>
          {v.admin ? <Pressable accessibilityRole="link" onPress={() => ctx.open(v.scope === 'all' ? `${portal}/meetings` : `${portal}/meetings?scope=all`)} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={[type.small, { color: color.red }]}>{v.scope === 'all' ? 'Only mine' : 'Everyone\'s'}</Text></Pressable> : null}
        </Row>
        {v.upcoming.length ? v.upcoming.map((m) => <MeetingRow key={m.id} m={m} me={v.me} portal={portal} onDone={done} ctx={ctx} />) : <Small>No meetings booked. Book one below.</Small>}
      </Card>
      <BookForm v={v} lead={lead} onDone={done} />
      <HoursForm v={v} onDone={done} />
      {v.past.length > 0 ? (
        <Card testID="meetings-past">
          <H3>Last 30 days</H3>
          {newestFirst(v.past, 'starts_at').map((m) => <Small key={m.id}>• {m.title}: {span(m.starts_at, m.ends_at)}</Small>)}
        </Card>) : null}
    </View>
  );
};
