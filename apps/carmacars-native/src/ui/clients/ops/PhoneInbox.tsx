// Mirrors web/src/features/phone/PhoneInbox.tsx (PhoneInbox): Live chat > Texts and calls.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { Appear, Badge, Busy, Button, Card, Chip, Field, H3, Notice, Row, Small, Wrap } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { agoWords, clock, dayClock, EVENT_WORDS, type PhoneInboxData, type PhoneThreadData, type PhoneThreadRow } from './_web';
import { Bold, Lnk, useOps, usePoll, sentence } from './_kit';
import { CallBodyView } from './CallBody';
import { RenterNotesLoaderView } from './RenterNotes';

// Live chat > Texts and calls (migration 0085): every number that called or texted the CarmaCars Quo line, newest first;
// Unknown callers with Create lead and Link to a renter; the thread with calls and texts, the reply box (sent through
// Quo from the CarmaCars number), Suggest a reply (an AI draft that only fills the box), and who the number is.
type View_ = 'all' | 'unknown' | 'fleet' | 'cs';
const KIND_WORDS: Record<PhoneThreadRow['match_kind'], string> = { staff: 'Staff', renter: 'Renter', owner: 'Owner', lead: 'Lead', unknown: 'Unknown caller' };
const SMS_WORDS: Record<string, string> = { missed_call: 'Missed-call text', offer_sent: 'Booking text: offer', payment_confirmed: 'Booking text: confirmed', payment_received: 'Booking text: payment',
  pickup_tomorrow: 'Booking text: pickup tomorrow', return_reminder: 'Booking text: return', payment_link: 'Booking text: payment link', opt_stop: 'STOP confirmation', opt_start: 'START confirmation' };
// Sales opens requests, offers and bookings waiting for payment only (app.va_booking): any other booking is named, not linked
const SALES_OPENS = ['requested', 'offered', 'pending_payment'];

