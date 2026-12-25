// Mirrors web/src/features/calendar/CalendarSync.tsx (Cars > Calendar sync), with the Turo parts of TuroSync.tsx.
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useAct } from './act';
import { color, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Field, H2, H3, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Small, Disclose, Select, stamp, dayWords } from './parts';
import { TuroCar, TuroPanel, type TuroCarData, type TuroData } from './TuroSync';
import { CarList } from '../common/car-filter';

interface Upcoming { summary: string | null; starts_at: string; ends_at: string; all_day: boolean; blocked: boolean }
interface FeedRow { id: string; platform: 'turo' | 'getaround' | 'google' | 'other'; platform_name: string; name: string; label: string | null; url: string; enabled: boolean; status: 'new' | 'ok' | 'error';
  last_attempt_at: string | null; last_success_at: string | null; last_error: string | null; failures: number; events: number; upcoming: Upcoming[] }
interface CarRow extends TuroCarData { id: string; name: string; plate: string | null; is_sample: boolean; turnaround_minutes: number; export: { url: string; last_fetched_at: string | null; fetches: number }; feeds: FeedRow[] }
interface Conflict { id: string; kind: 'booking' | 'offer'; vehicle: string; platform: string; summary: string | null; starts_at: string; ends_at: string; booking_number: string; booking_status: string; pickup_at: string; return_at: string }
interface SyncData { enabled: boolean; minutes: number; alert_failures: number; turnaround_minutes: number; export_turnaround: boolean; cars: CarRow[]; conflicts: Conflict[]; failing: number; turo: TuroData }

