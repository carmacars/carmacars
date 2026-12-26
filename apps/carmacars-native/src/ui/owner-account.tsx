import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import { type PrefState } from '@/shared';
import type { GBlock, GuideFig, Inline } from '@/logic/owner-account';
import { NotificationPrefs } from '@/ui/clients/settings/NotificationPrefs';
import { color, font, radius, space, textSize, type } from '@/theme';
import { Appear, Busy, Button, Card, Check, Chip, Empty, Field, H2, Notice, Row, Small, Wrap } from '@/ui/kit';
import { IconTile, RAISED } from '@/ui/look';
import { noTags } from '../../../../web/src/features/portal/pref-label.ts';
import { OWNER_ACCOUNT_TABS } from '../../../../web/src/features/owner/menu.ts';
import { dayClockTo } from '../../../../web/src/lib/clock.ts';
import type { Notice as SiteNotice } from '../../../../web/src/features/portal/types.ts';
import { ADDRESS, NOTICES, PREFS } from '../../../../web/src/features/app-words/owner-account.ts';
import { Pop } from '@/ui/moves';

// The owner's Account screens' parts (REQ-844 slice 4), each the native twin of a card of the website's profile and
// Notifications pages, with the same words (web/src/features/app-words/owner-account.ts) and the same server actions.

type Msg = { ok: boolean; text: string } | null;
/** A success or refusal line that arrives with the kit's fade and rise. */
export const Said = ({ msg }: { msg: Msg }) => (msg ? <Appear><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></Appear> : null);
/** A card's heading, as the site's d4 card titles. */
export const CardTitle = ({ children }: { children: ReactNode }) => <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{children}</Text>;

/** Account's three tabs, on Account and on Banking (REQ-1323). */
export function AccountTabs({ current, counts, onPick }: { current: string; counts: Record<string, number>; onPick: (key: string) => void }) {
  return (
    <Wrap style={{ marginBottom: space.lg }}>
      {OWNER_ACCOUNT_TABS.map((t) => <Chip key={t.key} label={counts[t.key] ? `${t.label} (${counts[t.key]})` : t.label} on={current === t.key} onPress={() => onPick(t.key)} testID={`account-tab-${t.key}`} />)}
    </Wrap>
  );
}

/** A radio row with a title and a line under it (the site's .option). */
export function Option({ title, body, on, onPress, disabled, testID }: { title: string; body?: string; on: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} accessibilityLabel={title} disabled={disabled} onPress={onPress}
      style={[s.option, on && { borderColor: color.ink }, disabled && { opacity: 0.5 }]}>
      <View style={[s.radio, on && { borderColor: color.red }]}>{on ? <Pop style={s.dot} /> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{title}</Text>
        {body ? <Small>{body}</Small> : null}
      </View>
    </Pressable>
  );
}

// ---------------------------------------------------------------- Notification preferences
/** One portal's notification choices: loads them and draws the one shared NotificationPrefs part (build once, REQ-791).
 *  Used by the app's Notifications settings and the owner's Account > Notifications. */
export function NotifyPrefs({ portal, idp = 'np', version = 0 }: { portal: 'renter' | 'owner' | 'investor' | 'staff' | 'admin'; idp?: string; /** a pull to refresh: a new number loads again */ version?: number }) {
  const { api, open } = useApp();
  const [st, setS] = useState<PrefState | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const r = await api.call('me.notifyPrefs', { query: { portal } });
    if (r.ok) { setS(r.data as PrefState); setFailed(false); } else setFailed(true);
  }, [api, portal]);
  useEffect(() => { void load(); }, [load, version]);
  if (failed && !st) return <View testID={`${idp}-error`}><Notice tone="bad" title={PREFS.failedTitle}>{PREFS.failedBody}</Notice><Button label="Try again" variant="outline" onPress={() => void load()} /></View>;
  if (!st) return <Busy label={PREFS.title} />;
  return (<View><H2 style={{ marginTop: space.md }}>{PREFS.title}</H2>
    <NotificationPrefs key={version} p={{ initial: st, idp }} ctx={{ open, reload: () => void load(), path: `/${portal}/notifications` }} /></View>);
}