export const PhoneInbox: ClientComp<{ initial: PhoneInboxData; portal: 'admin' | 'va'; openId?: string; fn?: string }> = ({ p, ctx }) => {
  const { phoneRead } = useOps();
  const [inbox, setInbox] = useState(p.initial);
  const [view, setView] = useState<View_>('all');
  const [sel, setSel] = useState<string | null>(p.openId ?? p.initial.threads[0]?.id ?? null);
  const [err, setErr] = useState('');
  const refresh = useCallback(async (v: View_ = view) => {
    try { setInbox(await phoneRead<PhoneInboxData>('phone_inbox', { view: v })); setErr(''); } catch (e) { setErr(sentence(e, 'Could not refresh')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  // every 10 seconds while the app is in front
  usePoll(() => void refresh(), 10_000);
  const pick = (v: View_) => { setView(v); void refresh(v); };
  const tabs: Array<[View_, string, string?]> = [['all', 'All'], ['unknown', `Unknown callers (${inbox.unknown})`, 'phone-unknown-tab'], ['fleet', 'Fleet', 'phone-fleet-tab'], ['cs', 'Customer service', 'phone-cs-tab']];
  return (
    <View testID="phone-inbox" style={{ gap: space.md }}>
      <Text style={type.small}>{inbox.unread ? <Text style={{ color: color.red }}><Bold>{inbox.unread} unread text{inbox.unread === 1 ? '' : 's'}</Bold></Text> : 'No unread texts.'}
        {' '}Texts and calls to {inbox.number || 'the CarmaCars number'}.{inbox.enabled ? '' : ' Off in Program settings: nothing new is recorded.'}</Text>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Wrap>{tabs.map(([v, l, id]) => <Chip key={v} label={l} on={view === v} onPress={() => pick(v)} testID={id} />)}</Wrap>
      {!inbox.threads.length ? <Small>{view === 'unknown' ? 'Every number is matched to someone.' : 'No calls or texts yet. They appear here as they come in.'}</Small> : inbox.threads.map((c) => (
        <Card key={c.id} testID="phone-item" label={`${c.who}, ${c.display}`} onPress={() => setSel(c.id)} style={sel === c.id ? { borderColor: color.ink, borderWidth: 1.5 } : undefined}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { color: color.ink, flex: 1 }]}><Bold>{c.who}</Bold></Text>{c.unread > 0 ? <Badge label={String(c.unread)} tone="red" /> : null}</Row>
          <Wrap style={{ alignItems: 'center' }}><Badge label={KIND_WORDS[c.match_kind]} tone={c.match_kind === 'unknown' ? 'red' : 'muted'} />
            {c.missed > 0 ? <Text style={[type.small, { color: color.red }]}>{c.missed} missed</Text> : null}{c.opted_out ? <Small>no texts</Small> : null}</Wrap>
          <Small>{c.last_direction === 'out' ? 'You: ' : ''}{c.last ?? ''}</Small>
          <Small>{c.display}{c.last_at ? ` · ${agoWords(c.last_at)}` : ''}</Small>
        </Card>))}
      {sel ? <PhoneThread key={sel} id={sel} portal={p.portal} fn={p.fn} open={ctx.open} onChange={() => void refresh()} /> : <Small>Choose a number.</Small>}
    </View>
  );
};

function PhoneThread({ id, portal, fn, open, onChange }: { id: string; portal: 'admin' | 'va'; fn?: string; open: (href: string) => void; onChange: () => void }) {
  const { phoneRead, phoneDo } = useOps();
  const [t, setT] = useState<PhoneThreadData | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const changed = useRef(onChange);
  useEffect(() => { changed.current = onChange; });
  const load = useCallback(async () => {
    try { setT(await phoneRead<PhoneThreadData>('phone_thread', { id })); } catch (e) { setNote(sentence(e, 'Could not load')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    void load();
    void phoneDo('phone_read', { id }).then(() => changed.current()).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, id]);
  // every 5 seconds in an open thread
  usePoll(() => void load(), 5000);
  const act = async (action: string, p: Record<string, unknown> = {}, done?: string) => {
    setBusy(true); setNote('');
    try { await phoneDo(action, { id, ...p }); await load(); onChange(); if (done) setNote(done); } catch (e) { setNote(sentence(e, 'That did not work')); }
    setBusy(false);
  };
  const draft = async () => {
    setBusy(true); setNote('');
    try {
      const r = await phoneDo<{ ok: boolean; draft?: string; error?: string }>('phone_draft', { id });
      if (r.draft) { setText(r.draft); setNote('A suggestion is in the box. Check it, change it if needed, then send it yourself.'); } else setNote(r.error ?? 'No suggestion this time.');
    } catch (e) { setNote(sentence(e, 'No suggestion this time.')); }
    setBusy(false);
  };
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true); setNote('');
    try { const r = await phoneDo<{ ok: boolean; error?: string }>('phone_reply', { id, body: text }); if (!r.ok) setNote(r.error ?? 'Not sent'); else setText(''); await load(); onChange(); } catch (e) { setNote(sentence(e, 'Not sent')); }
    setBusy(false);
  };
  const call = async () => {
    const c = t!.thread;
    if (!/•/.test(c.number)) { void Linking.openURL(`tel:${c.number}`); return; }
    // a number hidden from Sales: the site places the call and rings the staff member's own phone
    setBusy(true);
    try { const r = await phoneDo<{ ok: boolean; message?: string }>('phone_call', { number: c.number, booking_number: c.booking_number, name: c.who }); setNote(r.message ?? 'Calling you first: answer to be connected.'); } catch (e) { setNote(sentence(e, 'The call did not start.')); }
    setBusy(false);
  };
  if (!t) return <Busy rows={2} />;
  const c = t.thread;
  const canDraft = t.ai.drafts && t.ai.ok;
  return (
    <Appear><Card testID="phone-thread">
      <Row style={{ alignItems: 'flex-start' }}><View style={{ flex: 1 }}><H3>{c.who} <Text style={type.small}>{c.display}</Text></H3>
        <Small>{KIND_WORDS[c.match_kind]}{c.booking_number ? ` · booking ${c.booking_number}` : ''}{c.opted_out ? ' · asked for no texts' : ''}</Small></View></Row>
      <Wrap>
        <Button label="Call" variant="outline" disabled={busy} onPress={() => void call()} testID="ph-contact" />
        {c.opted_out
          ? <Button label="Allow texts again" variant="outline" disabled={busy} onPress={() => void act('phone_opt_out', { on: false }, 'Texts allowed again.')} />
          : <Button label="Stop texts" variant="outline" disabled={busy} onPress={() => Alert.alert('Stop texts', 'Stop all texts to this number, booking texts included?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Stop texts', style: 'destructive', onPress: () => void act('phone_opt_out', { on: true }, 'No more texts to this number.') }])} />}
      </Wrap>
      <View accessibilityLabel="Calls and texts" style={{ gap: space.md, marginVertical: space.md }}>
        {t.items.map((m) => m.kind === 'call' ? (
          <View key={m.id} testID="phone-call" style={{ gap: space.xs, paddingLeft: space.md, borderLeftWidth: 3, borderLeftColor: m.missed ? color.red : color.line }}>
            <Text style={type.small}><Bold>{m.missed ? 'Missed call' : m.direction === 'in' ? 'Call in' : 'Call out'}</Bold> {dayClock(m.at)}{m.direction === 'out' && m.by ? ` · Called by ${m.by}` : ''}</Text>
            <CallBodyView m={m} />
          </View>
        ) : (
          <View key={m.id} accessibilityLabel={m.direction === 'out' ? 'Sent' : 'Received'} style={{ alignSelf: m.direction === 'out' ? 'flex-end' : 'flex-start', maxWidth: '90%', backgroundColor: m.direction === 'out' ? color.track : color.field, borderRadius: 12, padding: space.md, gap: 2 }}>
            <Text style={type.small}>{m.direction === 'in' ? c.who : (m.by ? `Sent by ${m.by}` : (m.sms_kind && m.sms_kind !== 'staff' ? SMS_WORDS[m.sms_kind] ?? 'Automatic text' : 'CarmaCars'))} {clock(m.at)}
              {m.direction === 'out' && m.status && m.status !== 'sent' ? <Text style={{ color: m.status === 'failed' || m.status === 'undelivered' ? color.red : color.muted }}>{` · ${m.status}`}</Text> : null}</Text>
            <Text style={type.body}>{m.body}</Text>
            {m.media?.length > 0 ? <Wrap>{m.media.map((x, i) => <Lnk key={i} label={`Picture ${i + 1}`} onPress={() => void Linking.openURL(x.url)} />)}</Wrap> : null}
          </View>))}
        {!t.items.length ? <Small>Nothing recorded with this number yet.</Small> : null}
      </View>
      {c.opted_out ? <Small>This number asked for no texts (STOP). They can text START to allow them again.</Small> : (
        <View>
          <Field label={`Text to ${c.display}`} multiline maxLength={1600} value={text} placeholder="Text from the CarmaCars number" onChangeText={setText} />
          <Wrap>
            {t.ai.drafts ? <Button label="Suggest a reply" variant="outline" disabled={busy || !canDraft} hint={canDraft ? undefined : 'The AI allowance for today is used'} onPress={() => void draft()} testID="phone-suggest" /> : null}
            <Button label="Send text" busy={busy} disabled={!text.trim()} hint={!text.trim() ? 'Type the message first' : undefined} onPress={() => void send()} />
          </Wrap>
        </View>)}
      {note ? <Text accessibilityLiveRegion="polite" style={[type.small, { marginTop: space.sm }]}>{note}</Text> : null}
      <H3>Who this is</H3>
      <Who t={t} portal={portal} fn={fn} open={open} onLinked={() => { void load(); onChange(); }} />
      {t.visit ? (
        <View testID="phone-visit" style={{ gap: space.xs, marginTop: space.md }}>
          <Text style={type.label}>On the site</Text>
          <Small>{t.visit.current_page ? `Now: ${t.visit.current_page}${t.visit.car ? `: ${t.visit.car}` : ''}. ` : ''}Last seen {agoWords(t.visit.last_seen_at)}, visit {t.visit.visit_number}{t.visit.city ? `, ${t.visit.city}` : ''}.</Small>
          {t.visit.events.filter((e) => e.kind !== 'page_leave').slice(0, 10).map((e, i) => <Small key={i}>{`${clock(e.at)} ${EVENT_WORDS[e.kind] ?? e.kind}${e.kind === 'page_view' ? ` ${e.page ?? ''}` : ''}${e.car ? `: ${e.car}` : ''}`}</Small>)}
          <Lnk label="Live visitors" onPress={() => open(`/${portal}/live`)} />
        </View>) : null}
    </Card></Appear>
  );
}

