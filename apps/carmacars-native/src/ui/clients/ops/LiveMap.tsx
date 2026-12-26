// Mirrors web/src/features/live-map/LiveMap.tsx (LiveMap): Today > Live map. The map is drawn with MapLibre (MapView.tsx)
// in the website's style; with it the numbers, the team, the layers, the stage filters and counts, the spotlight, the feed,
// On the road, the fleet and every lead as a card, with the same words and the same pace: who is on
// the site every 5 seconds (REQ-1305), the whole map every 30.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Appear, Badge, Button, Card, Chip, H3, Notice, Row, Small } from '@/ui/kit';
import { color, font, live, radius, space, type } from '@/theme';
import type { ClientComp, ClientCtx } from '../types';
import { ContactButtons } from '../common/contact';
import { BRAND, NOW_MS, behind, mergeNow, type LiveNow, CAR_HOW, FLEET_STATUS, MAX_BOUNDS, colourOfPerson, countPeople, filtersFor, initials, photoPins, spread, visiblePeople, type PeopleFilter, type PeopleView, PRECISION_WORDS, REFRESH_MS, STAGES, STAGE, TYPE, adminHref, carLabel, celebrationText, clockTo, compactMoney, failedNote, inBounds, intentLine, isLead, isNew, NEW_MS, personLabel, onTheRoad, reasonOf, roleLabel,
  shortAgo, spotlight, staffHref, stageOf, tally, timeLine, verbOf, weekdayClockTo, withoutContact, type Celebration, type Kpi, type MapView, type Pin, type Stage } from './_web';
import { useApp } from '@/app-state';
import { Bold, Group, Lnk, money, sentence, useOps, usePhoto, usePoll } from './_kit';
import { DEFAULT_LAYERS, onFocus, readLayers, useContact, writeContact, writeLayers, type MapLayers } from './_live';
import { NativeMap, type CarSpec, type DotSpec, type PersonSpec } from './MapView';
import { CarList } from '../common/car-filter';

// Today > Live map (migration 0242): a glowing dot per lead (four stages, four colours); four numbers above. On a TV
// (?tv=1): a spotlight on the hottest lead and a one-line live feed. In the admin frame: the numbers, then a sortable
// table of the leads. Fresh data every 30 seconds, changed in place.
const inArea = (lng: number, lat: number) => inBounds(lng, lat, MAX_BOUNDS);
const colourOf = (p: Pin) => STAGE[stageOf(p)].colour;

