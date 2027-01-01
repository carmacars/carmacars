// Mirrors web/src/features/live/LiveVisitors.tsx (LiveVisitors): who is on the site now, the buying signals, the most viewed cars.
import { newestFirst } from '@/ui/clients/common/rules';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Appear, Badge, Busy, Button, Card, Check, Field, H3, Notice, Pair, Row, Small, Wrap } from '@/ui/kit';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { ACTION_WORDS, agoWords, clock, EVENT_WORDS, GROUP_WORDS, STRENGTH_WORDS, liveWithoutContact, personPages, roleLabel, type LiveCfg, type LiveData, type SessionDetail, type Signal, type Visitor } from './_web';
import { Bold, Lnk, Pick, Tag, useOps, usePoll, sentence } from './_kit';
import { showOnMap, useContact } from './_live';
import { WatchPage } from './Lens';
import { CarList } from '../common/car-filter';

// Admin > Today > Live visitors and the assistants' My work > Live visitors (migration 0060). Refreshed every 15 seconds
// while the app is in front, and at once when it is shown again. 0086: each visit has a booking likelihood (0 to 100) with its
// top reasons, the list is sorted by it, every signal says why and how strong it is, and the suggested action is one tap:
// invite to chat with the suggested message, send a discount code, assign to Sales, suggest a similar free car.
const BAND_WORDS = { hot: 'Hot', warm: 'Warm', cold: 'Cold' } as const;
const BAND_COLOUR = { hot: color.red, warm: color.warn, cold: color.muted } as const;
const REFRESH_MS = 15_000;

/** Release 26: what a live visit is, for its icon and its line (the same words as the map's lead types). */
export function liveKind(v: Visitor): { key: 'chat' | 'form' | 'draft' | 'known' | 'visitor'; label: string } {
  if (v.chat) return { key: 'chat', label: 'In a chat' };
  if (v.captured?.done) return { key: 'form', label: 'Form sent' };
  if (v.captured) return { key: 'draft', label: 'Unfinished form' };
  if (v.known || v.renter_id || v.roles?.length) return { key: 'known', label: roleLabel(v.roles) ?? 'Known customer' };
  return { key: 'visitor', label: 'On the site now' };
}
const sourceOf = (v: Visitor) => v.utm_source || v.referrer || (v.from_ad ? 'an ad' : 'direct');