function Who({ t, portal, fn, open, onLinked }: { t: PhoneThreadData; portal: 'admin' | 'va'; fn?: string; open: (href: string) => void; onLinked: () => void }) {
  const { phoneRead, phoneDo } = useOps();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Array<{ id: string; name: string; email: string | null; mobile: string | null }>>([]);
  const [name, setName] = useState(t.thread.name ?? '');
  const [msg, setMsg] = useState('');
  const id = t.thread.id;
  const run = async (action: string, p: Record<string, unknown>, done: string) => {
    setMsg('');
    try { await phoneDo(action, { id, ...p }); setMsg(done); onLinked(); } catch (e) { setMsg(sentence(e, 'That did not work')); }
  };
  const bookingBase = `/${portal}/bookings/`;
  return (
    <View style={{ gap: space.sm }}>
      {t.renter ? (
        <View><Text style={type.body}><Bold>{t.renter.name}</Bold> <Text style={type.small}>renter</Text></Text>
          {portal === 'admin' ? <Lnk label="Renter page" onPress={() => open(`/admin/renters/${t.renter!.id}`)} /> : null}
          {t.renter.bookings.map((b) => (
            <Row key={b.number}>{portal === 'va' && fn === 'sales' && !SALES_OPENS.includes(b.status) ? <Text style={type.body}>{b.number}</Text> : <Lnk label={b.number} onPress={() => open(`${bookingBase}${encodeURIComponent(b.number)}`)} />}<Small>{b.status.replace(/_/g, ' ')}</Small></Row>))}
          {/* r34 (0800): the renter's notes beside the conversation */}<RenterNotesLoaderView key={t.renter.id} renterId={t.renter.id} /></View>) : null}
      {t.owner ? <View><Text style={type.body}><Bold>{t.owner.name}</Bold> <Text style={type.small}>owner</Text></Text>{portal === 'admin' ? <Lnk label="Owner page" onPress={() => open(`/admin/owners/${t.owner!.id}`)} /> : null}</View> : null}
      {t.lead ? <Text style={type.body}><Bold>{t.lead.name ?? 'Lead'}</Bold> <Text style={type.small}>lead ({t.lead.kind.replace(/_/g, ' ')}, {t.lead.status})</Text></Text> : null}
      {t.staff ? <Text style={type.body}><Bold>{t.staff.name}</Bold> <Text style={type.small}>staff</Text></Text> : null}
      {!t.renter && !t.owner && !t.lead && !t.staff ? <Small>Nobody on file has this number.</Small> : null}
      {!t.renter && !t.owner && !t.staff ? (
        <View testID="phone-link">
          {!t.lead ? <View><Field label="Name" value={name} onChangeText={setName} placeholder="Name (if you know it)" maxLength={120} /><Button label="Create lead" onPress={() => void run('phone_create_lead', { name }, 'Lead created.')} /></View> : null}
          <Field label="Find a renter" value={q} onChangeText={setQ} placeholder="Renter name, email or phone" />
          <Button label="Find" variant="outline" onPress={() => { void (async () => { try { setFound(await phoneRead('phone_renter_search', { q })); } catch { setFound([]); } })(); }} />
          {found.map((r) => <View key={r.id}><Button label={`Link to ${r.name}`} variant="outline" onPress={() => void run('phone_link', { renter_id: r.id }, `Linked to ${r.name}.`)} /><Small>{r.email ?? r.mobile ?? ''}</Small></View>)}
        </View>) : null}
      {t.thread.manual ? <Button label="Match automatically again" variant="outline" onPress={() => void run('phone_link', { automatic: true }, 'Matched automatically again.')} /> : null}
      {msg ? <Text accessibilityLiveRegion="polite" style={type.small}>{msg}</Text> : null}
    </View>
  );
}
