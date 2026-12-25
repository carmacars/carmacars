import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { forgetLoaded, keepAhead, useAct, useApp, useLoad } from '@/app-state';
import { locate } from '@/native';
import { clock } from '@/logic/format';
import { clockProblem, elapsed } from '@/logic/field';
import { PhotosWaiting } from '@/ui/clients/sfield/parts';
import { heldMessage } from '@/logic/roles';
import { color, font, radius, textSize } from '@/theme';
import type { CarPic } from '../../../../web/src/features/phone/Phone.tsx';
import type { WorkRow } from '../../../../web/src/features/phone/Work.tsx';
import { PhoneTop, Raised } from '@/ui/clients/phone/work';
import { rowLook } from '@/ui/screen/place';
import { Nothing, SectionHead } from '@/ui/look';
import { Busy, Button, Failed, Field, Notice, Screen } from '@/ui/kit';

// Today for field staff: the shift, clocking in and out with the phone's location, and the day's jobs in order.
interface Card { type: string; key: string; must: boolean; done: boolean; id?: string; kind?: string; leg?: 'pickup' | 'return' | null; status?: string; at?: string; place?: string | null;
  vehicle: { id: string; name: string; plate: string | null }; booking?: { number: string; renter: string | null } | null; blockers?: Array<{ code: string; label: string }> }
interface Today { day: string; on_shift: boolean; shift: { id: string; starts_at: string; ends_at: string; note: string | null } | null; clock: { id: string; started_at: string } | null; cards: Card[];
  counts: { must: number; done: number }; pics?: Record<string, CarPic>; mates?: Array<{ id: string; at: string; kind: string; vehicle: string; booking: string | null }> }
const TITLE: Record<string, string> = { pickup: 'Hand over', return: 'Take back', prep: 'Onboarding prep', clean: 'Clean check', service: 'Service', photos: 'Photos' };

