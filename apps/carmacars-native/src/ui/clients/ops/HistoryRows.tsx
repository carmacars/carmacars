// Mirrors web/src/features/visitors/HistoryRows.tsx (HistoryRows): one compact row a visit, grouped by day.
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Appear, Badge, Button, Field, H3, Row, Small, Wrap } from '@/ui/kit';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { DEVICE_WORDS, clockTo, duration, groupByDay, outcomeOf, place, roleLabel, shortSource, sourceWords, type HistoryRow } from './_web';
import { Bold, Group, usePhoto } from './_kit';
import { showOnMap } from './_live';

// The History rows (Release 27): time, who (with what they are to us), city, where they came from, pages and the cars
// they looked at, the score and what it led to; a tap opens the page trail. A quick search narrows the rows on the screen.
// Never a phone or an email.
const bandOf = (s: number | null | undefined) => (s == null ? 'none' : s >= 60 ? 'hot' : s >= 30 ? 'warm' : 'cold');
const BAND = { hot: color.red, warm: color.warn, cold: color.quiet, none: color.line } as const;
const OUT_TONE: Record<string, 'dark' | 'red' | 'ok' | 'muted'> = { booking: 'ok', request: 'red', signup: 'dark', contact: 'dark', chat: 'dark', bot: 'muted', left: 'muted' };

function VisitRow({ r, open, toggle, admin, openHref }: { r: HistoryRow; open: boolean; admin: boolean; toggle: () => void; openHref: (h: string) => void }) {
  const photo = usePhoto();
  const out = outcomeOf(r), role = roleLabel(r.roles), city = r.city ?? '', cars = r.cars ?? [], more = Math.max(0, (r.cars_n ?? r.cars_viewed) - cars.length);
  const band = bandOf(r.score);
  const [none, setNone] = useState(false);
  const thumb = (c: NonNullable<HistoryRow['cars']>[number]) => {
    const p = c.photo;
    if (!p?.path) return null;
    const v = (p.variants ?? []).filter((x) => x?.path && x.width >= 96).sort((a, b) => a.width - b.width)[0];
    return photo(v?.path ?? p.path);
  };
  return (
    <Appear><View testID="vh-row" style={{ borderTopWidth: 1, borderTopColor: color.line }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${r.who}, ${clockTo(r.started_at)}, ${out.label}`} onPress={toggle} style={{ paddingVertical: space.md, gap: space.xs, minHeight: 48 }}>
        <Row style={{ flexWrap: 'wrap' }}>
          <View accessibilityLabel={r.score == null ? 'No score' : `Score ${r.score}`} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: BAND[band] }} />
          <Text style={type.small}>{clockTo(r.started_at)}</Text>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{r.who}</Text>
          {role ? <Small>{role}</Small> : null}
          <Badge label={out.label} tone={OUT_TONE[out.key] ?? 'muted'} />
        </Row>
        <Small>{[city || 'Unknown', shortSource(r), `${r.page_views} pg`].join(' · ')}</Small>
        {cars.length || more > 0 ? (
          <Group row label={`${r.cars_viewed} car${r.cars_viewed === 1 ? '' : 's'} viewed`}>
            {cars.map((c) => { const src = thumb(c); return src ? <Image key={c.id} source={{ uri: src }} style={{ width: 28, height: 20, borderRadius: 3 }} accessibilityLabel={c.name} /> : <View key={c.id} style={{ width: 28, height: 20, borderRadius: 3, backgroundColor: color.track }} />; })}
            {more > 0 ? <Small>+{more}</Small> : null}
          </Group>) : null}
      </Pressable>
      {open ? (
        <View style={{ paddingBottom: space.md, gap: space.xs }}>
          <Text style={type.small}><Bold>Came from: </Bold>{sourceWords(r)}</Text>
          <Text style={type.small}><Bold>Where: </Bold>{[r.device ? DEVICE_WORDS[r.device] : null, place(r)].filter(Boolean).join(' · ') || 'Not known'}</Text>
          <Text style={type.small}><Bold>Visit: </Bold>{duration(r.duration_s)} · {r.page_views} page{r.page_views === 1 ? '' : 's'}{r.returning ? ` · visit ${r.visit_number}` : ' · new'}</Text>
          {r.trail?.length ? (
            <View accessibilityLabel="Pages in order">{r.trail.map((p, i) => <Text key={i} style={type.small}>{`${clockTo(p.at)}  ${p.page ?? p.path ?? 'A page'}${p.path ? `  ${p.path}` : ''}`}</Text>)}</View>
          ) : <Small>{r.landing ?? 'Landing page not recorded'}{r.exit && r.exit_path !== r.landing_path ? ` to ${r.exit}` : ''}. The pages are no longer kept.</Small>}
          {cars.length > 0 ? <Small>Cars: {cars.map((c) => c.name).join(', ')}{more > 0 ? ` and ${more} more` : ''}</Small> : null}
          {!r.summarized ? <Small>What it led to is worked out after the visit.</Small> : null}
          <Wrap>
            {admin ? <Button label="Open the visit" variant="outline" onPress={() => openHref(`/admin/live/history/${r.id}`)} testID="vh-open" /> : null}
            <Button label="Show on the map" variant="outline" onPress={() => setNone(!showOnMap({ session_id: r.id, renter_id: r.renter_id }))} testID="vh-locate" />
          </Wrap>
          {none ? <Small>Not on the map now</Small> : null}
        </View>) : null}
    </View></Appear>
  );
}

export const HistoryRows: ClientComp<{ rows: HistoryRow[]; now: number; admin?: boolean }> = ({ p, ctx }) => {
  const { rows, now } = p;
  const admin = p.admin ?? true;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    if (!w) return rows;
    return rows.filter((r) => [r.who, r.city, r.region, r.source, r.utm_source, r.utm_campaign, r.landing, roleLabel(r.roles)].some((x) => (x ?? '').toLowerCase().includes(w)));
  }, [rows, q]);
  const days = useMemo(() => groupByDay(shown, now), [shown, now]);
  return (
    <View style={{ gap: space.md }}>
      <View>
        <Field label="Search these visits" value={q} onChangeText={setQ} placeholder="Search name, city, source, page" autoCapitalize="none" autoCorrect={false} testID="vh-search" />
        {q ? <Small>{shown.length} of {rows.length}</Small> : null}
      </View>
      {!shown.length ? <Text testID="vs-empty" style={type.body}>Nothing on this page matches “{q}”.</Text> : (
        <View testID="vh-table">
          {days.map((g) => (
            <View key={g.day} accessibilityLabel={g.heading} style={{ marginBottom: space.md }}>
              <Row style={{ justifyContent: 'space-between' }}><H3 style={{ flexShrink: 1 }}>{g.heading}</H3><Small>{g.rows.length} visit{g.rows.length === 1 ? '' : 's'}</Small></Row>
              {g.rows.map((r) => <VisitRow key={r.id} r={r} admin={admin} open={open === r.id} toggle={() => setOpen(open === r.id ? null : r.id)} openHref={ctx.open} />)}
            </View>
          ))}
        </View>)}
    </View>
  );
};
