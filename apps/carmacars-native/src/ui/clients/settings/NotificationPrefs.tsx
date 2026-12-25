// Mirrors web/src/features/notifications/NotificationPrefs.tsx
import { useRef, useState, type ReactNode } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';
import { Appear, Card, H3, Notice, P, Small } from '@/ui/kit';
import { Icon, type IconName } from '@/ui/icons';
import { ListGroup, ListRow } from '@/ui/list';
import { IconTile } from '@/ui/look';
import { WhenField } from '@/ui/inputs';
import { applyChange, bookingNote, CADENCES, CHANNELS, channelNote, clockWords, summaryLine, BOOKING_NOTE, type Channel, type PrefChange, type PrefState, type PrefType } from '@/shared';
import { ADMIN_EMAIL_NOTE, APP_INSTEAD, appInsteadShown, BOOKING_NOTE_CODES, minutesToTime, switchKey, timeToMinutes } from '../../../../../../web/src/features/notifications/prefs.ts';
import { Pick, useCall } from './_ui';
import { color, font, space, textSize, type } from '@/theme';
import type { ClientComp } from '../types';

/** One kind of notification: its name, a grey line about it, and a chip for each way it can reach the person. */
function Row({ t, s, busy, onSwitch, idp, last }: { t: PrefType; s: PrefState; busy: Set<string>; onSwitch: (t: PrefType, c: Channel, on: boolean) => void; idp: string; last: boolean }) {
  return (
    <View testID={`${idp}-type-${t.code}`} style={{ paddingVertical: 12, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: color.hair }}>
      <Text style={[type.body, { color: color.ink, fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21 }]}>{t.label}</Text>
      {t.detail ? <Small style={{ marginTop: 2 }}>{t.detail}</Small> : null}
      {BOOKING_NOTE_CODES.includes(t.code) && !t.locked && bookingNote(t) ? <Small style={{ marginTop: 2 }}>{BOOKING_NOTE}</Small> : null}
      {!t.live ? <Small style={{ marginTop: 2 }}>Starts when your tracker is installed. Your choice is kept.</Small> : null}
      {t.locked ? null : (
        <View accessibilityLabel={t.label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {CHANNELS.map((c) => {
            if (!t.channels.includes(c.key)) return null;
            const k = switchKey(t.code, c.key), on = t[c.key];
            const cannot = c.key === 'email' ? !s.channels.email.address : !s.channels[c.key].on;
            return (
              <Pressable key={c.key} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: cannot }} accessibilityLabel={`${t.label}: ${c.label}`} hitSlop={5} testID={`${idp}-${t.code}-${c.key}`}
                onPress={() => { if (!busy.has(k) && !cannot) onSwitch(t, c.key, !on); }} style={[st.way, on && { backgroundColor: color.black, borderColor: color.black }, cannot && { opacity: 0.45 }]}>
                <Icon name={on ? 'tick' : WAY[c.key]} size={16} tint={on ? color.white : color.groupedText} stroke={on ? 2.4 : 1.8} />
                <Text style={{ fontFamily: font.semi, fontSize: textSize.sm, lineHeight: 18, color: on ? color.white : color.nightLine }}>{c.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
const WAY: Record<Channel, IconName> = { push: 'phoneApp', email: 'mail', text: 'chat' };
const st = StyleSheet.create({ way: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 13, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: color.fillLine, backgroundColor: color.white } });

/** The kinds that are always sent, folded: they cannot be changed, so they do not stand in the way of what can. */
function Always({ note, children, testID }: { note: string; children: ReactNode; testID: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel="Always on" onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity')); setOpen(!open); }} hitSlop={10}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <IconTile icon="lock" size={36} /><View style={{ flex: 1 }}><H3>Always on</H3></View>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon name="down" size={18} tint={color.onDark} /></View>
      </Pressable>
      <Small style={{ marginTop: space.sm }}>{note}</Small>
      {open ? children : null}
    </Card>
  );
}

// The referral partner's page saves with the id and key of its link (savePartnerNotifyPref); the link is the page's path.
const partnerOf = (path: string) => /^\/partners\/portal\/([0-9a-f-]{36})\/([^/?#]+)/.exec(path);

/** save: a page without a sign-in saves its own way (the referral partner's native page: link.partnerNotify with its id and key). */
// the site says to install the app or use its bell; here the person is in the app
const PHONE_OFF = 'This phone has no alerts turned on yet. Allow notifications for CarmaCars in the phone\'s Settings, then choose here.';
export const NotificationPrefs: ClientComp<{ initial: PrefState & { user_id?: string }; idp?: string; save?: (change: PrefChange) => Promise<{ ok: true; data: PrefState } | { ok: false; message: string }> }> = ({ p, ctx }) => {
  const idp = p.idp ?? 'np';
  const { fn } = useCall();
  const [s, setS] = useState<PrefState>(p.initial);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const saved = useRef<PrefState>(p.initial);
  const send = async (change: PrefChange, key: string, done = 'Saved.') => {
    setS((cur) => applyChange(cur, change));
    setBusy((b) => new Set(b).add(key));
    setMsg(null);
    const pl = p.idp === 'np-partner' ? partnerOf(ctx.path) : null;
    // on a page from the website `save` is that page's server action: a description here, not a function
    const r = typeof p.save === 'function' ? await p.save(change) : pl ? await fn<PrefState>('settings.savePartnerNotifyPref', { id: pl[1], key: decodeURIComponent(pl[2]!), change })
      : await fn<PrefState>('settings.saveNotifyPref', { user: p.initial.user_id ?? null, portal: p.initial.portal, change });
    setBusy((b) => { const n = new Set(b); n.delete(key); return n; });
    if (r.ok) { saved.current = r.data; setS(r.data); setMsg({ ok: true, text: done }); } else { setS(saved.current); setMsg({ ok: false, text: r.message }); }
  };
  const quietTime = (which: 'quiet_from' | 'quiet_until', v: string) => { const m = timeToMinutes(v); if (m !== null) void send({ [which]: m } as PrefChange, which); };
  const notes = CHANNELS.map((c) => ({ ...c, note: c.key === 'push' && s.kind === 'user' && s.channels.push.on && !s.channels.push.devices ? PHONE_OFF : channelNote(s, c.key) })).filter((c) => c.note);
  const optional = s.groups.filter((g) => !g.locked);
  const locked = s.groups.filter((g) => g.locked);
  return (
    <View testID={`${idp}-prefs`}>
      <P>{msg?.ok ? `${msg.text} ${summaryLine(s)}` : summaryLine(s)}</P>
      {s.admin_email ? <Small>{ADMIN_EMAIL_NOTE}</Small> : null}
      {notes.map((c, i) => <Small key={c.key} style={{ marginBottom: i === notes.length - 1 ? space.sm : space.xs }}>{`${c.label}: ${c.note!.charAt(0).toLowerCase()}${c.note!.slice(1)}`}</Small>)}
      {msg && !msg.ok ? <Appear><Notice tone="bad">{msg.text}</Notice></Appear> : null}

      {s.kind === 'user' ? (
        <Card>
          <H3>How often</H3>
          <Pick label="How often optional emails arrive" value={s.profile.cadence} disabled={busy.has('cadence')} options={CADENCES.map((c) => [c.key, c.label] as [typeof c.key, string])} onChange={(k) => void send({ cadence: k }, 'cadence')} testID={`${idp}-cadence`} />
          <Small>{`${CADENCES.find((c) => c.key === s.profile.cadence)?.hint ?? ''} The kinds marked Always on come at once, whatever you choose.`}</Small>
        </Card>
      ) : null}
      {s.kind === 'user' ? (
        <Card>
          <ListRow bare icon="clock" label="Quiet hours" on={s.profile.quiet_on} onToggle={(on) => { if (!busy.has('quiet_on')) void send({ quiet_on: on }, 'quiet_on'); }} testID={`${idp}-quiet-on`} />
          {s.profile.quiet_on ? <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.sm }}>
            <WhenField label="From" mode="time" value={minutesToTime(s.profile.quiet_from)} onChange={(v) => quietTime('quiet_from', v)} testID={`${idp}-quiet-from`} />
            <WhenField label="Until" mode="time" value={minutesToTime(s.profile.quiet_until)} onChange={(v) => quietTime('quiet_until', v)} testID={`${idp}-quiet-until`} />
          </View> : null}
          <Small>{s.profile.quiet_on ? `Optional phone alerts and texts wait from ${clockWords(s.profile.quiet_from)} until ${clockWords(s.profile.quiet_until)}, Toronto time.` : 'Optional phone alerts and texts wait until morning while quiet hours are on.'}</Small>
        </Card>
      ) : null}
      {s.kind === 'user' ? (
        <ListGroup foot={appInsteadShown(s) ? APP_INSTEAD.hint : 'Turn on alerts for this phone to use this.'}>
          <ListRow icon="bell" label="Turn every optional notification off" hint="You still see them in your portal. The kinds marked Always on still reach you." on={s.profile.all_off} onToggle={(on) => { if (!busy.has('all_off')) void send({ all_off: on }, 'all_off', on ? 'Every optional notification is off.' : 'Your own choices are back on.'); }} testID={`${idp}-all-off`} />
          <ListRow icon="phoneApp" label={APP_INSTEAD.label} on={!!s.profile.app_instead} onToggle={(on) => { if (!busy.has('app_instead') && (appInsteadShown(s) || !on)) void send({ app_instead: on }, 'app_instead', on ? APP_INSTEAD.done : APP_INSTEAD.undone); }} testID={`${idp}-app-instead`} />
        </ListGroup>
      ) : null}

      {optional.map((g) => (
        <Card key={g.name} testID={`${idp}-group`}>
          <H3>{g.name}</H3>
          <View style={{ opacity: s.profile.all_off ? 0.5 : 1 }}>
            {g.types.map((t, i) => <Row key={t.code} last={i === g.types.length - 1} t={t} s={s} busy={busy} idp={idp} onSwitch={(x, c, on) => void send({ type: x.code, channel: c, on }, switchKey(x.code, c))} />)}
          </View>
        </Card>
      ))}
      {optional.length === 0 ? <View><H3>Nothing optional here.</H3><Small>Everything this account gets is listed below and is always sent.</Small></View> : null}

      {locked.map((g) => (
        <Always key={g.name} testID={`${idp}-locked`} note={`These are about your security, your agreements, your money${s.portal === 'renter' ? ' and your booking' : s.staff ? ' and the work assigned to you' : ''}. They cannot be switched off.`}>
          {g.types.map((t, i) => <Row key={t.code} last={i === g.types.length - 1} t={t} s={s} busy={busy} idp={idp} onSwitch={() => undefined} />)}
        </Always>
      ))}
    </View>
  );
};