export default function FieldToday() {
  const { api, me } = useApp();
  const router = useRouter();
  const today = useLoad<Today>('field.today', () => api.call('field.today') as Promise<{ ok: true; data: Today } | { ok: false; code: string; message: string }>);
  const { busy, error, act, setError } = useAct();
  const [reason, setReason] = useState('');
  const [askReason, setAskReason] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  // REQ-1321: today's open jobs are kept on the phone, so each opens in a garage with no signal
  const jobs = (today.data?.cards ?? []).filter((c) => c.type === 'job' && c.id && !c.done).slice(0, 8).map((c) => c.id!).join();
  useEffect(() => { for (const id of jobs ? jobs.split(',') : []) void keepAhead(`field.job:${id}`, () => api.call('field.job', { params: { id } })); }, [api, jobs]);

  const held = heldMessage(me?.roles ?? null);
  if (held) return <Screen><Notice tone="warn" title="Not open yet">{held}</Notice></Screen>;
  if (today.loading) return <Busy label="Loading today" />;
  if (!today.data) return <Failed message={today.error ?? 'Today could not be loaded.'} onRetry={today.reload} />;
  const t = today.data;

  const punch = async (what: 'in' | 'out') => {
    setError(null);
    const fix = await locate();
    const problem = clockProblem(fix, reason);
    if (problem) { setAskReason(true); setError(problem); return; }
    const r = await act('clock', () => api.call('field.clock', { body: { what, note: undefined, loc: fix ?? undefined, reason: reason.trim() || undefined, openReasons: undefined } }));
    if (r.ok) { setAskReason(false); setReason(''); forgetLoaded('field.'); today.reload(); }
    // away from the lot, or jobs still open: the database asks for the reason in its own words; the field opens for it
    else if (/why|reason/i.test(r.message)) setAskReason(true);
  };
  const take = async (job: string) => { const r = await act(`take-${job}`, () => api.call('field.act', { body: { action: 'job_take', p: { job } } })); if (r.ok) today.reload(); };

  // the same rows, dark first card and figures as every work screen (src/ui/clients/phone/work.tsx)
  const ctx = { open: (href: string) => router.push(href as never) };
  const pic = (c: Card) => t.pics?.[c.vehicle.id] ?? null;
  const must = t.cards.filter((c) => c.must), spare = t.cards.filter((c) => !c.must);
  const left = must.filter((c) => !c.done);
  const row = (c: Card): WorkRow => ({ id: c.key, testId: `card-${c.key}`, title: c.vehicle.name, sub: [TITLE[c.leg ?? c.type] ?? c.kind ?? 'Job', c.booking?.renter].filter(Boolean).join(' · '), note: [c.vehicle.plate, c.booking?.number, c.place].filter(Boolean).join(' · ') || null,
    pic: pic(c), right: c.at ? clock(c.at) : null, href: c.type === 'job' && c.id ? `/field/job/${c.id}` : siteOf(c),
    pills: [...(c.done ? [{ label: 'Done', tone: 'ok' as const }] : []), ...((c.blockers ?? []).length ? [{ label: `${c.blockers!.length} ${c.blockers!.length === 1 ? 'thing stops' : 'things stop'} the pickup`, tone: 'red' as const }] : [])],
    quote: (c.blockers ?? []).map((b) => b.label).join('\n') || null });
  return (
    <Screen onRefresh={today.reload} refreshing={today.refreshing} testID="field-today" grouped>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <View style={{ gap: 14 }}>
        <PhoneTop p={{ lead: left.length ? `${left.length} ${left.length === 1 ? 'thing' : 'things'} to do` : 'All done for today', day: t.counts.must ? `${t.counts.done} of ${t.counts.must} done` : 'No pickups or returns today' }} ctx={{ ...ctx, reload: today.reload, path: '/field' }} />
        <View style={slab.box}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <View style={{ flexShrink: 1 }}>
              <Text style={slab.small}>{t.shift ? 'Your shift' : 'No shift today'}</Text>
              <Text style={t.shift ? slab.big : slab.small}>{t.shift ? `${clock(t.shift.starts_at)} to ${clock(t.shift.ends_at)}` : 'Claim an open shift to get jobs.'}</Text>
              {t.shift?.note ? <Text style={slab.small}>{t.shift.note}</Text> : null}
            </View>
            {t.clock ? <View><Text style={slab.small}>Clocked in</Text><Text style={slab.big}>{elapsed(t.clock.started_at)}</Text></View> : null}
          </View>
          {askReason ? <Field label="The reason" value={reason} onChangeText={setReason} help="An Admin sees this with your hours. Then press the button again." testID="clock-reason" /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {t.clock ? <Button label="Clock out" {...rowLook('hero', false)} size="sm" flat onPress={() => void punch('out')} busy={busy === 'clock'} testID="clock-out" />
              : <Button label="Clock in" {...rowLook('hero', true)} size="sm" flat onPress={() => void punch('in')} busy={busy === 'clock'} testID="clock-in" hint="Records the time and where this phone is" />}
            <Button label="My shifts" say="My shifts and open shifts" {...rowLook('hero', false)} size="sm" flat onPress={() => router.push('/field/shifts' as never)} />
          </View>
        </View>
        <PhotosWaiting />
        <View><SectionHead title="Your work" count={must.length || null} style={{ marginTop: 4 }} />
          {must.length ? <Raised rows={must.map(row)} ctx={ctx} /> : <Nothing icon="car" title="No pickups or returns today" body="New jobs show here and arrive as alerts." />}</View>
        {(t.mates ?? []).length ? <View><SectionHead title="With a teammate" count={t.mates!.length} style={{ marginTop: 4 }} />
          <Raised ctx={ctx} rows={t.mates!.map((m) => ({ id: m.id, icon: 'key', pic: t.pics?.[m.booking ?? ''] ?? null, title: m.vehicle, sub: m.booking, right: clock(m.at), act: <Button label="Take this job" {...rowLook('row', false)} size="sm" flat onPress={() => void take(m.id)} busy={busy === `take-${m.id}`} /> }))} /></View> : null}
        {spare.length ? <View><SectionHead title="When you have time" count={spare.length} style={{ marginTop: 4 }} /><Raised rows={spare.map(row)} ctx={ctx} /></View> : null}
      </View>
    </Screen>
  );
}
/** A clean check, a prep or photos are done on the day's own page. */
const siteOf = (c: Card) => (c.done ? null : '/s?path=%2Fstaff%2Ffield');
const slab = StyleSheet.create({
  box: { backgroundColor: color.stage, borderRadius: radius.lg, padding: 16 },
  small: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: color.onDark },
  big: { fontFamily: font.displayHeavy, fontSize: textSize.d3, lineHeight: 28, color: color.white, fontVariant: ['tabular-nums'] }
});