export const LiveMap: ClientComp<{ initial: MapView | null; tv: boolean; at?: number; embedded?: boolean; portal?: 'admin' | 'staff' }> = ({ p, ctx }) => {
  const { liveMap, livePeople } = useOps();
  const { config } = useApp();
  const photoSrc = usePhoto();
  const site = (config?.site_url ?? '').replace(/\/$/, '');
  const tv = p.tv, embedded = p.embedded ?? false, portal = p.portal ?? 'admin';
  const [view, setView] = useState<MapView | null>(p.initial);
  const [err, setErr] = useState('');
  const contact = useContact();
  const [hidden, setHidden] = useState<Set<Stage>>(new Set());
  const [layers, setLayersState] = useState<MapLayers>(DEFAULT_LAYERS);
  const setLayers = (f: (l: MapLayers) => MapLayers) => setLayersState((l) => { const n = f(l); writeLayers(n); return n; });
  useEffect(() => { void readLayers().then(setLayersState); }, []);
  const [people, setPeople] = useState<PeopleView | null>(null);
  const [offRoles, setOffRoles] = useState<Set<PeopleFilter>>(new Set());
  const [focus, setFocus] = useState<{ id: string; lng: number; lat: number } | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const [now, setNow] = useState(() => p.at ?? Date.now());
  const [spot, setSpot] = useState(0);
  const [party, setParty] = useState<Celebration | null>(null);
  const [partied] = useState(() => new Set<string>());
  const showContact = (on: boolean) => { if (!on) setView((v) => (v ? withoutContact(v) : v)); writeContact(on); };
  // every 30 seconds while the app is in front; at once when Show contact changes
  const lastNow = useRef<LiveNow | null>(null), mark = useRef<string | null | undefined>(undefined), busy = useRef(false);
  const [good, setGood] = useState(() => (p.at ?? Date.now()) - (p.initial?.age_ms ?? 0));
  const refresh = useCallback(async (since?: string) => {
    try {
      const j = await liveMap<MapView>({ ...(contact ? { contact: '1' } : {}), ...(since ? { since } : {}) });
      const v = lastNow.current ? mergeNow(j, lastNow.current) : j;
      setView(contact ? v : withoutContact(v)); setErr(''); setGood(Date.now() - (j.age_ms ?? 0));
    } catch (e) { setErr(sentence(e, 'Could not refresh')); }
    // the people layer: the database decides who this reader sees (scope none draws no chips)
    try { setPeople(await livePeople<PeopleView>()); } catch { /* the people stay as they were until the next read */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contact]);
  useEffect(() => { if (!p.initial || contact) void refresh(); }, [refresh, p.initial, contact]);
  // the people layer at once, as the website's usePeople does (the map itself came with the page)
  useEffect(() => { void livePeople<PeopleView>().then(setPeople, () => setPeople(null)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  usePoll(() => void refresh(), REFRESH_MS);
  // REQ-1305: who is on the site, every 5 seconds: a page change, someone arriving or leaving shows in seconds; a new lead, form or booking reads the rest at once
  usePoll(() => {
    if (busy.current) return;
    busy.current = true;
    void liveMap<LiveNow>({ now: '1' }).then((n) => {
      if (!Array.isArray(n.now)) return;
      lastNow.current = n; setView((v) => (v ? mergeNow(v, n) : v)); setGood(Date.now()); setErr('');
      if (mark.current !== undefined && n.mark !== mark.current) void refresh(n.at);
      mark.current = n.mark;
    }, () => undefined).finally(() => { busy.current = false; });
  }, NOW_MS);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t); }, []);
  // a booking just confirmed: the toast with the car and the Sales credit; each plays once on this screen
  useEffect(() => {
    const c = (view?.celebrations ?? []).find((x) => !partied.has(x.booking_number));
    if (!c || party) return;
    partied.add(c.booking_number); setParty(c);
    const t = setTimeout(() => setParty(null), 7000);
    return () => clearTimeout(t);
  }, [view?.celebrations, party, partied]);
  // a row of the Visitors page's list asks for its lead (by the visit or the renter): its card opens
  const pins = useMemo(() => view?.pins ?? [], [view]);
  useEffect(() => onFocus((d) => {
    const f = pins.find((x) => (d.session_id && x.session_id === d.session_id) || (d.renter_id && x.renter_id === d.renter_id) || (d.booking_number && x.booking_number === d.booking_number));
    if (!f || f.lat === null || f.lng === null || !inArea(f.lng, f.lat) || hidden.has(stageOf(f))) return false;
    setCard(f.id); setFocus({ id: f.id, lng: f.lng, lat: f.lat }); return true;
  }), [pins, hidden]);
  const counts = useMemo(() => (view ? tally(view, inArea) : null), [view]);
  const spots = useMemo(() => (view ? spotlight(view, 6) : []), [view]);
  useEffect(() => {
    if (!tv || spots.length < 2) return;
    const t = setInterval(() => setSpot((i) => i + 1), 10_000);
    return () => clearInterval(t);
  }, [tv, spots.length]);
  const byId = useMemo(() => new Map(pins.map((x) => [x.id, x])), [pins]);
  // the open card stays readable when the person leaves the site
  const [was, setWas] = useState<Pin | null>(null);
  const open = card ? byId.get(card) ?? (was?.id === card ? { ...was, online: false } : null) : null;
  const choose = useCallback((id: string | null) => { setCard(id); setWas(id ? byId.get(id) ?? null : null); }, [byId]);
  const old = behind(now - good);
  const fleetCount = view?.fleet.length ?? 0;
  const peopleFilters = filtersFor(people?.scope), peopleCounts = countPeople(people);
  const partNote = failedNote(view?.failed);
  const toggleStage = (s: Stage) => setHidden((h) => { const n = new Set(h); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  const shownPins = pins.filter((x) => !hidden.has(stageOf(x)));
  // where each dot goes: spread a little when several share a spot (the website's spread), in the area only
  const placed = useMemo(() => {
    const on = shownPins.filter((x) => x.lat !== null && x.lng !== null && inArea(x.lng, x.lat));
    const at = new Map(spread(on.map((x) => ({ id: x.id, lng: x.lng!, lat: x.lat! }))).map((x) => [x.id, x]));
    const withPhoto = photoPins(on);
    return on.map((x): DotSpec => {
      const a = at.get(x.id)!;
      const src = x.car?.photo && !x.car.photo.sample ? photoSrc(x.car.photo.variants?.filter((v) => v.width >= 96).sort((p1, p2) => p1.width - p2.width)[0]?.path ?? x.car.photo.path) : null;
      return { id: x.id, lng: a.lng, lat: a.lat, colour: colourOf(x), hot: x.band === 'hot' && isLead(x), live: x.online, fresh: isNew(x.at, NEW_MS, now), lead: isLead(x), who: x.who, known: !x.anonymous,
        photo: withPhoto.has(x.id) ? { src, initial: carLabel(x.car).initial ?? '', route: x.type === 'on_rent' || x.type === 'booking' } : undefined };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownPins, site, view?.at]);
  const dots = layers.leads ? placed : [];
  const cars = useMemo((): CarSpec[] => (view?.fleet ?? []).filter((c) => inArea(c.lng, c.lat)).map((c) => ({ id: c.vehicle_id, lng: c.lng, lat: c.lat, status: c.status, heading: c.heading,
    label: `${c.name}${c.code ? ` (${c.code})` : ''}: ${FLEET_STATUS[c.status].label}`, photo: c.photo && !c.photo.sample ? photoSrc(c.photo.path) : null })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [view?.fleet, site]);
  const peopleOnMap = useMemo((): PersonSpec[] => visiblePeople(people, offRoles).filter((x) => inArea(x.lng, x.lat)).map((x) => ({ id: x.id, lng: x.lng, lat: x.lat, colour: colourOfPerson(x), initials: initials(x.name), kind: x.kind, label: personLabel(x), job: x.reason === 'job' })), [people, offRoles]);
  const spotPin = spots.length ? spots[spot % spots.length]! : null;
  const spotFocus = useMemo(() => (spotPin && spotPin.lat !== null && spotPin.lng !== null ? { id: spotPin.id, lng: spotPin.lng, lat: spotPin.lat } : null), [spotPin]);
  const feed = [...pins].sort((a, b) => (b.at > a.at ? 1 : b.at < a.at ? -1 : 0)).slice(0, 6);

  return (
    <View testID={tv ? 'live-map-tv' : 'live-map'} style={{ gap: space.md }}>
      {tv ? <Row style={{ justifyContent: 'space-between' }}><Text style={type.h3}>{BRAND.name} <Text style={{ color: color.red }}>Live</Text></Text><Text accessibilityLabel="Time in Toronto" style={type.body}>{clockTo(now)}</Text></Row> : null}
      <View testID="lm-hero" style={s.panel}>
        {view?.failed?.includes('kpi') ? null : <Kpis k={view?.kpi} />}
        <TeamNow v={view} />
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', paddingHorizontal: space.md }}>
          <Pressable testID="lm-contact" accessibilityRole="switch" accessibilityLabel="Show contact" accessibilityState={{ checked: contact }} onPress={() => showContact(!contact)} style={s.swRow}>
            <Switch value={contact} onValueChange={showContact} trackColor={{ true: live.accent, false: live.line }} accessibilityElementsHidden importantForAccessibility="no" />
            <Text style={s.words}>Show contact</Text>
          </Pressable>
          {!tv && portal === 'admin' ? <Button label="Open TV mode" size="sm" onPress={() => ctx.open('/admin/live-map?tv=1')} /> : null}
        </Row>
        {party ? <Appear><View testID="lm-celebration"><Notice tone="ok">{celebrationText(party)}</Notice></View></Appear> : null}
        <NativeMap site={site} hq={view?.hq ?? null} dots={dots} cars={layers.fleet ? cars : []} people={layers.people ? peopleOnMap : []} focus={tv && spots.length ? spotFocus : focus} tv={tv} onSelect={choose} />
        {!tv && view && !view.failed?.includes('pins') && !placed.length ? <Text testID="lm-empty" style={[s.quiet, s.pad]}>{!pins.some((x) => x.online) ? 'Nobody on the site right now. New visitors appear here by themselves.' : hidden.size ? 'Nobody to show with these filters.' : `${pins.length} ${pins.length === 1 ? 'person has' : 'people have'} no place on this map.`}</Text> : null}
        {!tv ? (
          <View accessibilityLabel="Layers" style={[s.layers, s.pad]}>
            <Layer label="Leads" on={layers.leads} set={(v) => setLayers((l) => ({ ...l, leads: v }))} />
            <Layer label={`Fleet${fleetCount ? ` (${fleetCount}${view?.fleet_demo ? ', demo' : ''})` : ': waiting for trackers'}`} on={layers.fleet && fleetCount > 0} set={fleetCount ? (v) => setLayers((l) => ({ ...l, fleet: v })) : undefined} />
            {peopleFilters.length > 0 ? <Layer testID="lm-people-layer" label={`People (${people?.people.length ?? 0})`} on={layers.people} set={(v) => setLayers((l) => ({ ...l, people: v }))} /> : null}
            {layers.people && peopleFilters.length > 1 ? peopleFilters.filter((f) => peopleCounts[f.key] > 0 || offRoles.has(f.key)).map((f) => (
              <Layer key={f.key} testID={`lm-people-${f.key}`} label={`${f.label} (${peopleCounts[f.key]})`} on={!offRoles.has(f.key)} set={(v) => setOffRoles((h) => { const n = new Set(h); if (v) n.delete(f.key); else n.add(f.key); return n; })} />)) : null}
          </View>) : null}
        <View testID="lm-legend" accessibilityLabel={tv ? 'Stages' : 'Stages (press to hide or show)'} style={[s.legend, s.pad]}>
          {STAGES.map((x) => (
            <Pressable key={x.stage} testID={`lm-count-${x.stage}`} accessibilityRole="button" accessibilityState={{ selected: !hidden.has(x.stage) }} accessibilityLabel={`${x.label} ${counts?.byStage[x.stage] ?? 0}`}
              onPress={() => { if (!tv) toggleStage(x.stage); }} style={[s.item, hidden.has(x.stage) && { opacity: 0.4 }]}>
              <View style={[s.dot, { backgroundColor: x.colour, boxShadow: `0px 0px 6px ${x.colour}` }]} />
              <Text style={s.words}>{x.label} <Text style={{ fontFamily: font.display }}>{counts?.byStage[x.stage] ?? 0}</Text></Text>
            </Pressable>))}
          {counts && (counts.none > 0 || counts.outside > 0) ? <Text testID="lm-no-location" style={s.quiet}>{counts.none} with no location{counts.outside ? `, ${counts.outside} outside the area` : ''}</Text> : null}
        </View>
      </View>
      {err ? <Notice tone="bad">{`Not refreshed: ${err}. Trying again in 30 seconds.${old ? ` Shown as it was ${old} ago.` : ''}`}</Notice> : old ? <Notice tone="warn">{`The site is busy. Shown as it was ${old} ago.`}</Notice> : partNote ? <View testID="lm-failed"><Notice tone="warn">{partNote}</Notice></View> : null}
      {open ? <PinCard p={open} now={now} contact={!!view?.contact} onClose={() => choose(null)} tv={tv} portal={portal} ctx={ctx} /> : null}
      {layers.fleet && fleetCount > 0 && !tv ? (
        <Card><H3>Fleet</H3>{view!.fleet.map((c) => <Text key={c.vehicle_id} style={type.small}>{`${c.name}${c.code ? ` (${c.code})` : ''}: ${({ on_rent: 'On rent', available: 'Available', in_service: 'In service' })[c.status]}${c.speed ? `, ${Math.round(c.speed)} km/h` : ''}`}</Text>)}</Card>) : null}
      {tv ? (
        <>
          <Card testID="lm-spotlight"><H3>Hottest lead</H3>
            {spots.length ? <Spotlight p={spots[spot % spots.length]!} /> : <Text testID="lm-spot-empty" style={type.small}>No hot leads right now</Text>}</Card>
          <Card><H3>Live</H3>
            <View testID="lm-cards">{feed.map((x) => (
              <Pressable key={`${x.id}:${x.at}`} testID="lm-feed-row" accessibilityRole="button" onPress={() => choose(x.id)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colourOf(x) }} />
                <Text style={[type.body, { flex: 1 }]}><Bold>{x.who}</Bold> · {verbOf(x)}{x.city && !x.anonymous ? ` · ${x.city}` : ''}</Text><Small>{shortAgo(x.at, now)}</Small>
              </Pressable>))}</View></Card>
        </>) : null}
      {tv ? <Filmstrip pins={onTheRoad(pins, now)} onOpen={choose} /> : null}
      {!embedded && layers.leads ? <LeadTable pins={shownPins} now={now} cap={view && view.pins.length >= view.cap ? view.cap : null} open={ctx.open}
        onLocate={(x) => { choose(x.id); setFocus({ id: x.id, lng: x.lng!, lat: x.lat! }); }} /> : null}
      <Small>Score: the points of the signals added up, at most 100 (60 or more is hot).</Small>
    </View>
  );
};

function TeamNow({ v }: { v: MapView | null | undefined }) {
  if (!v || (!v.working.length && !v.leaderboard.length)) return null;
  return (
    <View testID="lm-team" style={[s.pad, { gap: space.sm }]}>
      {v.working.length > 0 ? <View accessibilityLabel="Working now"><Text style={s.head}>Working now ({v.working.length})</Text>
        {v.working.map((w) => <Text key={`${w.name}-${w.since}`} style={s.words}>{w.name} <Text style={s.quiet}>{w.role}, since {clockTo(w.since)}</Text></Text>)}</View> : null}
      {v.leaderboard.length > 0 ? <View accessibilityLabel="Sales this week"><Text style={s.head}>Sales this week</Text>
        {v.leaderboard.map((l, i) => <Text key={l.name} style={s.words}>{`${i + 1}. ${l.name} `}<Text style={s.quiet}>{l.bookings} booking{l.bookings === 1 ? '' : 's'}</Text></Text>)}</View> : null}
    </View>
  );
}

function Layer({ label, on, set, testID }: { label: string; on: boolean; set?: (v: boolean) => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: !set }} disabled={!set} onPress={() => set?.(!on)} style={s.layer}>
      <Switch value={on} disabled={!set} onValueChange={set} accessibilityElementsHidden importantForAccessibility="no" />
      <Text style={[s.words, { flexShrink: 1 }]}>{label}</Text>
    </Pressable>
  );
}

function Kpis({ k }: { k: Kpi | undefined }) {
  // the one change that is cheap from the read: requests today against yesterday to the same hour
  const d = k && typeof k.requests_yesterday === 'number' ? k.requests_today - k.requests_yesterday : null;
  const delta = d === null ? null : `${d > 0 ? `+${d}` : d < 0 ? `${d}` : 'same as'} vs yesterday`;
  const items: Array<[string, string, string | null]> = [
    ['On site now', String(k?.active_now ?? 0), null], ['Requests today', String(k?.requests_today ?? 0), delta], ['On rent now', String(k?.on_rent_now ?? 0), k?.not_recorded ? `${k.not_recorded} more, no check-in recorded` : null],
    ['Collected this month', k?.collected_month_cents === null || k?.collected_month_cents === undefined ? '' : compactMoney(k.collected_month_cents), null]
  ];
  return (
    <View testID="lm-kpis" accessibilityLabel="Today at a glance" style={[s.pad, { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md }]}>
      {items.filter(([, v]) => v !== '').map(([label, v, sub]) => (
        <View key={label} style={{ width: '50%', paddingRight: space.sm }}>
          <Text style={[type.h2, { marginTop: 0, marginBottom: 0, color: live.text }]}>{v}</Text><Text style={s.head}>{label}</Text>{sub ? <Text style={[s.quiet, sub.startsWith('+') ? { color: live.up } : sub.startsWith('-') ? { color: live.down } : null]}>{sub}</Text> : null}
        </View>))}
    </View>
  );
}

const Score = ({ p }: { p: Pin }) => <View accessibilityLabel={`Score ${p.score} of 100`}><Badge label={String(p.score)} tone={isLead(p) && p.band === 'hot' ? 'red' : isLead(p) && p.band === 'warm' ? 'dark' : 'muted'} /></View>;

function Spotlight({ p }: { p: Pin }) {
  // why they are the hottest lead: their three strongest signals
  const why = [...p.signals].sort((a, b) => b.points - a.points).slice(0, 3);
  return (
    <Appear><View testID="lm-spot-card" style={{ gap: space.xs }}>
      <Row><Score p={p} /><View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{p.who}</Text>
        <Small>{TYPE[p.type].short}{p.city && !p.anonymous ? ` · ${p.city}` : ''}{p.car ? ` · ${p.car.name}` : ''}</Small></View></Row>
      {why.length > 0 ? <Group label="Why">{why.map((x, i) => <Text key={i} style={type.small}><Bold>+{x.points}</Bold> {x.label}</Text>)}</Group> : null}
    </View></Appear>
  );
}

/** On the road (TV): the cars on rent now and those picked up today, photo, car, renter (masked), due back. */
function Filmstrip({ pins, onOpen }: { pins: Pin[]; onOpen: (id: string) => void }) {
  const photo = usePhoto();
  const when = (iso: string | null) => (iso ? weekdayClockTo(iso) : '');
  return (
    <Card testID="lm-film"><H3>On the road {pins.length}</H3>
      {pins.length ? pins.map((x) => {
        const car = carLabel(x.car), ph = x.car?.photo && !x.car.photo.sample ? photo(x.car.photo.path) : null;
        return (
          <Pressable key={x.id} testID="lm-film-card" accessibilityRole="button" accessibilityLabel={`${car.name}, ${x.who}: open the card`} onPress={() => onOpen(x.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 }}>
            {ph ? <Image source={{ uri: ph }} style={{ width: 64, height: 44, borderRadius: 6 }} /> : <View style={{ width: 64, height: 44, borderRadius: 6, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' }}><Text style={type.small}>{car.initial ?? ''}</Text></View>}
            <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{car.name}</Text><Small>{x.who} · {x.type === 'on_rent' ? `back ${when(x.return_at)}` : `pickup ${when(x.pickup_at)}`}</Small></View>
          </Pressable>);
      }) : <Small>No car on the road today yet.</Small>}
    </Card>
  );
}

/** The detail card (Release 26): who, what they did, the score and every signal, the car, the city and the time, the
 * phone and email when "Show contact" is on, and a link into Admin. */
function PinCard({ p, now, contact, onClose, tv, portal, ctx }: { p: Pin; now: number; contact: boolean; onClose: () => void; tv: boolean; portal: 'admin' | 'staff'; ctx: ClientCtx }) {
  const open = ctx.open;
  const photo = usePhoto();
  const src = p.car?.photo && !p.car.photo.sample ? photo(p.car.photo.path) : null, go = portal === 'staff' ? staffHref(p) : adminHref(p);
  return (
    <Appear><Card testID="lm-detail" label={`${p.name ?? p.who}, ${TYPE[p.type].label}`} style={{ borderLeftWidth: 4, borderLeftColor: colourOf(p) }}>
      <Row style={{ justifyContent: 'space-between' }}><Text style={[type.label, { color: colourOf(p) }]}>{TYPE[p.type].label}</Text><Button label="Close" variant="ghost" onPress={onClose} /></Row>
      <Row><Score p={p} /><View style={{ flex: 1 }}><Text testID="lm-detail-name" style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{p.name ?? p.who}</Text>
        <Small>{[roleLabel(p.roles), p.detail, p.city && !p.anonymous ? p.city : null].filter(Boolean).join(' · ')}</Small></View></Row>
      <Small>{timeLine(p, now)}</Small>
      {p.signals.length > 0 ? <Group label="Signals">{p.signals.slice(0, 6).map((x, i) => <Text key={i} style={type.small}><Bold>+{x.points}</Bold> {x.label}</Text>)}</Group> : null}
      {p.car ? (
        <Row>{src ? <Image source={{ uri: src }} style={{ width: 96, height: 64, borderRadius: 6 }} /> : null}
          <Text style={[type.small, { flex: 1 }]}>{CAR_HOW[p.car.how] ?? 'Last viewed'} {p.car.name}{p.car.daily_cents ? ` · ${money(p.car.daily_cents).replace(/\.00$/, '')}/day` : ''}</Text></Row>) : null}
      {contact ? ((p.phone || p.email) ? (
        <Group testID="lm-detail-contact">
          {p.phone ? (tv ? <Text style={type.body}>{p.phone}</Text> : <ContactButtons p={{ phone: p.phone, name: p.name ?? p.who, booking: p.booking_number, look: 'link', testId: 'lm-contact' }} kids={p.phone} ctx={ctx} />) : null}
          {p.email ? <Lnk label={p.email} onPress={() => void Linking.openURL(`mailto:${p.email}`)} /> : null}
        </Group>) : null)
        : !p.anonymous ? <Small>Phone and email hidden. Turn on Show contact to see them.</Small> : null}
      {!tv && p.online && p.session_id ? <Button label="Chat" testID="lm-chat" onPress={() => open(`${portal === 'admin' ? '/admin' : '/staff'}/visitors?id=${encodeURIComponent(p.session_id!)}&chat=1`)} /> : null}
      {!tv && go ? <Button label={go.label} variant="outline" testID="lm-detail-link" onPress={() => open(go.href)} /> : null}
      {tv && go ? <Small>{go.label.replace(/^Open /, 'In Admin: ')}</Small> : null}
    </Card></Appear>
  );
}

type SortKey = 'stage' | 'who' | 'city' | 'score' | 'reason' | 'car' | 'at';
const STAGE_ORDER: Record<Stage, number> = { booked: 0, progress: 1, site: 2, played: 3, past: 4 };
const SORTS: Array<[SortKey, string]> = [['stage', 'Stage'], ['who', 'Name'], ['city', 'City'], ['score', 'Score'], ['reason', 'Top reason'], ['car', 'Car'], ['at', 'Last seen']];
function LeadTable({ pins, now, cap, open, onLocate }: { pins: Pin[]; now: number; cap: number | null; open: (h: string) => void; onLocate: (p: Pin) => void }) {
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: 'at', desc: true });
  const [sel, setSel] = useState<string | null>(null);
  const rows = useMemo(() => {
    const val = (p: Pin): string | number => {
      switch (sort.k) {
        case 'stage': return STAGE_ORDER[stageOf(p)] * 10 + Object.keys(TYPE).indexOf(p.type);
        case 'who': return (p.name ?? p.who).toLowerCase();
        case 'city': return (p.city ?? '~').toLowerCase();
        case 'score': return p.score;
        case 'reason': return reasonOf(p.signals).toLowerCase();
        case 'car': return (p.car?.name ?? '~').toLowerCase();
        default: return p.online ? '9' : p.at;
      }
    };
    return [...pins].sort((a, b) => { const x = val(a), y = val(b); const c = x < y ? -1 : x > y ? 1 : 0; return sort.desc ? -c : c; });
  }, [pins, sort]);
  if (!pins.length) return <Small>No leads in the last 30 days yet. Visitors on the site, games, forms, requests and bookings show here as they happen.</Small>;
  return (
    <View testID="lm-table" style={{ gap: space.sm }}>
      <Text style={type.small}>Leads: {pins.length}{cap ? `, the newest ${cap}` : ''}, the last 30 days and everything current. Press a row for its signals.</Text>
      <Group label="Sort leads">{SORTS.map(([k, l]) => <Chip key={k} label={`${l}${sort.k === k ? (sort.desc ? ' ↓' : ' ↑') : ''}`} on={sort.k === k} onPress={() => setSort((s) => ({ k, desc: s.k === k ? !s.desc : k === 'score' || k === 'at' }))} />)}</Group>
      {<CarList rows={rows}>{(p) => {
        const isOpen = sel === p.id, href = p.booking_number ? `/admin/bookings/${encodeURIComponent(p.booking_number)}` : p.owner_id && p.roles.includes('owner') && !p.roles.includes('renter') ? `/admin/owners/${p.owner_id}` : p.renter_id ? `/admin/renters/${p.renter_id}` : null;
        return (
          <Card key={p.id} testID="lm-card" label={`${p.name ?? p.who}, ${TYPE[p.type].short}`} onPress={() => setSel(isOpen ? null : p.id)} style={{ borderLeftWidth: 4, borderLeftColor: colourOf(p) }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={[type.label, { color: colourOf(p) }]}>{TYPE[p.type].short}</Text>
              <Row><Score p={p} /><Text style={[type.small, p.online ? { color: color.ok } : null]}>{p.online ? 'now' : shortAgo(p.at, now)}</Text></Row>
            </Row>
            <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{p.name ?? p.who}</Text>
            <Small>{[p.city, reasonOf(p.signals), p.car?.name].filter(Boolean).join(' · ')}</Small>
            {isOpen ? (
              <View style={{ gap: space.xs, marginTop: space.sm }}>
                <Text style={type.small}>{[p.detail, p.phone, p.email, p.city].filter(Boolean).join(' · ')}</Text>
                {p.intent && p.intent.label !== 'unknown' ? <Text testID="lm-intent" style={type.small}><Bold>Intent:</Bold> {intentLine(p.intent)}</Text> : null}
                <Group label="Signals">{p.signals.map((s, i) => <Text key={i} style={type.small}><Bold>+{s.points}</Bold> {s.label}</Text>)}</Group>
                <Small>{p.car ? `${CAR_HOW[p.car.how] ?? 'Last viewed'}: ${p.car.name}${p.car.daily_cents ? `, ${money(p.car.daily_cents).replace(/\.00$/, '')}/day` : ''}. ` : ''}{p.precision ? PRECISION_WORDS[p.precision] : 'No location'}.</Small>
                {p.lat !== null && p.lng !== null && inArea(p.lng, p.lat) ? <Lnk label="Show on the map" onPress={() => onLocate(p)} /> : null}
                {href ? <Lnk label={p.booking_number ? `Open ${p.booking_number}` : href.startsWith('/admin/owners') ? 'Open the owner' : 'Open the renter'} onPress={() => open(href)} /> : null}
              </View>) : null}
          </Card>);
      }}</CarList>}
    </View>
  );
}

const s = StyleSheet.create({
  panel: { backgroundColor: live.bg, borderRadius: radius.lg, overflow: 'hidden', paddingVertical: space.md, gap: space.md },
  pad: { paddingHorizontal: space.md },
  words: { ...type.small, color: live.text },
  quiet: { ...type.small, color: live.quiet },
  head: { ...type.small, color: live.quiet, textTransform: 'uppercase', letterSpacing: 1 },
  swRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  layers: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  layer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, maxWidth: '100%', paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: live.line, backgroundColor: live.chip },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  dot: { width: 9, height: 9, borderRadius: 5 }
});
