import { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutAnimation, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { applyChange, BOOKING_NOTE, bookingNote, CADENCES, CHANNELS, channelNote, clockWords, summaryLine, type Channel, type PrefChange, type PrefState, type PrefType } from '@/shared';
import { ADMIN_EMAIL_NOTE, BOOKING_NOTE_CODES, minutesToTime, timeToMinutes } from '@/logic/account/shared';
import { color, font, radius, space, type } from '@/theme';
import { Badge, Busy, Check, Chip, Failed, Small, Wrap } from '@/ui/kit';
import { Select } from '@/ui/renter/booking';
import { clock12, timeOptions } from '@/logic/renter/shared';
import { Section } from '@/ui/account/parts';

// Notification preferences (release 48, web features/notifications/NotificationPrefs.tsx): the summary line, the channel
// notes, how often, quiet hours with their times, everything optional off, each kind by push, email and text, and the
// Always on kinds. A switch moves at once; a refusal puts it back with the site's words. One panel for Account >
// Notifications and Settings > Notifications; a referral partner's own page passes its choices and its own save (no sign-in).
export type PrefPortal = 'renter' | 'owner' | 'investor' | 'staff' | 'admin';

type Saved = { ok: true; data: unknown } | { ok: false; message: string };
export function NotifyPrefs({ portal = 'renter', idp = 'np', initial, save }: { portal?: PrefPortal; idp?: string; initial?: PrefState; save?: (change: PrefChange) => Promise<Saved> }) {
  const { api } = useApp();
  const [s, setS] = useState<PrefState | null>(initial ?? null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const saved = useRef<PrefState | null>(initial ?? null);
  const load = useCallback(async () => {
    setFailed(false);
    const r = await api.call('me.notifyPrefs', { query: { portal } });
    if (r.ok) { saved.current = r.data as PrefState; setS(r.data as PrefState); } else setFailed(true);
  }, [api, portal]);
  useEffect(() => { if (!initial) void load(); }, [load, initial]);

  if (failed && !s) return (
    <View testID={`${idp}-error`}><Failed message="Your notification preferences did not load. Nothing was changed." onRetry={() => void load()} /></View>);
  if (!s) return <Busy label="Loading your preferences" />;

  const send = async (change: PrefChange, key: string, done = 'Saved.') => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setS((cur) => (cur ? applyChange(cur, change) : cur));
    setBusy((b) => new Set(b).add(key));
    setMsg(null);
    const r: Saved = save ? await save(change) : await api.call('me.notifyPrefsSave', { body: { portal, ...change } as never });
    setBusy((b) => { const n = new Set(b); n.delete(key); return n; });
    if (r.ok) { saved.current = r.data as PrefState; setS(r.data as PrefState); setMsg({ ok: true, text: done }); }
    else { setS(saved.current); setMsg({ ok: false, text: r.message }); }
  };
  const quietTime = (which: 'quiet_from' | 'quiet_until', v: string) => {
    const m = timeToMinutes(v);
    if (m === null || m === s.profile[which]) return;
    void send({ [which]: m } as PrefChange, which);
  };
  const notes = CHANNELS.map((c) => ({ ...c, note: channelNote(s, c.key) })).filter((c) => c.note);
  const optional = s.groups.filter((g) => !g.locked);
  const locked = s.groups.filter((g) => g.locked);
  const cannot = (c: Channel) => (c === 'email' ? !s.channels.email.address : !s.channels[c].on);

  const row = (t: PrefType) => (
    <View key={t.code} style={{ paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line }} testID={`${idp}-type-${t.code}`}>
      <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{t.label}</Text>
      {t.detail ? <Small>{t.detail}</Small> : null}
      {BOOKING_NOTE_CODES.includes(t.code) && bookingNote(t) ? <View testID={`${idp}-booking-note-${t.code}`} style={{ backgroundColor: color.field, padding: space.sm, borderRadius: space.sm, marginTop: space.xs }}><Small>{BOOKING_NOTE}</Small></View> : null}
      {!t.live ? <View testID={`${idp}-soon-${t.code}`}><Small>Starts when your tracker is installed. Your choice is kept.</Small></View> : null}
      {t.locked ? <View style={{ marginTop: space.xs, alignSelf: 'flex-start' }}><Badge label="Always on" tone="muted" /></View>
        : <Wrap style={{ marginTop: space.xs }}>{CHANNELS.map((c) => t.channels.includes(c.key)
            ? <Chip key={c.key} label={`${c.label} ${t[c.key] ? 'on' : 'off'}`} on={t[c.key]} onPress={() => { if (!busy.has(`${t.code}:${c.key}`) && !cannot(c.key)) void send({ type: t.code, channel: c.key, on: !t[c.key] }, `${t.code}:${c.key}`); }} testID={`${idp}-${t.code}-${c.key}`} />
            : <View key={c.key} accessibilityLabel={`${c.label}: not sent this way`} style={{ justifyContent: 'center', minHeight: 40, paddingHorizontal: space.sm }}><Small>{c.label} n/a</Small></View>)}</Wrap>}
    </View>
  );

  return (
    <View testID={`${idp}-prefs`}>
      <Text style={[type.body, { color: color.ink, fontFamily: font.semi, marginBottom: space.sm }]} testID={`${idp}-summary`}>{summaryLine(s)}</Text>
      {s.admin_email ? <View testID={`${idp}-admin-email`}><Small style={{ marginBottom: space.sm }}>{ADMIN_EMAIL_NOTE}</Small></View> : null}
      {notes.length ? <View accessibilityLabel="About your channels" style={{ backgroundColor: color.field, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, gap: space.xs, marginBottom: space.sm }}>
        {notes.map((c) => <View key={c.key} testID={`${idp}-note-${c.key}`}><Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>{c.label}.</Text> {c.note}</Text></View>)}</View> : null}
      {msg ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: msg.ok ? color.okStrong : color.red, marginVertical: space.xs }]} testID={`${idp}-status`}>{msg.text}</Text> : null}

      {s.kind === 'user' ? (
        <Section title="How often">
          <View accessibilityRole="radiogroup" accessibilityLabel="How often optional emails arrive"><Wrap>
            {CADENCES.map((c) => <Chip key={c.key} label={c.label} on={s.profile.cadence === c.key} onPress={() => { if (!busy.has('cadence')) void send({ cadence: c.key }, 'cadence'); }} testID={`${idp}-cadence-${c.key}`} />)}
          </Wrap></View>
          <Small style={{ marginVertical: space.sm }}>{CADENCES.find((c) => c.key === s.profile.cadence)?.hint} The kinds marked Always on come at once, whatever you choose.</Small>
          <Check label="Quiet hours" on={s.profile.quiet_on} onChange={(v) => { if (!busy.has('quiet_on')) void send({ quiet_on: v }, 'quiet_on'); }} testID={`${idp}-quiet-on`} />
          {/* the site's two 15-minute time lists, shown always and off while quiet hours are off */}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {(['quiet_from', 'quiet_until'] as const).map((k) => { const v = minutesToTime(s.profile[k]); return (
              <View key={k} style={{ flex: 1 }}><Select label={k === 'quiet_from' ? 'From' : 'Until'} value={v} disabled={!s.profile.quiet_on} options={timeOptions(15, v).map((t) => [t, clock12(t)] as [string, string])}
                onChange={(x) => quietTime(k, x)} testID={`${idp}-${k === 'quiet_from' ? 'quiet-from' : 'quiet-until'}`} /></View>); })}
          </View>
          <Small style={{ marginBottom: space.sm }}>{s.profile.quiet_on ? `Optional phone alerts and texts wait from ${clockWords(s.profile.quiet_from)} until ${clockWords(s.profile.quiet_until)}, Toronto time.` : 'Optional phone alerts and texts wait until morning while quiet hours are on.'}</Small>
          <Check label="Turn every optional notification off" on={s.profile.all_off}
            onChange={(v) => { if (!busy.has('all_off')) void send({ all_off: v }, 'all_off', v ? 'Every optional notification is off.' : 'Your own choices are back on.'); }} testID={`${idp}-all-off`} />
          <Small>You still see them in your portal. The kinds marked Always on still reach you.</Small>
        </Section>) : null}

      {optional.map((g) => (
        <Section key={g.name} title={g.name} testID={`${idp}-group`}>
          <View style={{ opacity: s.profile.all_off ? 0.55 : 1 }}>{g.types.map(row)}</View>
        </Section>))}
      {optional.length === 0 ? (
        <View style={{ paddingVertical: space.lg }}><Text style={[type.h3, { marginBottom: space.xs }]}>Nothing optional here.</Text><Small>Everything this account gets is listed below and is always sent.</Small></View>) : null}

      {locked.map((g) => (
        <Section key={g.name} title="Always on" testID={`${idp}-locked`} tint>
          <Small style={{ marginBottom: space.sm }}>These are about your security, your agreements, your money{s.portal === 'renter' ? ' and your booking' : s.staff ? ' and the work assigned to you' : ''}. They cannot be switched off.</Small>
          {g.types.map(row)}
        </Section>))}
    </View>
  );
}
