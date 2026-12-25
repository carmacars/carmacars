import { useEffect, useRef } from 'react';
import { AppState, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Button, Small } from '@/ui/kit';
import { sentStep, startedHref, type InPersonBoard } from '@/logic/book/web';
import { shortDate } from '@/logic/book/dates';
import { torontoDay } from '@/logic/format';
import type { ClientComp } from '../types';
import { waitWords } from '../common/rules';

// web/src/features/kiosk/InPersonList.tsx (REQ-1306): the customer tablet's requests with the one next step of each, and the
// ones a customer started and did not send. Read again every 10 seconds while the app is in front.
const span = (a?: string, b?: string) => (a && b ? `${shortDate(a.slice(0, 10))} to ${shortDate(b.slice(0, 10))}` : '');
const local = (iso: string) => torontoDay(new Date(iso));
export const InPersonList: ClientComp<{ first: InPersonBoard; base: string }> = ({ p: { first: b, base }, ctx }) => {
  const again = useRef(ctx.reload); again.current = ctx.reload;
  useEffect(() => {
    const t = setInterval(() => { if (AppState.currentState === 'active') again.current(); }, 10_000);
    return () => clearInterval(t);
  }, []);
  const ago = (iso: string) => `${waitWords((Date.now() - Date.parse(iso)) / 60_000)} ago`;
  const row = (key: string, name: string, line: string, note: string, label: string | null, href: string | null, main: boolean) => (
    <View key={key} style={{ paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: color.line, gap: space.xs }}>
      <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{name}</Text>
      {line ? <Text style={type.body}>{line}</Text> : null}
      <Small>{note}</Small>
      {label && href ? <Button size="sm" label={label} variant={main ? 'primary' : 'outline'} onPress={() => ctx.open(href)} style={{ alignSelf: 'flex-start' }} /> : null}
    </View>);
  if (!b.sent.length && !b.started.length) return <Text style={type.body} testID="in-person-empty">No customer has used the tablet today. A request sent from it shows here at once.</Text>;
  return (
    <View testID="in-person-list">
      {b.sent.map((r) => { const s = sentStep(base, r); return row(r.number, `${r.name ?? 'Customer'}  ${r.number}`, [r.car, span(local(r.pickup_at), local(r.return_at))].filter(Boolean).join(', '), `${s.status}, sent ${ago(r.at)}`, s.label, s.href, r.status === 'requested' || r.status === 'pending_payment'); })}
      {b.started.length ? <Text accessibilityRole="header" style={[type.h3, { marginTop: space.lg }]}>Started, not sent</Text> : null}
      {b.started.map((r) => row(r.id, r.name ?? r.contact ?? '', [r.car, span(r.from, r.to)].filter(Boolean).join(', '), [r.name ? r.contact : null, ago(r.at)].filter(Boolean).join(', '), 'Send an offer', startedHref(base, r), false))}
    </View>
  );
};
