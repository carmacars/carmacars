import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { todayGroups, todayNeeds, type Today, type TodayRow } from '@/shared';
import { color, font, radius, space, textSize, type } from '@/theme';
import { Card } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { CarFilterBar, useCarKeeps } from '../common/car-filter';
import { CarLine, LiveLine, MarkPickedUp, None, Time, useLive, Who } from './live';
import { Go, Head } from './parts';
import { countdown, KIND, when } from '../../../../../../web/src/features/bookings-now/model.ts';

// Bookings > Going out today (REQ-1361; web/src/features/bookings-now/OutToday.tsx): every car leaving today, booked or
// still on an offer: the time and the place, the renter with Call and Text, who hands it over and what it still needs.
export const OutToday: ClientComp<{ initial: Today | null; at: number; src: string; base: string | null; jobs: string | null }> = ({ p, ctx, kids }) => {
  const { data, now, err } = useLive(p.src, p.initial, p.at);
  const ids = useMemo(() => (data?.rows ?? []).map((r) => r.car.id), [data]);
  const keeps = useCarKeeps(ctx.path, ids);
  if (!data) return <Text accessibilityRole="alert" style={[type.body, { padding: space.lg }]}>{err || 'Loading today...'}</Text>;
  const shown = data.rows.filter((_, i) => keeps(i));
  return (
    <View testID="out-today">
      <LiveLine err={err} now={now} />
      <CarFilterBar p={{ refs: ids }} ctx={ctx} kids={kids} />
      {shown.length ? todayGroups(shown).map(([g, rows]) => (
        <View key={g}>
          <Head title={g} count={rows.length} />
          {rows.map((r) => <TodayItem key={r.booking_id} r={r} now={now} full={data.scope === 'full'} base={p.base} jobs={p.jobs} ctx={ctx} />)}
        </View>)) : <None>{data.rows.length ? 'No car matches the filter.' : 'No car goes out today.'}</None>}
    </View>
  );
};

function TodayItem({ r, now, full, base, jobs, ctx }: { r: TodayRow; now: number; full: boolean; base: string | null; jobs: string | null; ctx: ClientCtx }) {
  const c = countdown(r.at, now);
  const booked = r.status === 'confirmed' || r.status === 'pending_payment';
  const chips: Array<[string, Tone]> = r.gone ? [] : [
    ...(r.assigned ? [[r.assigned, 'quiet'] as [string, Tone]] : r.needs.includes('nobody') ? [['Nobody assigned', 'red'] as [string, Tone]] : []),
    ...todayNeeds(r).map((x): [string, Tone] => [x.word, x.tone]), ...(booked && !r.needs.length ? [['Ready', 'ok'] as [string, Tone]] : [])];
  return (
    <Card testID={`out-today-row-${r.number}`} style={r.late ? { borderColor: color.red, borderWidth: 1.5 } : undefined}>
      <Time big={when(r.gone ? r.gone_at ?? r.at : r.at, now).replace('Today ', '')} small={r.gone ? 'picked up' : c.text} late={r.late} />
      <CarLine car={r.car} number={r.number} href={base ? `${base}/bookings/${encodeURIComponent(r.number)}` : null} compact ctx={ctx} />
      <Text style={type.small}>{[KIND[r.pickup_kind] ?? 'Pickup', r.place].filter(Boolean).join(': ')}</Text>
      <Who r={r.renter} booking={r.number} ctx={ctx} />
      {chips.length ? <View accessibilityLabel={`${r.number}: what is left`} style={st.chips}>
        {chips.map(([w, t]) => <View key={w} style={[st.chip, { backgroundColor: TONE[t].bg }]}><Text style={[st.word, { color: TONE[t].fg }]}>{w}</Text></View>)}
      </View> : null}
      {!r.gone && full && base && booked ? <View style={{ gap: space.sm, marginTop: space.sm }}>
        {r.late && r.status === 'confirmed' ? <MarkPickedUp booking={r.booking_id} number={r.number} at={r.at} refresh={[`${base}/bookings`]} /> : null}
        {jobs && r.needs.includes('nobody') ? <Go label="Assign" href={r.job_id ? `${jobs}?job=${r.job_id}` : jobs} ctx={ctx} testID={`out-today-assign-${r.number}`} /> : null}
      </View> : null}
    </Card>
  );
}

type Tone = 'red' | 'amber' | 'ok' | 'quiet';
const TONE: Record<Tone, { bg: string; fg: string }> = { red: { bg: color.red, fg: color.white }, amber: { bg: color.track, fg: color.warn }, ok: { bg: color.track, fg: color.ok }, quiet: { bg: color.track, fg: color.ink } };
const st = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs },
  chip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill },
  word: { fontFamily: font.semi, fontSize: textSize.xs }
});