export const LiveVisitors: ClientComp<{ initial: LiveData; portal: 'admin' | 'va'; inVisitors?: boolean; openId?: string; /** REQ-1305: opened from the map's Chat */ openChat?: boolean }> = ({ p, ctx }) => {
  const { liveRead } = useOps();
  const inVisitors = p.inVisitors ?? false;
  const portal = p.portal;
  const contactOn = useContact();
  const contact = inVisitors ? contactOn : true;
  const [raw, setData] = useState(p.initial);
  const [kind, setKind] = useState('');
  const [city, setCity] = useState('');
  const [source, setSource] = useState('');
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(p.openId ?? null);
  const [sort, setSort] = useState<'score' | 'recent'>('score');
  const [only, setOnly] = useState(false);
  const [alert, setAlert] = useState<Visitor | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const refresh = useCallback(async () => {
    try {
      const d = await liveRead<LiveData>('live_visitors', inVisitors ? { contact: contact ? '1' : '0' } : {});
      setData(contact ? d : liveWithoutContact(d)); setErr('');
    } catch (e) { setErr(sentence(e, 'Could not refresh')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inVisitors, contact]);
  // Show contact turned on or off: asked for again at once
  useEffect(() => { if (inVisitors) void refresh(); }, [inVisitors, contact, refresh]);
  usePoll(() => void refresh(), REFRESH_MS);
  const data = useMemo(() => (contact ? raw : liveWithoutContact(raw)), [raw, contact]);
  const cfg: LiveCfg = data.cfg ?? { hot: 60, warm: 30, notify_hot: false, discount: { enabled: false, percent: 0, days: 0, can: false }, is_admin: false, quiet: false, me: null, alerts: false };

  // a visitor who turned hot since this screen opened: an alert here
  useEffect(() => {
    if (!seen.current) { seen.current = new Set(data.now.filter((v) => v.band === 'hot').map((v) => v.id)); return; }
    if (!cfg.notify_hot) return;
    const fresh = data.now.filter((v) => v.band === 'hot' && !seen.current!.has(v.id));
    if (!fresh.length) return;
    for (const v of fresh) seen.current.add(v.id);
    setAlert(fresh[0]!);
  }, [data, cfg.notify_hot]);

  const rows = useMemo(() => {
    const list = data.now.filter((v) => (!only || v.band === 'hot' || v.band === 'warm') && (!kind || liveKind(v).key === kind) && (!city || v.city === city) && (!source || sourceOf(v) === source));
    return sort === 'recent' ? [...list].sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at)) : list;
  }, [data.now, sort, only, kind, city, source]);
  const cities = useMemo(() => [...new Set(data.now.map((v) => v.city).filter((c): c is string => !!c))].sort(), [data.now]);
  const sources = useMemo(() => [...new Set(data.now.map(sourceOf))].sort(), [data.now]);
  const chatHref = portal === 'admin' ? '/admin/visitors?view=chat' : '/staff/visitors?view=chat';
  const known = data.now.filter((v) => v.known).length;
  const hotNow = data.now.filter((v) => v.band === 'hot').length;
  const visitorsToday = data.today.visitors ?? data.today.sessions;
  const untracked = data.today.untracked ?? 0;
  const tile = (k: string, v: string | number, s?: string, id?: string) => (
    <View key={k} style={{ flexGrow: 1, width: '45%', backgroundColor: color.field, borderRadius: 12, padding: space.md }}>
      <Text style={type.small}>{k}</Text><Text testID={id} style={[type.h2, { marginTop: 0, marginBottom: 0 }]}>{v}</Text>{s ? <Text style={type.small}>{s}</Text> : null}
    </View>);
  return (
    <View testID="live-visitors" style={{ gap: space.md }}>
      {inVisitors ? (
        <View testID="lv-stats" style={{ gap: 2 }}>
          <Text style={type.body}><Text testID="live-count" style={{ fontFamily: font.semi }}>{data.now.length}</Text> live now</Text>
          <Text style={type.body}><Text testID="visitors-today" style={{ fontFamily: font.semi }}>{visitorsToday}</Text> visitors today ({data.today.sessions} visit{data.today.sessions === 1 ? '' : 's'})</Text>
          <Text style={type.body}><Text testID="hot-count" style={{ fontFamily: font.semi }}>{hotNow}</Text> hot now</Text>
          <Text style={type.body}><Bold>{known}</Bold> known customer{known === 1 ? '' : 's'} now</Text>
          <Text style={type.body}><Bold>{data.today.chats}</Bold> chat{data.today.chats === 1 ? '' : 's'} today</Text>
        </View>
      ) : (
        <Wrap>
          {tile('Live now', data.now.length, `on the site in the last ${data.live_minutes} min`, 'live-count')}
          {tile('Visitors today', visitorsToday, `${data.today.sessions} visit${data.today.sessions === 1 ? '' : 's'}, ${data.today.known} known, ${data.today.hot ?? 0} hot`, 'visitors-today')}
          {tile('Hot now', hotNow, `likelihood ${cfg.hot} or more`, 'hot-count')}
          {tile('Known customers now', known)}
          {tile('Chats today', data.today.chats)}
          <Lnk label="Open the chats" onPress={() => ctx.open(chatHref)} />
        </Wrap>
      )}
      {!data.tracking ? <View testID="live-untracked"><Notice tone="warn">Live visitors is off in Program settings: nothing is recorded, so nobody is counted here.</Notice></View>
        : untracked > 0 ? <Text testID="live-untracked" style={type.small}>Not counted: {untracked} visitor{untracked === 1 ? '' : 's'} today chose necessary cookies only, so their visits are not recorded. Visitors who have not answered the cookie banner (where we ask first) are not counted either.</Text> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {alert ? (
        <Appear><View testID="hot-alert" style={{ backgroundColor: color.redSoft, borderRadius: 12, padding: space.md, gap: space.xs }}>
          <Text style={type.body}><Bold>Hot visitor: {alert.who}</Bold> {alert.score}</Text>
          <Small>{(alert.reasons ?? []).map((r) => r.label).join(', ')}</Small>
          <Row><Lnk label="Show" onPress={() => setOpen(alert.id)} /><Button label="Dismiss" variant="ghost" onPress={() => setAlert(null)} /></Row>
        </View></Appear>) : null}
      <Card>
        <H3>On the site now</H3>
        <Pick label="Sort" value={sort} options={[['score', 'Booking likelihood'], ['recent', 'Most recent']]} onChange={setSort} testID="lv-sort" />
        <Check sw label="Hot and warm only" on={only} onChange={setOnly} />
        {inVisitors ? (
          <>
            <Pick label="Type" value={kind} options={[['', 'Everyone'], ['chat', 'In a chat'], ['form', 'Form sent'], ['draft', 'Unfinished form'], ['known', 'Known customer'], ['visitor', 'Other visitors']]} onChange={setKind} testID="lv-kind" />
            <Pick label="City" value={city} options={[['', 'Any'], ...cities.map((c) => [c, c] as [string, string])]} onChange={setCity} testID="lv-city" />
            <Pick label="Source" value={source} options={[['', 'Any'], ...sources.map((c) => [c, c.length > 32 ? `${c.slice(0, 31)}…` : c] as [string, string])]} onChange={setSource} testID="lv-source" />
          </>) : null}
        {cfg.is_admin && portal === 'admin' ? <Lnk label="Signal settings" testID="signal-settings-link" onPress={() => ctx.open('/admin/live/signals')} /> : null}
        <Small>Updated {clock(data.at)}</Small>
        {!rows.length ? <Small>{data.now.length ? (only && !kind && !city && !source ? 'No hot or warm visitor right now.' : 'Nobody matches these filters right now.') : 'Nobody right now. Visitors who accepted analytics, known customers on their booking pages and anyone in a chat appear here.'}</Small>
          : rows.map((v) => <VisitorRow key={v.id} write={!!p.openChat && p.openId === v.id} v={v} cfg={cfg} portal={portal} open={open === v.id} onToggle={() => setOpen(open === v.id ? null : v.id)} onChat={refresh} inVisitors={inVisitors} contact={contact} openHref={ctx.open} />)}
      </Card>
      <Card testID="hot-today">
        <H3>Hot visitors today</H3>
        {!data.hot?.length ? <Small>No hot visitor yet today.</Small> : data.hot.map((h) => (
          <View key={h.id} style={{ paddingVertical: space.xs }}>
            <Row style={{ flexWrap: 'wrap' }}><Badge label={String(h.score)} tone="red" />
              {portal === 'admin' && personPages(h)[0] ? <Lnk label={h.who} onPress={() => ctx.open(personPages(h)[0]!.href)} /> : <Text style={type.body}>{h.who}</Text>}
              <Small>{agoWords(h.hot_at)}{h.online ? ', on the site now' : ''}{h.acted ? ', acted on' : ''}</Small></Row>
            <Small>{h.reasons.map((r) => r.label).join(', ')}</Small>
          </View>))}
      </Card>
      <Card testID="live-signals">
        <H3>Signals in the last 24 hours</H3>
        {!data.signals.length ? <Small>No signals yet.</Small> : newestFirst(data.signals, 'at').map((s, i) => (
          <View key={`${s.kind}-${i}`} style={{ paddingVertical: space.xs }}>
            <Row style={{ flexWrap: 'wrap' }}><SignalBadge s={s} /><Text style={type.small}>{s.who}</Text><Small>{agoWords(s.at)}</Small></Row>
            {s.why && s.why !== s.label ? <Small>{s.why}</Small> : null}
            {s.task_id ? <Small>follow-up task raised</Small> : null}
          </View>))}
      </Card>
      <Card testID="most-viewed">
        <H3>Most viewed cars (7 days)</H3>
        {!data.most_viewed.length ? <Small>No car views yet.</Small> : <CarList rows={data.most_viewed}>{(c) => (
          <View key={c.vehicle_id} style={{ paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line }}>
            {portal === 'admin' ? <Lnk label={c.car} onPress={() => ctx.open(`/admin/vehicles/${c.vehicle_id}`)} /> : <Text style={[type.body, { color: color.ink }]}>{c.car}</Text>}
            <Pair k="Today" v={String(c.views_today)} /><Pair k="7 days" v={String(c.views_7d)} /><Pair k="Looking now" v={String(c.looking_now)} />
            <Pair k="Prices shown" v={String(c.quotes_7d ?? 0)} /><Pair k="Requests" v={String(c.requests_7d)} />{c.compared?.car ? <Pair k="Most compared with" v={c.compared.car} /> : null}
          </View>)}</CarList>}
      </Card>
    </View>
  );
};

// 0190: staff name a visitor once they learn who it is. The name is kept for the browser (every later visit), shows on
// Live visitors, Visitor history and Live chat, and is never shown to the visitor. A phone makes a Quo contact.
function NameForm({ v, onDone, contact = true }: { v: Visitor; onDone: (msg: string) => void; contact?: boolean }) {
  const { liveDo } = useOps();
  const l = v.label ?? null;
  const [name, setName] = useState(l?.name ?? '');
  const [phone, setPhone] = useState(l?.phone ?? '');
  const [email, setEmail] = useState(l?.email ?? '');
  const [note, setNote] = useState(l?.note ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (remove: boolean) => {
    setBusy(true); setErr('');
    try {
      await liveDo('live_name', remove ? { session_id: v.id, remove: true } : { session_id: v.id, name, phone, email, note });
      onDone(remove ? 'Name removed.' : `Named ${name.trim()}. Every visit from this browser shows the name.`);
    } catch (e) { setErr(sentence(e, 'That did not work')); } finally { setBusy(false); }
  };
  // Release 26: with Show contact off the form has no phone or email to show, so a name with them waits for the switch
  if (!contact && l) return <Text testID="name-form" style={type.small}>Turn on <Bold>Show contact</Bold> above the map to change this name and its phone and email.</Text>;
  return (
    <View testID="name-form">
      <Small>Only staff see this name. A phone number also saves them as a contact in Quo.</Small>
      <Field label="Name" maxLength={120} autoComplete="off" value={name} onChangeText={setName} />
      <Field label="Phone (optional)" keyboardType="phone-pad" maxLength={30} value={phone} onChangeText={setPhone} />
      <Field label="Email (optional)" keyboardType="email-address" autoCapitalize="none" maxLength={254} value={email} onChangeText={setEmail} />
      <Field label="Note (optional)" maxLength={500} value={note} placeholder="For example: asked about the van by phone" onChangeText={setNote} />
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
      <Wrap>
        <Button label="Save the name" busy={busy} disabled={!name.trim()} hint={!name.trim() ? 'Enter the name first' : undefined} onPress={() => void send(false)} testID="name-save" />
        {l ? <Button label="Remove the name" variant="outline" disabled={busy} onPress={() => void send(true)} testID="name-remove" /> : null}
      </Wrap>
    </View>
  );
}

function SignalBadge({ s }: { s: Signal }) {
  const st = s.strength ?? 0;
  return <View testID="signal-badge" style={{ maxWidth: '100%' }} accessibilityLabel={st > 0 ? `${s.label}, ${STRENGTH_WORDS[st]} signal` : s.label}><Tag tone={st >= 3 ? 'red' : st === 2 ? 'amber' : 'light'} label={`${st > 0 ? `${'●'.repeat(st)}${'○'.repeat(3 - st)} ` : ''}${s.label}`} /></View>;
}

function VisitorRow({ v, cfg, portal, open, onToggle, onChat, inVisitors = false, contact = true, openHref, write = false }: { v: Visitor; cfg: LiveCfg; portal: 'admin' | 'va'; open: boolean; onToggle: () => void; onChat: () => void;
  inVisitors?: boolean; contact?: boolean; openHref: (h: string) => void; /** opens with the message box */ write?: boolean }) {
  const { liveRead, liveDo } = useOps();
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [composing, setComposing] = useState(write && !v.chat);
  const [naming, setNaming] = useState(false);
  const [text, setText] = useState(() => (write ? (v.suggested?.message ?? '').replaceAll('{staff}', cfg.me ?? '') : ''));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void liveRead<SessionDetail>('live_session', inVisitors ? { id: v.id, contact: contact ? '1' : '0' } : { id: v.id }).then((d) => { if (live) setDetail(d); }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, v.id, v.last_seen_at, inVisitors, contact]);
  const chatHref = portal === 'admin' ? '/admin/visitors?view=chat' : '/staff/visitors?view=chat';
  const sug = v.suggested ?? null;
  const preview = (sug?.message ?? '').replaceAll('{staff}', cfg.me ?? '');
  const act = async (f: () => Promise<string>) => {
    setBusy(true);
    try { setMsg(await f()); onChat(); } catch (er) { setMsg(sentence(er, 'That did not work')); } finally { setBusy(false); }
  };
  const invite = (body: string, kind?: string) => act(async () => { const r = await liveDo<{ number: string }>('live_invite', { session_id: v.id, body, kind }); return `Chat ${r.number} started. The visitor sees your message.`; });
  const discount = () => act(async () => { const r = await liveDo<{ number: string; code: string }>('live_discount', { session_id: v.id, kind: sug?.kind }); return `Code ${r.code} sent in chat ${r.number}.`; });
  const assign = () => act(async () => { const r = await liveDo<{ name: string | null }>('live_assign', { session_id: v.id, kind: sug?.kind }); return r.name ? `Assigned to ${r.name}, with a task.` : 'A task is waiting for Sales.'; });
  const similar = async () => {
    setBusy(true);
    try { const r = await liveRead<{ message: string; cars: unknown[] }>('live_similar', { session_id: v.id }); setText(r.message); setComposing(true); setMsg(r.cars.length ? 'Check the message, then press Send.' : 'No similar car is available for those dates.'); }
    catch (er) { setMsg(sentence(er, 'That did not work')); } finally { setBusy(false); }
  };
  const [watching, setWatching] = useState(false);
  const band = v.band ?? null;
  const k = liveKind(v);
  const locate = () => { if (!showOnMap({ session_id: v.id, renter_id: v.renter_id })) setMsg('This visit has no place on the map.'); };
  return (
    <Appear><View testID="live-row" accessibilityLabel={`${v.who}, ${k.label}`} style={{ paddingVertical: space.md, borderTopWidth: 1, borderTopColor: color.line, borderLeftWidth: band ? 4 : 0, borderLeftColor: band ? BAND_COLOUR[band] : undefined, paddingLeft: band ? space.sm : 0, gap: space.xs }}>
      {inVisitors ? <Pressable accessibilityRole="button" accessibilityLabel={`${v.who}: show on the map`} testID="lv-avatar" onPress={locate} hitSlop={8}><Text style={[type.eyebrow, { color: color.muted }]}>{k.label}</Text></Pressable> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        {typeof v.score === 'number' && band ? <View testID="score" accessibilityLabel={`Booking likelihood ${v.score} of 100, ${BAND_WORDS[band].toLowerCase()}`}><Tag tone={band === 'hot' ? 'red' : band === 'warm' ? 'amber' : 'light'} label={`${v.score} ${BAND_WORDS[band]}`} /></View> : null}
        <Text testID="live-who" style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{v.who}</Text>
        {v.known ? <Tag tone="dark" label={roleLabel(v.roles) ?? 'Known'} /> : null}
        {v.label ? <Tag label={v.label.source === 'renter' && (!v.roles?.length || v.roles.includes('renter')) ? 'Booked' : 'Named'} /> : null}
        {v.audience === 'owner' ? <Tag label="Owner" /> : null}
        {v.assigned ? <View testID="assigned"><Tag label={`With ${v.assigned.name.split(' ')[0]}`} /></View> : null}
      </Row>
      {portal === 'admin' ? <Wrap>{personPages(v).map((x) => <Lnk key={x.href} label={x.label} onPress={() => openHref(x.href)} />)}</Wrap> : null}
      {v.last_action ? <Small>{ACTION_WORDS[v.last_action.action as keyof typeof ACTION_WORDS]?.replace('Invite to chat', 'Invited') ?? v.last_action.action} by {v.last_action.by}, {agoWords(v.last_action.at)}</Small> : null}
      <Text style={type.body}><Text style={{ color: color.muted }}>Now on </Text>{v.current_page ?? 'the site'}{v.car ? `: ${v.car}` : ''}{v.booking_number ? ` (${v.booking_number})` : ''}
        {v.others_on_car ? <Text style={{ fontFamily: font.semi }}>{` · ${v.others_on_car} other${v.others_on_car === 1 ? '' : 's'} on this car now`}</Text> : null}
        <Text style={{ color: color.muted }}>{` · ${v.page_views} page${v.page_views === 1 ? '' : 's'} this visit${v.cars_viewed ? `, ${v.cars_viewed} car${v.cars_viewed === 1 ? '' : 's'}` : ''} · visit ${v.visit_number}`}</Text></Text>
      <Small>{[v.device, v.city, v.referrer ? `from ${v.referrer}` : null, v.utm_source ? `campaign ${v.utm_source}${v.utm_campaign ? `/${v.utm_campaign}` : ''}` : null, v.from_ad ? 'from an ad' : null].filter(Boolean).join(' · ')} · since {clock(v.started_at)}</Small>
      {(v.reasons?.length ?? 0) > 0 ? <Text testID="reasons" style={type.small}><Text style={{ color: color.muted }}>Why: </Text>{v.reasons!.map((r) => r.why || r.label).join(' · ')}</Text> : null}
      {v.captured ? (
        <Text testID="live-captured" style={type.small}><Text style={{ color: color.muted }}>Typed into the {v.captured.form}{v.captured.done ? '' : ', not sent'}: </Text>{[v.captured.name, v.captured.email, v.captured.phone].filter(Boolean).join(', ')}
          {v.captured.email && v.captured.email_confirmed === false ? '  Email not confirmed' : ''}</Text>) : null}
      {v.captured?.renter_id && portal === 'admin' && !v.renter_id && !v.roles?.length ? <Lnk label="Renter page" onPress={() => openHref(`/admin/renters/${v.captured!.renter_id}`)} /> : null}
      {v.label && (v.label.phone || v.label.email || v.label.note) ? <Text testID="live-label" style={type.small}><Text style={{ color: color.muted }}>{v.label.by ? `Named by ${v.label.by}` : 'Named'}: </Text>{[v.label.phone, v.label.email, v.label.note].filter(Boolean).join(' · ')}</Text> : null}
      {v.signals.length > 0 ? <Wrap>{v.signals.map((s, i) => <SignalBadge key={i} s={s} />)}</Wrap> : null}
      <Wrap>
        {v.chat ? <Button label={`Open chat ${v.chat.number}`} variant="outline" onPress={() => openHref(`${chatHref}&id=${v.chat!.id}`)} />
          : <Button label="Start a chat" onPress={() => setComposing(!composing)} hint={composing ? 'Hide the message box' : undefined} />}
        <Button label={open ? 'Hide pages' : 'Pages'} variant="ghost" onPress={onToggle} />
        <Button label={v.label ? 'Edit name' : 'Name'} variant="outline" onPress={() => setNaming(!naming)} testID="act-name" />
        {inVisitors ? <Button label="Show on the map" variant="outline" onPress={locate} testID="lv-locate" /> : null}
        {v.consent === 'analytics' ? <Button label={watching ? 'Stop watching' : 'Watch page'} variant="outline" onPress={() => setWatching(!watching)} testID="act-watch" /> : null}
      </Wrap>
      {watching ? <WatchPage session={v.id} who={v.who} onClose={() => setWatching(false)} /> : null}
      {naming ? <NameForm v={v} contact={contact} onDone={(m) => { setNaming(false); setMsg(m); onChat(); }} /> : null}
      {sug && v.audience !== 'owner' ? (
        <View testID="suggested" style={{ backgroundColor: color.field, borderRadius: 12, padding: space.md, gap: space.xs }}>
          <Text style={type.small}><Bold>Suggested:</Bold> {ACTION_WORDS[sug.action ?? 'chat']} <Text style={{ color: color.muted }}>({sug.label}{sug.why && sug.why !== sug.label ? `: ${sug.why}` : ''})</Text></Text>
          {preview && (sug.action === 'chat' || !sug.action) && !v.chat ? <Text style={type.small}>“{preview}”</Text> : null}
          <Wrap>
            {!v.chat && preview && sug.action !== 'similar' && sug.action !== 'discount' ? <Button label="Invite to chat with this message" disabled={busy} onPress={() => void invite(preview, sug.kind)} testID="act-invite" /> : null}
            {!v.chat && preview ? <Button label="Edit the message" variant="outline" onPress={() => { setText(preview); setComposing(true); }} /> : null}
            {(sug.action === 'similar' || v.signals.some((s) => s.kind === 'unavailable')) && !v.chat ? <Button label="Suggest a similar available car" variant="outline" disabled={busy} onPress={() => void similar()} testID="act-similar" /> : null}
            {cfg.discount.can ? <Button label={`Offer a ${cfg.discount.percent}% discount code`} variant={sug.action === 'discount' ? 'primary' : 'outline'} disabled={busy} onPress={() => void discount()} testID="act-discount" /> : null}
            {!v.assigned ? <Button label="Assign to Sales" variant={sug.action === 'assign' ? 'primary' : 'outline'} disabled={busy} onPress={() => void assign()} testID="act-assign" /> : null}
          </Wrap>
        </View>) : null}
      {composing ? (
        <View>
          <Field label="Your message (the visitor sees it in a bubble)" multiline maxLength={1000} value={text} placeholder="Hi, I am here if you have a question about this car." onChangeText={setText} />
          <Button label="Send" onPress={() => { void (async () => {
            try { const r = await liveDo<{ id: string; number: string }>('live_invite', { session_id: v.id, body: text, kind: sug?.kind }); setMsg(`Chat ${r.number} started. The visitor sees your message.`); setComposing(false); onChat(); }
            catch (er) { setMsg(sentence(er, 'That did not work')); }
          })(); }} />
        </View>) : null}
      {msg ? <Text accessibilityLiveRegion="polite" style={type.small}>{msg}</Text> : null}
      {open ? (
        !detail ? <Busy rows={1} /> : (
          <View style={{ gap: space.xs }}>
            <Small>{detail.visits} visit{detail.visits === 1 ? '' : 's'} in all, {detail.visits_7d} this week{detail.email ? ` · ${detail.email}` : ''}</Small>
            {v.signals.map((s, i) => <Text key={i} style={type.small}><Bold>{s.label}</Bold> {GROUP_WORDS[s.grp ?? ''] ?? ''}{typeof s.weight === 'number' ? `, ${s.weight} points` : ''}{s.why && s.why !== s.label ? `: ${s.why}` : ''}</Text>)}
            {newestFirst(detail.events.filter((e) => e.kind !== 'page_leave'), 'at').map((e, i) => (
              <Text key={i} style={type.small}>{`${clock(e.at)} ${EVENT_WORDS[e.kind] ?? e.kind}${e.kind === 'page_view' ? ` ${e.page ?? e.path}` : ''}${e.car ? `: ${e.car}` : ''}${e.booking_number ? ` (${e.booking_number})` : ''}${e.pickup ? ` ${e.pickup} to ${e.return}` : ''}${e.detail ? `: ${e.detail}` : ''}`}</Text>))}
          </View>)) : null}
    </View></Appear>
  );
}
