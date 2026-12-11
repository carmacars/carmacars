import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import { applyChange, bookingNote, CADENCES, CHANNELS, channelNote, clockWords, summaryLine, type PrefChange, type PrefState, type PrefType } from '@/shared';
import type { GBlock, GuideFig, Inline } from '@/logic/owner-account';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Check, Chip, Field, H2, Line, Notice, Pair, Row, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { ADMIN_EMAIL_NOTE, BOOKING_NOTE_CODES, minutesToTime, timeToMinutes } from '../../../../web/src/features/notifications/prefs.ts';
import { CHANNEL_HINT, CHANNEL_LABEL, CHANNELS as REACH_CHANNELS, nowWords, quietWords, whyNotWords, type Channel, type Reach } from '../../../../web/src/features/phone/alerts.ts';
import { cleanCode, formatPhone } from '../../../../web/src/features/auth/phone.ts';
import { noTags } from '../../../../web/src/features/portal/pref-label.ts';
import { dayClockTo } from '../../../../web/src/lib/clock.ts';
import type { Notice as SiteNotice } from '../../../../web/src/features/portal/types.ts';
import { ADDRESS, NOTICES, PREFS, REACH, SELF_PROFILE, SIGN_IN } from '../../../../web/src/features/app-words/owner-account.ts';

// The owner's Account screens' parts (REQ-844 slice 4), each the native twin of a card of the website's profile and
// Notifications pages, with the same words (web/src/features/app-words/owner-account.ts) and the same server actions.

type Msg = { ok: boolean; text: string } | null;
/** A success or refusal line that arrives with the kit's fade and rise. */
export const Said = ({ msg }: { msg: Msg }) => (msg ? <Appear><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></Appear> : null);
/** A card's heading, as the site's d4 card titles. */
export const CardTitle = ({ children }: { children: ReactNode }) => <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{children}</Text>;

/** A radio row with a title and a line under it (the site's .option). */
export function Option({ title, body, on, onPress, disabled, testID }: { title: string; body?: string; on: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} accessibilityLabel={title} disabled={disabled} onPress={onPress}
      style={[s.option, on && { borderColor: color.ink }, disabled && { opacity: 0.5 }]}>
      <View style={[s.radio, on && { borderColor: color.red }]}>{on ? <View style={s.dot} /> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{title}</Text>
        {body ? <Small>{body}</Small> : null}
      </View>
    </Pressable>
  );
}

// ---------------------------------------------------------------- Notification preferences (NotifyPanel, NotificationPrefs)
/** Each kind of notification by push, email and text, quiet hours, and instant or a summary, for one portal. Used by the
 *  app's Notifications settings and the owner's Account > Notifications. A switch moves at once and is put back with the
 *  site's words if it is refused. */