// ---------------------------------------------------------------- Messages and Offers and news (Notices)
/** The messages from CarmaCars, with Mark as read, and the marketing consent with its own words. */
export function NoticeList({ items, onChanged }: { items: Array<Pick<SiteNotice, 'id' | 'title' | 'body' | 'url' | 'created_at' | 'read_at'>>; onChanged: () => void }) {
  const { api, open } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // the newest 8, then a button for the rest: the settings sit under this list
  const [all, setAll] = useState(false);
  const shown = all || items.length <= 10 ? items : items.slice(0, 8);
  const mark = async (ids: string[] | null) => { setBusy(true); setErr(null); const r = await api.call('notices.read', { body: { ids: ids ?? undefined } }); setBusy(false); if (r.ok) onChanged(); else setErr(r.message); };
  if (!items.length) return <Empty icon="bell" title={NOTICES.emptyTitle} body={NOTICES.emptyBody} />;
  return (
    <View>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {items.some((n) => !n.read_at) ? <Button label={NOTICES.markAll} variant="text" onPress={() => void mark(null)} busy={busy} testID="notices-read-all" style={{ alignSelf: 'flex-end', marginBottom: space.xs }} /> : null}
      {shown.map((n, i) => {
        const to = n.url && /^\/(?!\/)/.test(n.url) ? n.url : null;
        return (
          <Appear key={n.id} delay={Math.min(i, 8) * 30}>
            <View style={s.notice} testID={`notice-${n.id}`}>
              <IconTile icon="bell" size={40} tone={n.read_at ? 'light' : 'red'} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.body, { fontFamily: n.read_at ? font.medium : font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink }]} accessibilityLabel={`${noTags(n.title)}${n.read_at ? '' : NOTICES.unread}`}>{noTags(n.title)}</Text>
                {n.body ? <Small style={{ marginTop: 2 }}>{noTags(n.body)}</Small> : null}
                <Small style={{ color: color.mark, marginTop: 4 }}>{dayClockTo(n.created_at)}</Small>
                {to || !n.read_at ? (
                  <Row style={{ marginTop: space.sm, flexWrap: 'wrap' }}>
                    {to ? <Chip label={NOTICES.open} on={false} onPress={() => open(to)} /> : null}
                    {!n.read_at ? <Chip label={NOTICES.markOne} on={false} onPress={() => void mark([n.id])} /> : null}
                  </Row>
                ) : null}
              </View>
            </View>
          </Appear>
        );
      })}
      {shown.length < items.length ? <Button label={NOTICES.older(items.length - shown.length)} variant="outline" onPress={() => setAll(true)} testID="notices-older" /> : null}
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
      <Field label={label} value={q} onChangeText={search} placeholder="Street address" autoComplete="off" autoCorrect={false} help={hint} />
      {items.length ? (
        <Appear style={s.lookup}>
          {items.map((it) => <Pressable key={it.id} accessibilityRole="button" onPress={() => choose(it)} style={s.lookupRow}><Text style={type.body}>{it.label}</Text></Pressable>)}
        </Appear>
      ) : null}
    </View>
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
          style={[r.b && { fontFamily: font.semi, color: color.ink }, r.em && { fontStyle: 'italic' }, r.mono && s.mono, r.href && { color: color.red }]}>{r.text}</Text>
      ))}
    </Text>
  );
}
const Num = ({ n }: { n: string }) => {
  // REQ-1323: the circle follows the first line when the phone's text is larger
  const grow = (Math.min(useWindowDimensions().fontScale, 1.5) - 1) * type.body.lineHeight / 2;
  return <View style={[s.num, { marginTop: 1 + grow }]}><Text style={s.numText}>{n}</Text></View>;
};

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
  notice: { ...RAISED, flexDirection: 'row', gap: 12, padding: 14, marginBottom: 10 },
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
