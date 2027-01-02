import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CarPic } from '../../../../../../web/src/features/phone/Phone.tsx';
import { color, font, space, textSize, type } from '@/theme';
import { CarStage, RAISED, carHeight, EDGE } from '@/ui/look';
import { useWindow } from '@/ui/layout';
import { Icon } from '@/ui/icons';
import { keep } from '@/logic/keep';
import { Appear, Button, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { CarThumb, picOf } from '../phone/work';
import { cardSteps, cardTitle, clockText, lateDay, nextStep, officeNote, type Card } from './model';
import { Done, FdIcon, Plate } from './parts';
import { StartButton } from './StartChecklist';
import { AddonTicks, CarUpdate, CleanCheck, PhotoStart, PrepItems } from './Steps';

// web/src/features/field-portal/WorkCard.tsx: one card of the Today list. The time, what it is, the car and its plate, the
// steps of the card ticked as they are done, one big button for the next step (it opens that step right on the card), and
// the rest folded under More: the place in maps, the renter's call or text, helping the renter, what stops the pickup.
const maps = (p: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p)}`;
const digits = (n: string) => n.replace(/[^\d+]/g, '');

export const WorkCard: ClientComp<{ c: Card; now: number; pic?: CarPic | null; first?: boolean }> = ({ p: { c, now, pic, first }, ctx }) => {
  const { width, fontScale } = useWindow();
  // the one to do now is large, its car on the stage; the others keep it small beside their words
  const big = !!first && !!(pic?.cut || pic?.photo);
  const look = first ? 'primary' as const : 'light' as const;
  const quiet = first ? undefined : { backgroundColor: color.fill, marginBottom: 0 };
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const step = nextStep(c);
  const steps = cardSteps(c);
  const at = c.at ? new Date(c.at).getTime() : null;
  const soon = !c.done && at !== null && at - now < 90 * 60_000 && at - now > -3 * 3_600_000;
  const jobHref = c.type === 'job' && c.id ? `/staff/field/jobs/${c.id}` : null;
  const primary = () => {
    if (step.what === 'open' && c.id && (c.leg === 'pickup' || c.leg === 'return')) return <StartButton job={c.id} status={c.status ?? 'scheduled'} label={step.label} testId={c.leg === 'pickup' ? 'field-checkout' : 'field-checkin'} open={ctx.open} variant={look} style={quiet} />;
    if (step.what === 'open' && jobHref) return <Button label={step.label} variant={look} style={quiet} onPress={() => ctx.open(jobHref)} testID="card-go" />;
    if (step.what === 'done') return <Done text="Done" />;
    return <Button label={open ? 'Close' : step.label} variant={open ? 'light' : look} style={open ? { backgroundColor: color.fill, marginBottom: 0 } : quiet} onPress={() => setOpen(!open)} testID="card-go" />;
  };
  return (
    <View testID={c.type === 'job' ? 'job-card' : 'work-card'} style={[RAISED, { overflow: 'hidden', marginBottom: 12 }, c.done && { opacity: 0.6 }]}>
      {big ? <CarStage {...picOf(pic)} alt={c.vehicle.name} style={{ height: carHeight(width - EDGE * 2, 240), borderRadius: 0 }} icon={56} /> : null}
      <View style={{ padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        {big ? null : <CarThumb pic={pic} w={fontScale > 1.3 ? 76 : 96} />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={[s.what, { flexShrink: 1 }, big && { fontSize: textSize.title, lineHeight: 25 }]}>{cardTitle(c)}</Text>
            {c.at && c.type !== 'prep' ? <Text style={[s.time, soon && { color: color.red }]}>{clockText(c.at)}</Text> : null}
          </View>
          <Text style={s.sub}>{c.vehicle.name}</Text>
          {c.booking ? <Text style={s.sub}>{keep([c.booking.renter, c.booking.number].filter(Boolean).join(' · '))}</Text> : null}
        </View>
      </View>
      {lateDay(c, now) ? <Text testID="card-late" style={[s.sub, { color: color.red, fontFamily: font.semi }]}>{lateDay(c, now)}</Text> : null}
      {c.vehicle.plate || c.place ? <View style={s.id}>
        {c.vehicle.plate ? <Plate plate={c.vehicle.plate} /> : null}
        {c.place ? <View style={[s.line, { flexShrink: 1, gap: 4 }]}><FdIcon name="pin" size={16} tint={color.muted} /><Text style={[s.sub, { flexShrink: 1 }]}>{c.place}</Text></View> : null}
      </View> : null}
      {c.type === 'service' && c.why ? <Text style={[type.body, { color: color.ink }]}>{c.why}</Text> : null}
      {c.type === 'service' && c.update ? <Small>Last update: {c.update.status.replace(/_/g, ' ')}{c.update.note ? `, ${c.update.note}` : ''}{c.update.by ? ` (${c.update.by})` : ''}</Small> : null}
      {c.type === 'clean' ? <Small>{c.days != null ? `Last checked clean ${c.days} day${c.days === 1 ? '' : 's'} ago.` : 'No clean check on record yet.'}</Small> : null}
      {steps.length > 0 ? (
        <View accessibilityLabel="Steps" style={{ gap: 8 }}>
          {steps.map((x) => (
            <View key={x.label} style={s.line} accessible accessibilityLabel={`${x.label}${x.done ? ', done' : ', to do'}`}>
              <View style={[s.mark, x.done && { backgroundColor: color.ok, borderColor: color.ok }]}>{x.done ? <FdIcon name="check" size={14} tint={color.white} /> : null}</View>
              <Text style={[type.body, { flex: 1 }, x.done && { color: color.muted }]}>{x.label}</Text>
            </View>))}
        </View>) : null}
      {officeNote(c.instructions) ? <View style={s.note}><Text style={s.sub}><Text style={{ fontFamily: font.semi, color: color.ink }}>From the office:</Text> {officeNote(c.instructions)}</Text></View> : null}
      {primary()}
      {open && step.what === 'clean' ? <CleanCheck c={c} ctx={ctx} onDone={() => setOpen(false)} /> : null}
      {open && step.what === 'addons' ? <AddonTicks addons={c.addons ?? []} ctx={ctx} /> : null}
      {open && step.what === 'update' ? <CarUpdate c={c} ctx={ctx} /> : null}
      {open && step.what === 'photos' ? <PhotoStart c={c} ctx={ctx} /> : null}
      {open && step.what === 'prep' ? <PrepItems c={c} ctx={ctx} /> : null}
      {jobHref || ((c.place || c.booking) && !c.done) ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 }}>
        {jobHref ? <Pressable accessibilityRole="link" onPress={() => ctx.open(jobHref)} testID="open-job" style={s.link}><Text style={s.linkT}>Open the {c.leg === 'return' ? 'return' : c.leg === 'pickup' ? 'pickup' : 'job'}</Text></Pressable> : <View />}
        {(c.place || c.booking) && !c.done ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={s.link} hitSlop={4}>
          <Text style={s.linkT}>More</Text><View style={{ transform: [{ rotate: more ? '180deg' : '0deg' }] }}><Icon name="down" size={14} tint={color.groupedText} /></View></Pressable> : null}
      </View> : null}
      {(c.place || c.booking) && !c.done ? (
        <View>
          {more ? (
            <Appear>
              {c.place ? <Button label="Open in maps" variant="outline" onPress={() => void Linking.openURL(maps(c.place!))} /> : null}
              {c.booking?.mobile ? <>
                <Button label={`Call ${c.booking.renter ?? 'the renter'}`} variant="outline" testID="card-renter-call" onPress={() => void Linking.openURL(`tel:${digits(c.booking!.mobile!)}`)} />
                <Button label="Text" variant="outline" testID="card-renter-text" onPress={() => void Linking.openURL(`sms:${digits(c.booking!.mobile!)}`)} />
              </> : null}
              {c.booking ? <Button label="Help the renter: pay, deposit, ID, sign" variant="outline" testID="card-help" onPress={() => ctx.open(`/staff/field/help/${c.booking!.number}`)} /> : null}
              {c.addons && c.addons.length > 0 && step.what !== 'addons' ? <AddonTicks addons={c.addons} ctx={ctx} /> : null}
              {(c.blockers?.length ?? 0) > 0 ? <>
                <Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>What stops the pickup now</Text>
                {c.blockers!.map((b) => <Text key={b.code} style={type.small}>{'•'} {b.label}</Text>)}
              </> : null}
            </Appear>) : null}
        </View>) : null}
      </View>
    </View>
  );
};

const s = StyleSheet.create({
  what: { fontFamily: font.display, fontSize: textSize.lead, lineHeight: 22, color: color.ink },
  time: { fontFamily: font.display, fontSize: textSize.lead, lineHeight: 22, color: color.ink, fontVariant: ['tabular-nums'] },
  sub: { fontFamily: font.text, fontSize: textSize.sub, lineHeight: 20, color: color.groupedText },
  id: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  note: { backgroundColor: color.wash, borderRadius: 12, padding: 12 },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.quiet, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 44, marginVertical: -4, flexDirection: 'row', alignItems: 'center', gap: 6 }, linkT: { fontFamily: font.semi, fontSize: textSize.sub, lineHeight: 20, color: color.nightLine, textDecorationLine: 'underline', textDecorationColor: color.red }
});
