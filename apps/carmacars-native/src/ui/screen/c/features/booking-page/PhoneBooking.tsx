import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PhoneBookingProps } from '../../../../../../../../web/src/features/booking-page/PhoneBooking.tsx';
import type { SNode } from '../../../../../shared.ts';
import { color, font, lift, radius, textSize } from '@/theme';
import { Icon, type IconName } from '@/ui/icons';
import { Button } from '@/ui/kit';
import { useWindow } from '@/ui/layout';
import { Avatar, CarStage, Pill, RAISED, carHeight, EDGE } from '@/ui/look';
import { picOf } from '@/ui/clients/phone/work';
import { RowPlace, rowLook } from '../../../place';
import { nodesOf, registerClient, type ClientProps } from '../../../registry';
import { Nodes } from '../../../render';

// REQ-1323: the top of one booking (web/src/features/booking-page/PhoneBooking.tsx). The site's head was a strip of rival
// buttons, a table of facts and a card for the next step, a screen and a half before anything else: here the car stands on
// its stage with what happens next and the one red button, then who has it and from when to when, then round buttons for
// the rest. Everything else an Admin can do waits behind "More".
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
/** The menu of the other actions, as the page wrote it (features/admin/NextStep.tsx MoreActions). */
const menuOf = (ns: SNode[] | undefined): SNode[] => (ns ?? []).flatMap((n) => {
  if (n.t === 'text') return [];
  const cls = n.t === 'el' && typeof n.a?.className === 'string' ? n.a.className.split(' ') : [];
  return cls.includes('adm-more__menu') ? n.kids ?? [] : menuOf(n.kids);
});