const span = (s: string, e: string, allDay: boolean) => (allDay ? `${dayWords(s)} to ${dayWords(new Date(new Date(e).getTime() - 1).toISOString())}` : `${stamp(s)} to ${stamp(e)}`);
const hours = (m: number) => (m % 60 === 0 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} minutes`);
const PLATFORMS: Array<[string, string]> = [['getaround', 'Getaround'], ['google', 'Google Calendar'], ['other', 'Other']];
type R = { ok: boolean; message?: string; data?: { ok?: boolean; error?: string; events?: number; id?: string } };

function Copy({ url, label, testID }: { url: string; label: string; testID: string }) {
  const [done, setDone] = useState(false);
  return (
    <View style={{ marginBottom: space.sm }}>
      <Small>{label}</Small>
      <Text selectable testID={testID} style={[type.small, { color: color.ink, marginVertical: space.xs }]}>{url}</Text>
      <Button label={done ? 'Copied' : 'Copy'} variant="outline" onPress={() => { void Clipboard.setStringAsync(url).then(() => setDone(true)).catch(() => setDone(false)); }} />
    </View>
  );
}

function Feed({ f, act, onDone }: { f: FeedRow; act: ReturnType<typeof useAct>; onDone: (m: string) => void }) {
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<R>, msg: string) => {
    setPending(true); setErr(null);
    const r = await fn();
    setPending(false);
    if (!r.ok) setErr(r.message ?? 'That did not work.'); else onDone(msg);
  };
  const unwrap = async (kind: string, p: Record<string, unknown>): Promise<R> => { const r = await act('fn', kind, p); return r.ok ? ((r.data as R) ?? { ok: true }) : { ok: false, message: r.message }; };
  return (
    <Card testID={`feed-${f.platform}`} style={{ marginBottom: space.sm }}>
      <Row style={{ flexWrap: 'wrap', marginBottom: space.xs }}><H3>{f.name}</H3>
        {!f.enabled ? <Badge label="Off" tone="muted" /> : f.status === 'error' ? <Badge label={`Not working${f.failures > 1 ? ` (${f.failures} tries)` : ''}`} tone="red" /> : f.status === 'new' ? <Badge label="Not read yet" tone="muted" /> : <Badge label="Working" tone="dark" />}</Row>
      <Small>{f.status === 'error' ? `Last good sync ${stamp(f.last_success_at)}` : `Read ${stamp(f.last_attempt_at)}`} · {f.events} upcoming</Small>
      {f.status === 'error' && f.last_error ? <Small style={{ color: color.red }}>{f.last_error}</Small> : null}
      {f.upcoming.map((e, i) => <Small key={i}>{span(e.starts_at, e.ends_at, e.all_day)}: {e.summary || 'Booked'}{e.blocked ? '' : ' (block removed by staff)'}</Small>)}
      <Small numberOfLines={2}>{f.url}</Small>
      <View style={{ marginTop: space.sm }}>
        <Button label={pending ? 'Working' : 'Sync now'} disabled={pending} testID="feed-sync"
          onPress={() => void run(async () => { const r = await unwrap('fleet.calendarSyncNow', { id: f.id }); const d = (r.data ?? {}) as { ok?: boolean; error?: string }; return r.ok && r.data !== undefined && d.ok === false ? { ok: false, message: d.error } : r; }, 'Synced')} />
        <Button label={f.enabled ? 'Turn off' : 'Turn on'} variant="outline" disabled={pending}
          onPress={() => void run(() => unwrap('fleet.calendarAct', { action: 'calendar_feed_save', p: { id: f.id, platform: f.platform, label: f.label, url: f.url, enabled: !f.enabled } }), f.enabled ? 'Turned off' : 'Turned on')} />
        <Button label="Remove" variant="outline" disabled={pending}
          onPress={() => Alert.alert(`Remove the ${f.name} link? Its trips stop blocking the car.`, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void run(() => unwrap('fleet.calendarAct', { action: 'calendar_feed_remove', p: { id: f.id } }), 'Removed') }])} />
      </View>
      {err ? <Small style={{ color: color.red }}>{err}</Small> : null}
    </Card>
  );
}

function AddFeed({ car, act, onDone }: { car: CarRow; act: ReturnType<typeof useAct>; onDone: (m: string) => void }) {
  const [platform, setPlatform] = useState('getaround');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async () => {
    setErr(null); setPending(true);
    const r = await act<{ id: string }>('fn', 'fleet.calendarAct', { action: 'calendar_feed_add', p: { vehicle: car.id, platform, url, label } });
    const d = r.ok ? (r.data as unknown as R) : null;
    if (!r.ok || !d?.ok) { setPending(false); setErr((r.ok ? d?.message : r.message) ?? 'That did not work.'); return; }
    const s = d.data?.id ? await act('fn', 'fleet.calendarSyncNow', { id: d.data.id }) : null;
    const sd = s && s.ok ? (s.data as R) : null;
    setPending(false); setUrl(''); setLabel('');
    onDone(sd?.ok && sd.data?.ok ? `Added and synced: ${sd.data.events ?? 0} upcoming` : `Added. ${sd?.ok ? sd.data?.error ?? '' : (s && !s.ok ? s.message : sd?.message) ?? ''}`.trim());
  };
  return (
    <View testID="feed-add">
      <Select label="Platform" value={platform} options={PLATFORMS} onChange={setPlatform} />
      <Field label="Calendar link from the platform" placeholder="https://..." value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" autoCorrect={false} testID="feed-url" />
      <Field label="Name (optional)" placeholder="Getaround" maxLength={60} value={label} onChangeText={setLabel} />
      <Button label={pending ? 'Adding' : 'Add the link'} busy={pending} disabled={!url.trim()} hint={!url.trim() ? 'Paste the link first' : undefined} onPress={() => void submit()} testID="feed-add-submit" />
      {!url.trim() ? <Small>Paste the link first</Small> : null}
      {err ? <Small style={{ color: color.red }}>{err}</Small> : null}
    </View>
  );
}

function CarCard({ car, minutes, turo, bookingBase, act, ctx }: { car: CarRow; minutes: number; turo: TuroData; bookingBase: string; act: ReturnType<typeof useAct>; ctx: { open: (h: string) => void; reload: () => void } }) {
  const [msg, setMsg] = useState<string | null>(null);
  const done = (m: string) => { setMsg(m); ctx.reload(); };
  const base = car.export.url;
  const broken = car.feeds.some((f) => f.enabled && f.status === 'error');
  return (
    <Appear><Card testID={`cs-car-${car.id}`} style={{ marginBottom: space.md }}>
      <H2 style={{ marginTop: 0 }}>{car.name}</H2>
      <Small>{car.plate ?? 'No plate'}{car.is_sample ? ' · sample car' : ''} · {broken ? 'a link is not working' : car.feeds.length ? `${car.feeds.length} calendar link${car.feeds.length === 1 ? '' : 's'}` : 'no calendar link'}</Small>
      <Disclose title={broken ? 'Fix the link' : 'Open'} open={broken}>
      <Small style={{ marginBottom: space.md }}>Turnaround {hours(car.turnaround_minutes)}.</Small>
      <TuroCar car={car} enabled={turo.enabled} bookingBase={bookingBase} onDone={done} open={ctx.open} />
      <H3 style={{ marginTop: space.lg, marginBottom: space.sm }}>Calendar links (Getaround, Google Calendar, others)</H3>
      {car.feeds.length ? car.feeds.map((f) => <Feed key={f.id} f={f} act={act} onDone={done} />)
        : <Small>No calendar link. For Getaround, Google Calendar or another platform with a calendar (iCal) link: paste it here and its trips block the car every {minutes} minutes.</Small>}
      <Disclose title="Add a calendar link"><AddFeed car={car} act={act} onDone={done} /></Disclose>
      <Disclose title="This car&apos;s CarmaCars calendar">
      <Small style={{ marginBottom: space.md }}>Paste the link for each platform into that platform&apos;s calendar import. It shows only &quot;Booked&quot; times, nothing about renters.</Small>
      <Copy url={`${base}?for=getaround`} label="For Getaround" testID={`export-getaround-${car.id}`} />
      <Copy url={`${base}?for=google`} label="For Google Calendar" testID={`export-google-${car.id}`} />
      <Copy url={`${base}?for=other`} label="For any other platform" testID={`export-other-${car.id}`} />
      <Small style={{ marginBottom: space.sm }}>{car.export.fetches ? `Read ${car.export.fetches} times, last ${stamp(car.export.last_fetched_at)}` : 'Not read by any platform yet'}</Small>
      <Button label="Make a new link" variant="outline" onPress={() => Alert.alert('Make a new link? The old link stops working: paste the new one into every platform again.', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Make a new link', onPress: () => void act('fn', 'fleet.calendarAct', { action: 'calendar_export_rotate', p: { vehicle: car.id } }).then((r) => { const d = r.ok ? (r.data as R) : null; done(r.ok && d?.ok ? 'New link made. Paste it into each platform again.' : (r.ok ? d?.message : r.message) ?? 'That did not work.'); }) }])} />
      </Disclose>
      </Disclose>
      {msg ? <Small testID="cs-msg">{msg}</Small> : null}
    </Card></Appear>
  );
}

export const CalendarSync: ClientComp<{ data: SyncData; bookingBase: string }> = ({ p, ctx }) => {
  const { data, bookingBase } = p;
  const act = useAct();
  const [q, setQ] = useState('');
  const cars = data.cars.filter((c) => !q || `${c.name} ${c.plate ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const clashes = data.conflicts.filter((c) => c.kind === 'booking');
  const offers = data.conflicts.filter((c) => c.kind === 'offer');
  const link = (n: string) => <Text style={{ color: color.red }} onPress={() => ctx.open(`${bookingBase}/${encodeURIComponent(n)}`)}>{n}</Text>;
  return (
    <View testID="calendar-sync">
      <Small style={{ marginBottom: space.md }}>{data.enabled ? `Each link is read every ${data.minutes} minutes. A trip from another platform blocks the car with the turnaround before and after it, so it cannot be requested or booked here.` : 'Calendar sync is turned off in Program settings.'}{' '}A link that fails {data.alert_failures} times in a row raises a task and an email.</Small>
      <TuroPanel turo={data.turo} cars={data.cars.map((c) => ({ id: c.id, name: c.name }))} reload={ctx.reload} path={ctx.path} />
      {clashes.length > 0 ? (
        <Card testID="cs-clashes" style={{ marginVertical: space.md }}>
          <H2>Double bookings ({clashes.length})</H2>
          <CarList rows={clashes}>{(c) => <Text key={c.id} style={[type.body, { marginBottom: space.sm }]}><Text style={{ fontWeight: '700' }}>{c.vehicle}</Text>: {c.platform} {span(c.starts_at, c.ends_at, false)} ({c.summary || 'Booked'}) overlaps {link(c.booking_number)} ({stamp(c.pickup_at)} to {stamp(c.return_at)})</Text>}</CarList>
          <Small>Move, swap or cancel one of the two. The task closes by itself once they no longer overlap.</Small>
        </Card>
      ) : null}
      {offers.length > 0 ? (
        <Card style={{ marginVertical: space.md }}>
          <H2>Offers over a trip on another platform ({offers.length})</H2>
          <CarList rows={offers}>{(c) => <Text key={c.id} style={[type.body, { marginBottom: space.sm }]}>{c.vehicle}: {link(c.booking_number)} ({c.booking_status.replace(/_/g, ' ')}) overlaps {c.platform} {span(c.starts_at, c.ends_at, false)}. Its payment would be refused.</Text>}</CarList>
        </Card>
      ) : null}
      <Field label="Find a car" placeholder="Name or plate" value={q} onChangeText={setQ} autoCapitalize="none" />
      <CarList rows={cars}>{(c) => <CarCard key={c.id} car={c} minutes={data.minutes} turo={data.turo} bookingBase={bookingBase} act={act} ctx={ctx} />}</CarList>
      {!cars.length ? <Notice>No car matches.</Notice> : null}
    </View>
  );
};