export function NotifyPrefs({ portal, idp = 'np', version = 0 }: { portal: 'renter' | 'owner' | 'investor' | 'staff' | 'admin'; idp?: string; /** a pull to refresh: a new number loads again */ version?: number }) {
  const { api } = useApp();
  const [st, setS] = useState<PrefState | null>(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const saved = useRef<PrefState | null>(null);
  const load = useCallback(async () => {
    const r = await api.call('me.notifyPrefs', { query: { portal } });
    if (r.ok) { saved.current = r.data as PrefState; setS(r.data as PrefState); setFailed(false); } else setFailed(true);
  }, [api, portal]);
  useEffect(() => { void load(); }, [load, version]);

  const send = async (change: PrefChange, key: string, done: string = PREFS.saved) => {
    if (!st) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setS(applyChange(st, change)); setMsg(null);
    setBusy((b) => new Set(b).add(key));
    const r = await api.call('me.notifyPrefsSave', { body: { portal, ...change } as never });
    setBusy((b) => { const n = new Set(b); n.delete(key); return n; });
    if (r.ok) { saved.current = r.data as PrefState; setS(r.data as PrefState); setMsg({ ok: true, text: done }); }
    else { setS(saved.current); setMsg({ ok: false, text: r.code === 'offline' ? PREFS.notSaved : r.message }); }
  };
  if (failed && !st) return <View testID={`${idp}-error`}><Notice tone="bad" title={PREFS.failedTitle}>{PREFS.failedBody}</Notice><Button label="Try again" variant="outline" onPress={() => void load()} /></View>;
  if (!st) return <Small>{PREFS.title}</Small>;
  const optional = st.groups.filter((g) => !g.locked);
  const locked = st.groups.filter((g) => g.locked);
  const row = (t: PrefType) => (
    <View key={t.code} style={{ paddingVertical: space.sm }} testID={`${idp}-type-${t.code}`}>
      <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{t.label}</Text>
      {t.detail ? <Small>{t.detail}</Small> : null}
      {BOOKING_NOTE_CODES.includes(t.code) && !t.locked && bookingNote(t) ? <Appear style={{ marginTop: space.xs }}><Notice tone="info">{bookingNote(t)}</Notice></Appear> : null}
      {!t.live ? <View testID={`${idp}-soon-${t.code}`}><Small>{PREFS.soon}</Small></View> : null}
      {t.locked ? <View style={{ marginTop: space.xs }}><Badge label={PREFS.alwaysOn} tone="muted" /></View>
        : <Wrap style={{ marginTop: space.xs }}>{CHANNELS.map((c) => {
            if (!t.channels.includes(c.key)) return <View key={c.key} style={s.none} accessibilityLabel={`${c.label}: not sent this way`}><Small>{`${c.label} ${PREFS.none}`}</Small></View>;
            const k = `${t.code}:${c.key}`;
            const cannot = c.key === 'email' ? !st.channels.email.address : !st.channels[c.key].on;
            return <Chip key={c.key} label={`${c.label} ${t[c.key] ? 'on' : 'off'}`} on={t[c.key]} onPress={() => { if (!busy.has(k) && !cannot) void send({ type: t.code, channel: c.key, on: !t[c.key] }, k); }} testID={`${idp}-${t.code}-${c.key}`} />;
          })}</Wrap>}
    </View>
  );
  const notes = CHANNELS.map((c) => ({ ...c, note: channelNote(st, c.key) })).filter((c) => c.note);
  return (
    <View testID={`${idp}-prefs`}>
      <H2 style={{ marginTop: space.md }}>{PREFS.title}</H2>
      <Text style={[type.body, { marginBottom: space.sm }]} testID={`${idp}-summary`}>{summaryLine(st)}</Text>
      {st.admin_email ? <Small style={{ marginBottom: space.sm }}>{ADMIN_EMAIL_NOTE}</Small> : null}
      {notes.map((c) => <Notice key={c.key} tone="info" title={c.label}>{c.note!}</Notice>)}
      <Said msg={msg} />
      {st.kind === 'user' ? (
        <Card>
          <CardTitle>{PREFS.howOften}</CardTitle>
          <Wrap>{CADENCES.map((c) => <Chip key={c.key} label={c.label} on={st.profile.cadence === c.key} onPress={() => { if (!busy.has('cadence')) void send({ cadence: c.key }, 'cadence'); }} testID={`${idp}-cadence-${c.key}`} />)}</Wrap>
          <Small style={{ marginTop: space.sm }}>{CADENCES.find((c) => c.key === st.profile.cadence)?.hint} {PREFS.alwaysAtOnce}</Small>
          <Line />
          <Check label={PREFS.quiet} on={st.profile.quiet_on} onChange={(v) => void send({ quiet_on: v }, 'quiet_on')} testID={`${idp}-quiet-on`} />
          {st.profile.quiet_on ? (
            <Row style={{ alignItems: 'flex-start' }}>
              <WhenField label={PREFS.from} mode="time" value={minutesToTime(st.profile.quiet_from)} onChange={(v) => { const m = timeToMinutes(v); if (m !== null && m !== st.profile.quiet_from) void send({ quiet_from: m }, 'quiet_from'); }} testID={`${idp}-quiet-from`} />
              <WhenField label={PREFS.until} mode="time" value={minutesToTime(st.profile.quiet_until)} onChange={(v) => { const m = timeToMinutes(v); if (m !== null && m !== st.profile.quiet_until) void send({ quiet_until: m }, 'quiet_until'); }} testID={`${idp}-quiet-until`} />
            </Row>
          ) : null}
          <Small>{st.profile.quiet_on ? PREFS.quietOn(clockWords(st.profile.quiet_from), clockWords(st.profile.quiet_until)) : PREFS.quietOff}</Small>
          <Line />
          <Check label={PREFS.allOff} on={st.profile.all_off} onChange={(v) => void send({ all_off: v }, 'all_off', v ? PREFS.allOffDone : PREFS.allOnDone)} testID={`${idp}-all-off`} />
          <Small>{PREFS.allOffHint}</Small>
        </Card>
      ) : null}
      {optional.map((g, i) => <Appear key={g.name} delay={i * 40}><Card testID={`${idp}-group`} style={st.profile.all_off ? { opacity: 0.6 } : undefined}><CardTitle>{g.name}</CardTitle>{g.types.map(row)}</Card></Appear>)}
      {!optional.length ? <Card><CardTitle>{PREFS.nothingTitle}</CardTitle><Small>{PREFS.nothingBody}</Small></Card> : null}
      {locked.map((g) => (
        <Card key={g.name} testID={`${idp}-locked`}>
          <CardTitle>{PREFS.alwaysOn}</CardTitle>
          <Small>{PREFS.lockedNote(st.portal === 'renter' ? PREFS.lockedRenter : st.staff ? PREFS.lockedStaff : '')}</Small>
          {g.types.map(row)}
        </Card>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- Messages and Offers and news (Notices)
/** The messages from CarmaCars, with Mark as read, and the marketing consent with its own words. */
export function NoticeList({ items, onChanged }: { items: SiteNotice[]; onChanged: () => void }) {
  const { api, open } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mark = async (ids: string[] | null) => { setBusy(true); setErr(null); const r = await api.call('notices.read', { body: { ids: ids ?? undefined } }); setBusy(false); if (r.ok) onChanged(); else setErr(r.message); };
  if (!items.length) return <Card><CardTitle>{NOTICES.emptyTitle}</CardTitle><Small>{NOTICES.emptyBody}</Small></Card>;
  return (
    <View>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {items.some((n) => !n.read_at) ? <Button label={NOTICES.markAll} variant="ghost" onPress={() => void mark(null)} busy={busy} testID="notices-read-all" /> : null}
      {items.map((n, i) => (
        <Appear key={n.id} delay={Math.min(i, 8) * 30}>
          <Card style={!n.read_at ? { borderColor: color.red, borderLeftWidth: 3 } : undefined} testID={`notice-${n.id}`}>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]} accessibilityLabel={`${noTags(n.title)}${n.read_at ? '' : NOTICES.unread}`}>{noTags(n.title)}</Text>
            {n.body ? <Small>{noTags(n.body)}</Small> : null}
            <Small style={{ color: color.quiet }}>{dayClockTo(n.created_at)}</Small>
            <Row style={{ marginTop: space.xs }}>
              {n.url && /^\/(?!\/)/.test(n.url) ? <Chip label={NOTICES.open} on={false} onPress={() => open(n.url!)} /> : null}
              {!n.read_at ? <Chip label={NOTICES.markOne} on={false} onPress={() => void mark([n.id])} /> : null}
            </Row>
          </Card>
        </Appear>
      ))}
    </View>
  );
}

export function OffersCard({ on, text }: { on: boolean; text: string }) {
  const { api } = useApp();
  const [mk, setMk] = useState(on);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setMk(on), [on]);
  const set = async (v: boolean) => { setMk(v); setErr(null); const r = await api.call('owner.marketing', { body: { on: v } }); if (!r.ok) { setMk(!v); setErr(r.message); } };
  return (
    <Card testID="offers">
      <CardTitle>{NOTICES.offersTitle}</CardTitle>
      <Check label={`${NOTICES.marketing} ${text}`} on={mk} onChange={(v) => void set(v)} testID="marketing" />
      <Small>{NOTICES.always}</Small>
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </Card>
  );
}

// ---------------------------------------------------------------- the address lookup (features/forms/AddressFields)
export interface AddressParts { street?: string; unit?: string; city?: string; province?: string; postal_code?: string; country?: string }
/** Start typing, choose a suggestion, and the lines fill in: the site's own /api/address (its address database, then Google). */
export function AddressLookup({ onParts, label = ADDRESS.lookup, hint = ADDRESS.lookupHint, testID }: { onParts: (p: AddressParts) => void; label?: string; hint?: string; testID?: string }) {
  const { config } = useApp();
  const base = config?.site_url ?? '';
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Array<{ id: string; label: string }>>([]);
  const session = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const search = (raw: string) => {
    setQ(raw);
    if (timer.current) clearTimeout(timer.current);
    const term = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    if (term.length < 3 || !base) { setItems([]); return; }
    session.current ||= `app${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    timer.current = setTimeout(() => {
      void fetch(`${base}/api/address?q=${encodeURIComponent(term)}&s=${session.current}`).then((r) => r.json() as Promise<{ items?: Array<{ id: string; label: string }> }>)
        .then((j) => setItems(j.items ?? [])).catch(() => setItems([]));
    }, 250);
  };
  const choose = (it: { id: string; label: string }) => {
    const sess = session.current;
    setQ(it.label); setItems([]); session.current = '';
    void fetch(`${base}/api/address/place?id=${encodeURIComponent(it.id)}&s=${encodeURIComponent(sess)}`).then((r) => r.json() as Promise<{ place?: { parts: AddressParts | null } | null }>)
      .then((j) => { if (j.place?.parts) onParts(j.place.parts); }).catch(() => undefined);
  };
  return (
    <View testID={testID}>
      <Field label={label} value={q} onChangeText={search} placeholder={ADDRESS.lookupPlaceholder} autoComplete="off" autoCorrect={false} help={hint} />
      {items.length ? (
        <Appear style={s.lookup}>
          {items.map((it) => <Pressable key={it.id} accessibilityRole="button" onPress={() => choose(it)} style={s.lookupRow}><Text style={type.body}>{it.label}</Text></Pressable>)}
        </Appear>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- Your name and password (SelfProfile)
export interface SelfProfileData { display_name: string | null; legal_name: string; pending: { requested_name: string } | null }
export function SelfProfileCard({ data, onSaved }: { data: SelfProfileData; onSaved: () => void }) {
  const { api, open } = useApp();
  const [display, setDisplay] = useState(data.display_name ?? '');
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; where: 'display' | 'name' } | null>(null);
  const err = (w: 'display' | 'name') => (msg && !msg.ok && msg.where === w ? msg.text : null);
  const saveDisplay = async () => {
    setBusy('display'); setMsg(null);
    const r = await api.call('owner.displayName', { body: { display_name: display } });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message, where: 'display' }); return; }
    setMsg({ ok: true, text: SELF_PROFILE.displaySaved(display.trim()), where: 'display' }); onSaved();
  };
  const ask = async () => {
    setBusy('name'); setMsg(null);
    const r = await api.call('owner.nameChange', { body: { requested_name: name, reason } });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message, where: 'name' }); return; }
    setAsking(false); setName(''); setReason('');
    setMsg({ ok: true, text: SELF_PROFILE.sent, where: 'name' }); onSaved();
  };
  return (
    <Card testID="self-profile">
      <CardTitle>{SELF_PROFILE.title}</CardTitle>
      <Field label={SELF_PROFILE.display} help={SELF_PROFILE.displayHint} error={err('display')} value={display} maxLength={80} onChangeText={setDisplay} testID="sp-display" />
      <Button label={busy === 'display' ? SELF_PROFILE.saving : SELF_PROFILE.saveDisplay} variant="dark" onPress={() => void saveDisplay()} busy={busy === 'display'} testID="sp-display-save" />
      {msg?.ok && msg.where === 'display' ? <Said msg={msg} /> : null}
      <Pair k={SELF_PROFILE.legal} v={data.legal_name} />
      {data.pending ? <View testID="sp-pending"><Small>{SELF_PROFILE.pending(data.pending.requested_name)}</Small></View>
        : !asking ? (<>
          <Small>{SELF_PROFILE.byAdmin}</Small>
          <Button label={SELF_PROFILE.ask} variant="ghost" onPress={() => { setAsking(true); setMsg(null); }} testID="sp-name-open" />
        </>) : (
          <Appear>
            <Field label={SELF_PROFILE.name} help={SELF_PROFILE.nameHint} error={err('name')} value={name} onChangeText={setName} testID="sp-name" />
            <Field label={SELF_PROFILE.why} help={SELF_PROFILE.whyHint} value={reason} onChangeText={setReason} testID="sp-reason" />
            <Button label={busy === 'name' ? SELF_PROFILE.sending : SELF_PROFILE.send} onPress={() => void ask()} busy={busy === 'name'} disabled={!name.trim()} hint={!name.trim() ? SELF_PROFILE.nameFirst : undefined} testID="sp-name-send" />
            <Button label={SELF_PROFILE.cancel} variant="ghost" onPress={() => { setAsking(false); setMsg(null); }} />
          </Appear>
        )}
      {msg?.ok && msg.where === 'name' ? <Said msg={msg} /> : null}
      <Button label={SELF_PROFILE.password} variant="ghost" onPress={() => open('/reset-password')} testID="sp-password" />
    </Card>
  );
}

// ---------------------------------------------------------------- Sign-in (SignInSettings, ChangeEmail)
export interface SignInState { email: string | null; email_verified: boolean; phone: string | null; phone_verified: boolean; phone_on_file: string | null; preferred: 'email' | 'phone'; us_allowed: boolean; enabled: boolean }
export function SignInCard({ state, onSaved }: { state: SignInState; onSaved: () => void }) {
  const { api } = useApp();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState(state.phone_on_file ? formatPhone(state.phone_on_file) : '');
  const [sentTo, setSentTo] = useState<{ phone: string; display: string } | null>(null);
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [preferred, setPreferred] = useState(state.preferred);
  const [contact, setContact] = useState(state.phone_on_file && !state.phone_verified ? state.phone_on_file : '');
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailMsg, setEmailMsg] = useState<Msg>(null);
  useEffect(() => {
    if (!sentAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sentAt]);
  const wait = sentAt ? Math.max(0, 30 - Math.floor((Math.max(now, sentAt) - sentAt) / 1000)) : 0;
  type Body = { action: 'code' | 'verify' | 'contact' | 'method' | 'email' | 'change_email'; phone?: string; code?: string; method?: 'phone' | 'email'; email?: string };
  const call = async (body: Body) => { setBusy(true); const r = await api.call('owner.signIn', { body: { phone: undefined, code: undefined, method: undefined, email: undefined, ...body } }); setBusy(false); return r as typeof r & { data?: Record<string, string> }; };
  const err = (f: string) => (msg && !msg.ok && msg.field === f ? msg.text : null);

  const saveContact = async () => {
    setMsg(null);
    const r = await call({ action: 'contact', phone: contact });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: r.fieldErrors?.phone ? 'contact' : undefined }); return; }
    setMsg({ ok: true, text: SIGN_IN.contactSaved(r.data?.display ?? contact) }); onSaved();
  };
  const ask = async (again = false) => {
    setMsg(null);
    const r = await call({ action: 'code', phone: again && sentTo ? sentTo.phone : phone });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: !again && r.fieldErrors?.phone ? 'phone' : undefined }); return; }
    const d = r.data as { phone: string; display: string };
    setSentTo(d); setCode(''); setSentAt(Date.now()); setNow(Date.now());
    if (again) setMsg({ ok: true, text: SIGN_IN.newCode(d.display) });
  };
  const keep = async () => {
    if (!sentTo) return;
    setMsg(null);
    const r = await call({ action: 'contact', phone: sentTo.phone });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setAdding(false); setSentTo(null);
    setMsg({ ok: true, text: SIGN_IN.kept(r.data?.display ?? sentTo.display) }); onSaved();
  };
  const check = async (v = code) => {
    setMsg(null);
    if (!sentTo || !cleanCode(v)) { setMsg({ ok: false, text: SIGN_IN.enterCode, field: 'code' }); return; }
    const r = await call({ action: 'verify', phone: sentTo.phone, code: v });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: r.fieldErrors?.code ? 'code' : undefined }); return; }
    setAdding(false); setSentTo(null); setMsg({ ok: true, text: SIGN_IN.isVerified(r.data?.phone ?? sentTo.display) }); onSaved();
  };
  const choose = async (m: 'email' | 'phone') => {
    const was = preferred; setPreferred(m); setMsg(null);
    const r = await call({ action: 'method', method: m });
    if (!r.ok) { setPreferred(was); setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: m === 'phone' ? SIGN_IN.nowPhone : SIGN_IN.nowEmail });
  };
  const addEmail = async () => {
    setMsg(null);
    const r = await call({ action: 'email', email });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: 'email' }); return; }
    setMsg({ ok: true, text: SIGN_IN.emailSaved((r.data as { email: string }).email) }); onSaved();
  };
  const changeEmail = async () => {
    setEmailMsg(null);
    const r = await call({ action: 'change_email', email: newEmail });
    if (!r.ok) { setEmailMsg({ ok: false, text: r.fieldErrors?.email ?? r.message }); return; }
    setChanging(false); setNewEmail('');
    const old = state.email ?? SIGN_IN.oldAddress;
    setEmailMsg({ ok: true, text: SIGN_IN.linkSent((r.data as { email: string }).email, old) }); onSaved();
  };

  return (
    <Card testID="signin-settings">
      <CardTitle>{SIGN_IN.title}</CardTitle>
      <Pair k={SIGN_IN.email} v={state.email ? `${state.email}${state.email_verified ? '' : SIGN_IN.notConfirmed}` : SIGN_IN.noneYet} />
      <Pair k={SIGN_IN.phone} v={state.phone_verified && state.phone ? `${formatPhone(state.phone)} · ${SIGN_IN.verified}` : state.phone_on_file ? `${formatPhone(state.phone_on_file)}${SIGN_IN.contactOnly}` : SIGN_IN.notAdded} />
      {state.email ? (
        <View testID="change-email">
          {emailMsg?.ok ? <Said msg={emailMsg} /> : null}
          {!changing ? <Button label={SIGN_IN.changeEmail} variant="ghost" onPress={() => { setChanging(true); setEmailMsg(null); }} testID="change-email-open" />
            : <Appear>
              <Field label={SIGN_IN.newEmail} help={SIGN_IN.newEmailHint} error={emailMsg && !emailMsg.ok ? emailMsg.text : null} value={newEmail} onChangeText={setNewEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" testID="change-email-input" />
              <Button label={busy ? SIGN_IN.sendingCode : SIGN_IN.sendLink} onPress={() => void changeEmail()} busy={busy} disabled={!newEmail.trim()} hint={!newEmail.trim() ? SIGN_IN.emailFirst : undefined} testID="change-email-send" />
              <Button label={SIGN_IN.cancel} variant="ghost" onPress={() => { setChanging(false); setEmailMsg(null); }} />
            </Appear>}
        </View>
      ) : null}
      {msg && !msg.field ? <Said msg={msg} /> : null}

      {state.enabled && !adding ? <Button label={state.phone_verified ? SIGN_IN.change : SIGN_IN.add} variant="ghost" onPress={() => { setAdding(true); setMsg(null); }} testID="phone-add" /> : null}
      {adding ? (
        <Appear>
          {!sentTo ? (<>
            <Field label={SIGN_IN.mobile} help={state.us_allowed ? SIGN_IN.hintUs : SIGN_IN.hintCa} error={err('phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" testID="si-phone" />
            <Button label={busy ? SIGN_IN.sendingCode : SIGN_IN.textMe} onPress={() => void ask()} busy={busy} testID="phone-send" />
            <Button label={SIGN_IN.cancel} variant="ghost" onPress={() => { setAdding(false); setMsg(null); }} />
          </>) : (<>
            <Text style={type.body} testID="phone-sent">{SIGN_IN.sentTo} <Text style={{ fontFamily: font.semi }}>{sentTo.display}</Text>.</Text>
            <Field label={SIGN_IN.code} help={SIGN_IN.codeHint} error={err('code')} value={code} autoFocus keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={7}
              onChangeText={(v) => { setCode(v); if (cleanCode(v) && !busy) void check(v); }} testID="si-code" />
            <Button label={busy ? SIGN_IN.checking : SIGN_IN.verify} onPress={() => void check()} busy={busy} testID="phone-verify" />
            <Button label={SIGN_IN.another} variant="ghost" onPress={() => { setSentTo(null); setSentAt(0); setMsg(null); }} />
            <View testID="phone-no-code">
              <Small>{SIGN_IN.noText}</Small>
              <Button label={wait > 0 ? SIGN_IN.resendIn(wait) : SIGN_IN.resend} variant="outline" onPress={() => void ask(true)} disabled={busy || wait > 0} hint={wait > 0 ? SIGN_IN.waitCountdown : undefined} testID="phone-resend" />
              {!state.phone_verified ? <Button label={SIGN_IN.keep} variant="ghost" onPress={() => void keep()} disabled={busy} testID="phone-keep-unverified" /> : null}
              {!state.phone_verified ? <Small>{SIGN_IN.keepNote}</Small> : null}
            </View>
          </>)}
        </Appear>
      ) : null}

      {!state.phone_verified ? (
        <View testID="contact-phone-form" style={{ marginTop: space.md }}>
          <Field label={SIGN_IN.contactLabel} error={err('contact')} help={state.phone_on_file ? SIGN_IN.contactHintOnFile(formatPhone(state.phone_on_file)) : SIGN_IN.contactHint}
            value={contact} placeholder={SIGN_IN.contactPlaceholder} onChangeText={setContact} keyboardType="phone-pad" autoComplete="tel" testID="contact-phone" />
          <Button label={SIGN_IN.contactSave} variant="outline" onPress={() => void saveContact()} disabled={busy} testID="contact-phone-save" />
        </View>
      ) : null}

      {!state.email ? (
        <View>
          <Field label={SIGN_IN.email} help={SIGN_IN.emailHint} error={err('email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" testID="signin-email-input" />
          <Button label={SIGN_IN.emailSave} onPress={() => void addEmail()} disabled={busy} />
        </View>
      ) : null}

      <Text style={[type.label, { marginTop: space.md, marginBottom: space.xs }]}>{SIGN_IN.signInWith}</Text>
      <Option title={SIGN_IN.withPhone} on={preferred === 'phone'} disabled={busy || !state.phone_verified} onPress={() => void choose('phone')} testID="pref-phone" />
      <Option title={SIGN_IN.withEmail} on={preferred === 'email'} disabled={busy || !state.email} onPress={() => void choose('email')} testID="pref-email" />
      <Small>{state.phone_verified ? SIGN_IN.prefHintBoth : SIGN_IN.prefHintVerify}</Small>
    </Card>
  );
}

// ---------------------------------------------------------------- Messages: how we reach you (NotifyChannelCard)
export function ReachCard({ reach }: { reach: Reach }) {
  const { api } = useApp();
  const [value, setValue] = useState<Channel>(reach.wanted);
  const [st, setSt] = useState<Reach>(reach);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const choose = async (c: Channel) => {
    const was = value;
    setValue(c); setMsg(null); setBusy(true);
    const r = await api.call('owner.channel', { body: { channel: c } });
    setBusy(false);
    if (!r.ok) { setValue(was); setMsg({ ok: false, text: r.message }); return; }
    setSt(r.data as Reach);
    setMsg({ ok: true, text: REACH.saved(nowWords(r.data as Reach)) });
  };
  const why = whyNotWords(st.why_not, st.our_number);
  return (
    <Card testID="notify-channel">
      <CardTitle>{REACH.title}</CardTitle>
      <Text style={[type.label, { marginBottom: space.xs }]}>{REACH.legend}</Text>
      {REACH_CHANNELS.map((c) => <Option key={c} title={CHANNEL_LABEL[c]} body={CHANNEL_HINT[c]} on={value === c} disabled={busy} onPress={() => void choose(c)} testID={`channel-${c}`} />)}
      {value !== 'email' && st.enabled !== false ? <Small>{`${quietWords(st.quiet_from, st.quiet_until)} ${REACH.stop}`}</Small> : null}
      {value !== 'email' && why ? <Notice tone="warn">{why}</Notice> : null}
      {!msg?.ok ? <View testID="notify-now"><Small>{nowWords(st)}</Small></View> : null}
      <Said msg={msg} />
    </Card>
  );
}

// ---------------------------------------------------------------- the guide's blocks (GuideView's HTML, read by src/logic/owner-account.ts)
/** Inline runs: a button's name in bold, an address in the mono face, links that open in the app. */
export function Rich({ inl, style }: { inl: Inline[]; style?: StyleProp<TextStyle> }) {
  const { open } = useApp();
  return (
    <Text style={[type.body, style]}>
      {inl.map((r, i) => (
        <Text key={i} onPress={r.href ? () => open(r.href!) : undefined} accessibilityRole={r.href ? 'link' : undefined}
          style={[r.b && { fontFamily: font.semi, color: color.ink }, r.em && { fontStyle: 'italic' }, r.mono && s.mono, r.href && { color: color.red, textDecorationLine: 'underline' }]}>{r.text}</Text>
      ))}
    </Text>
  );
}
const Num = ({ n }: { n: string }) => <View style={s.num}><Text style={s.numText}>{n}</Text></View>;

/** A screenshot in its frame (a phone, or a browser bar with the address), its highlight boxes and numbered pins. */
export function GuideFigure({ fig, site }: { fig: GuideFig; site: string }) {
  const uri = /^https:\/\//.test(fig.src) ? fig.src : `${site}${fig.src}`;
  const ratio = fig.width && fig.height ? fig.width / fig.height : fig.phone ? 390 / 845 : 16 / 10;
  const shot = (
    <View style={{ width: '100%', aspectRatio: ratio }}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={fig.alt} />
      {fig.boxes.map((b, i) => <View key={`b${i}`} pointerEvents="none" style={[s.hl, { left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }]} />)}
      {fig.pins.map((p, i) => <View key={`p${i}`} pointerEvents="none" style={[s.pin, { left: `${p.x}%`, top: `${p.y}%` }]}><Text style={s.numText}>{p.n}</Text></View>)}
    </View>
  );
  return (
    <Appear style={{ marginVertical: space.md, alignItems: 'center' }}>
      {fig.phone ? <View style={s.phone}>{shot}</View> : (
        <View style={s.browser}>
          <View style={s.bar}><View style={s.dotBar} /><View style={s.dotBar} /><View style={s.dotBar} />{fig.address ? <Text style={[s.mono, { marginLeft: space.sm, fontSize: 11 }]} numberOfLines={1}>{fig.address}</Text> : null}</View>
          {shot}
        </View>
      )}
      {fig.caption.length ? <Rich inl={fig.caption} style={[type.small, { marginTop: space.xs, textAlign: 'center' }]} /> : null}
    </Appear>
  );
}

export function GuideBlock({ b, site, hidden, prefix, onLayoutTask }: { b: GBlock; site: string; hidden: Set<string>; prefix: string; onLayoutTask?: (id: string, y: number) => void }): ReactNode {
  switch (b.t) {
    case 'task':
      if (hidden.has(`${prefix}:${b.id}`)) return null;
      return (
        <View onLayout={(e) => onLayoutTask?.(b.id, e.nativeEvent.layout.y)} style={{ marginTop: space.lg }}>
          <Rich inl={b.title} style={[type.h3, { marginBottom: space.sm }]} />
          {b.blocks.map((x, i) => <GuideBlock key={i} b={x} site={site} hidden={hidden} prefix={prefix} />)}
        </View>
      );
    case 'h3': return <Rich inl={b.inl} style={[type.body, { fontFamily: font.display, color: color.ink, marginTop: space.md, marginBottom: space.xs }]} />;
    case 'p': return <Rich inl={b.inl} style={{ marginBottom: space.sm }} />;
    case 'ul': return <View style={{ marginBottom: space.sm }}>{b.items.map((it, i) => <Row key={i} style={{ alignItems: 'flex-start' }}><Text style={type.body}>{'•'}</Text><Rich inl={it} style={{ flex: 1 }} /></Row>)}</View>;
    case 'ol': return <View style={{ marginBottom: space.sm, gap: space.sm }}>{b.items.map((it, i) => <Row key={i} style={{ alignItems: 'flex-start' }}><Num n={it.n} /><Rich inl={it.inl} style={{ flex: 1 }} /></Row>)}</View>;
    case 'fig': return <GuideFigure fig={b.fig} site={site} />;
    case 'box': return (
      <View style={[s.box, b.warn && { backgroundColor: color.redSoft, borderColor: color.redLine }]}>
        {b.label ? <Text style={[type.eyebrow, { color: b.warn ? color.red : color.muted, marginBottom: 2 }]}>{b.label}</Text> : null}
        <Rich inl={b.inl} />
      </View>
    );
    case 'table': return (
      <View style={{ marginBottom: space.md }}>
        {b.rows.map((r, i) => (
          <Card key={i} style={{ padding: space.md, marginBottom: space.sm }}>
            {r.map((c, k) => <View key={k} style={{ marginBottom: 2 }}>{b.head[k]?.length ? <Rich inl={b.head[k]!} style={type.label} /> : null}<Rich inl={c} /></View>)}
          </Card>
        ))}
      </View>
    );
    case 'flow': return <View style={{ marginBottom: space.md, gap: space.sm }}>{b.items.map((it, i) => <Row key={i} style={{ alignItems: 'flex-start' }}><Num n={it.n} /><View style={{ flex: 1 }}><Rich inl={it.a} style={{ fontFamily: font.semi, color: color.ink }} /><Rich inl={it.d} style={type.small} /></View></Row>)}</View>;
    case 'phones': return (
      <View style={{ marginBottom: space.md }}>
        {b.items.map((it, i) => <View key={i}><Row style={{ alignItems: 'flex-start' }}><Num n={it.n} /><Rich inl={it.cap} style={{ flex: 1 }} /></Row>{it.fig ? <GuideFigure fig={it.fig} site={site} /> : null}</View>)}
      </View>
    );
  }
}

const s = StyleSheet.create({
  option: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line, marginBottom: space.sm },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  none: { minHeight: 40, paddingHorizontal: space.md, justifyContent: 'center' },
  lookup: { borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, marginTop: -space.sm, marginBottom: space.md, backgroundColor: color.white },
  lookupRow: { paddingVertical: space.md, paddingHorizontal: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  mono: { fontFamily: font.medium, backgroundColor: color.field, color: color.ink },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numText: { color: color.white, fontFamily: font.displayHeavy, fontSize: 13 },
  pin: { position: 'absolute', width: 24, height: 24, marginLeft: -12, marginTop: -12, borderRadius: 12, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: color.white },
  hl: { position: 'absolute', borderWidth: 2, borderColor: color.red, borderRadius: radius.sm },
  phone: { width: '70%', borderWidth: 6, borderColor: color.black, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: color.black },
  browser: { width: '100%', borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, borderRadius: radius.md, overflow: 'hidden' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: space.sm, backgroundColor: color.field },
  dotBar: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.line },
  box: { borderRadius: radius.md, borderWidth: 1, borderColor: color.line, backgroundColor: color.field, padding: space.md, marginBottom: space.md }
});