function PhoneBooking({ p, kids, ctx }: ClientProps) {
  const x = p as unknown as PhoneBookingProps;
  const [more, setMore] = useState(false);
  const { width, fontScale } = useWindow();
  const wide = width >= 700, big = fontScale > 1.2;
  const main = nodesOf(p.main), menu = menuOf(kids), contact = nodesOf(p.contact);
  const step = x.step, act = step?.action;
  const need = step?.essentials ?? [];
  const circle = (k: string, icon: IconName, label: string, say: string, onPress: () => void, testID?: string, on = false) => (
    <Pressable key={k} testID={testID} accessibilityRole="button" accessibilityLabel={say} accessibilityState={k === 'more' ? { expanded: on } : undefined} onPress={onPress} style={({ pressed }) => [s.circleBox, big && { minWidth: 84 }, pressed && { opacity: 0.6 }]}>
      <View style={[RAISED, s.circle, on && { backgroundColor: color.black }]}><Icon name={icon} size={22} tint={on ? color.white : color.ink} /></View>
      <Text style={s.circleT}>{label}</Text>
    </Pressable>);
  const hero = (
    <View style={s.hero}>
      <CarStage dark {...picOf(x.pic)} alt={x.car?.name} style={{ height: wide ? 260 : carHeight(width - EDGE * 2), borderRadius: 0 }} icon={56} />
      <View style={{ padding: 16, paddingTop: 12, gap: 12 }}>
        <Pressable disabled={!x.car?.href} onPress={() => x.car?.href && ctx.open(x.car.href)} accessibilityRole={x.car?.href ? 'link' : undefined} style={{ gap: 2 }}>
          <Text accessibilityRole="header" style={s.car}>{x.car?.name ?? x.number}</Text>
          <Text style={s.quiet}>{[x.number, x.car?.sub].filter(Boolean).join(' \u00b7 ')}</Text>
        </Pressable>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{x.pills.map((t) => <Pill key={t.label} label={cap(t.label)} tone={t.tone ?? 'grey'} />)}</View>
        {x.at >= 0 ? (
          <View accessible accessibilityLabel={`Step ${x.at + 1} of ${x.steps.length}: ${x.steps[x.at]}`} style={{ flexDirection: 'row', gap: 4 }}>
            {x.steps.map((l, i) => <View key={l} style={[s.seg, i < x.at && { backgroundColor: color.white }, i === x.at && { backgroundColor: color.red }]} />)}
          </View>) : null}
        {step ? (
          <View testID="next-step" style={{ gap: 4 }}>
            <Text testID="next-step-text" style={s.say}>{step.text}</Text>
            <Text testID="next-step-who" style={s.quiet}>Who: {step.who}</Text>
            {need.length ? <View testID="next-step-essentials" accessibilityLabel="Before the car goes out" style={{ gap: 6, marginTop: 8 }}>{need.map((e) => (
              <View key={e.key} testID={`essential-${e.key}`} accessible accessibilityLabel={`${e.done ? 'Done' : 'Needed'}: ${e.label}`} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Icon name={e.done ? 'check' : 'alert'} size={18} tint={e.done ? color.go : color.onDarkRed} /><Text style={[s.need, e.done && { color: color.onDark }]}>{e.label}</Text>
              </View>))}</View> : null}
          </View>) : null}
        {main.length || act ? <RowPlace.Provider value="hero"><View style={{ gap: 8 }}>
          {main.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Nodes nodes={main} /></View> : null}
          {act ? <Button {...rowLook('hero', !main.length)} label={act.label} onPress={() => ctx.open(act.href)} testID={act.testId} /> : null}
        </View></RowPlace.Provider> : null}
      </View>
    </View>);
  const card = (
    <View style={[RAISED, { overflow: 'hidden' }]} testID="booking-summary">
      {x.renter ? (
        <View style={s.who}>
          <Pressable testID="renter-profile-link" disabled={!x.renter.href} onPress={() => x.renter?.href && ctx.open(x.renter.href)} accessibilityRole="button" accessibilityLabel={`${x.renter.name}, renter profile`} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }, pressed && { opacity: 0.6 }]}>
            {big ? null : <Avatar name={x.renter.name} size={44} />}
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.name}>{x.renter.name}</Text><Text style={s.sub}>{x.renter.href ? 'Renter profile' : 'Renter'}</Text></View>
          </Pressable>
          {contact.length ? <View><Nodes nodes={contact} /></View> : null}
        </View>) : null}
      <View style={[s.dates, big && { flexDirection: 'column', gap: 12 }]}>
        {([['Pickup', x.from], ['Return', x.to]] as const).map(([k, d], i) => (
          <View key={k} style={[{ flexGrow: 1, flexShrink: 1, flexBasis: big ? 'auto' : 0, minWidth: 0 }, i > 0 && !big && s.dateR]}>
            <Text style={s.k}>{k}</Text><Text style={s.day}>{d.day}</Text><Text style={s.sub}>{d.time}</Text><Text testID={i ? undefined : 'booking-summary-places'} style={s.sub}>{d.place}</Text>
          </View>))}
      </View>
      <View style={[s.facts, big && { flexDirection: 'column', gap: 10 }]}>{x.facts.map((f, i) => (
        <View key={f.label} accessible accessibilityLabel={`${f.label}: ${f.value}`} style={[big ? null : { flexGrow: i === 0 ? 1 : 2, flexShrink: 1, flexBasis: 0 }, { minWidth: 0 }]}><Text style={s.k}>{f.label}</Text><Text style={s.fact}>{f.value}</Text></View>))}</View>
    </View>);
  const rest = (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: big ? 'wrap' : 'nowrap', justifyContent: big ? 'flex-start' : 'space-around', gap: 4 }}>
        {x.acts.map((a) => circle(a.label, a.icon as IconName, a.label, a.say, () => ctx.open(a.href), a.testId))}
        {menu.length ? circle('more', 'grid', 'More', 'More actions', () => setMore(!more), 'more-actions-open', more) : null}
      </View>
      {more ? <View testID="more-actions" style={[RAISED, { padding: 14 }]}><RowPlace.Provider value="row"><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Nodes nodes={menu} /></View></RowPlace.Provider></View> : null}
    </View>);
  // two places of their own, not the one column turned: opening an iPhone Duo kept the column's widths and left the renter a sliver
  if (wide) return <View key="beside" style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start', marginBottom: 14 }}><View style={{ flex: 1, minWidth: 0 }}>{hero}</View><View style={{ flex: 1, minWidth: 0, gap: 14 }}>{card}{rest}</View></View>;
  return <View key="under" style={{ gap: 14, marginBottom: 14 }}>{hero}{rest}{card}</View>;
}
registerClient('features/booking-page/PhoneBooking.tsx#PhoneBooking', PhoneBooking);

const GREY = color.groupedText, LIGHT = color.onDark, HAIR = color.hair;
const s = StyleSheet.create({
  hero: { backgroundColor: color.stage, borderRadius: radius.lg, overflow: 'hidden', boxShadow: lift.stage },
  car: { fontFamily: font.displayHeavy, fontSize: textSize.figure, lineHeight: 29, letterSpacing: -0.4, color: color.white },
  quiet: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: LIGHT },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: color.nightLine },
  say: { fontFamily: font.semi, fontSize: textSize.lead, lineHeight: 23, color: color.white },
  need: { fontFamily: font.medium, fontSize: textSize.sub, lineHeight: 20, color: color.white, flexShrink: 1 },
  who: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: 14 },
  name: { fontFamily: font.display, fontSize: textSize.d4, lineHeight: 23, color: color.ink }, sub: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: GREY },
  dates: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR, padding: 14 },
  dateR: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: HAIR, paddingLeft: 14, marginLeft: 14 },
  k: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: GREY }, day: { fontFamily: font.display, fontSize: textSize.d4, lineHeight: 23, color: color.ink, marginTop: 1 },
  facts: { flexDirection: 'row', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR, padding: 14 }, fact: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink, fontVariant: ['tabular-nums'] },
  circleBox: { alignItems: 'center', gap: 6, minWidth: 64 }, circle: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' }, circleT: { fontFamily: font.medium, fontSize: textSize.xs, lineHeight: 17, color: color.ink }
});
