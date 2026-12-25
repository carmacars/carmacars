import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Card as Box, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { cardSteps, cardTitle, clockText, lateDay, nextStep, officeNote, type Card } from './model';
import { Done, FdIcon, Plate } from './parts';
import { StartButton } from './StartChecklist';
import { AddonTicks, CarUpdate, CleanCheck, PhotoStart, PrepItems } from './Steps';

// web/src/features/field-portal/WorkCard.tsx: one card of the Today list. The time, what it is, the car and its plate, the
// steps of the card ticked as they are done, one big button for the next step (it opens that step right on the card), and
// the rest folded under More: the place in maps, the renter's call or text, helping the renter, what stops the pickup.
const maps = (p: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p)}`;
const digits = (n: string) => n.replace(/[^\d+]/g, '');

export const WorkCard: ClientComp<{ c: Card; now: number }> = ({ p: { c, now }, ctx }) => {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const step = nextStep(c);
  const steps = cardSteps(c);
  const at = c.at ? new Date(c.at).getTime() : null;
  const soon = !c.done && at !== null && at - now < 90 * 60_000 && at - now > -3 * 3_600_000;
  const t = c.at ? clockText(c.at).split(' ') : null;
  const spare = !c.must;
  const jobHref = c.type === 'job' && c.id ? `/staff/field/jobs/${c.id}` : null;
  const primary = () => {
    if (step.what === 'open' && c.id && (c.leg === 'pickup' || c.leg === 'return')) return <StartButton job={c.id} status={c.status ?? 'scheduled'} label={step.label} testId={c.leg === 'pickup' ? 'field-checkout' : 'field-checkin'} open={ctx.open} />;
    if (step.what === 'open' && jobHref) return <Button label={step.label} onPress={() => ctx.open(jobHref)} testID="card-go" />;
    if (step.what === 'done') return <Done text="Done" />;
    return <Button label={open ? 'Close' : step.label} variant={open ? 'outline' : 'primary'} onPress={() => setOpen(!open)} testID="card-go" />;
  };
  return (
    <Box testID={c.type === 'job' ? 'job-card' : 'work-card'} style={[c.done && { opacity: 0.7 }, spare && { borderStyle: 'dashed', borderWidth: 1.5 }, soon && { borderColor: color.red, borderWidth: 2 }]}>
      <View style={s.top}>
        {t && c.type !== 'prep' ? <Text style={s.time}>{t[0]}<Text style={s.ampm}> {t.slice(1).join(' ')}</Text></Text> : <View />}
        <View style={[s.kind, c.leg === 'return' ? { backgroundColor: color.black } : spare ? { backgroundColor: color.line } : null]}>
          <Text style={[type.label, { color: c.leg === 'return' ? color.white : spare ? color.ink : color.white }]} numberOfLines={1}>{cardTitle(c)}</Text>
        </View>
      </View>
      <Text style={[type.h3, { marginTop: space.sm }]}>{c.vehicle.name}</Text>
      <View style={s.id}>
        {c.vehicle.plate ? <Plate plate={c.vehicle.plate} /> : null}
        {c.booking ? <Small style={{ flexShrink: 1 }}>{[c.booking.renter, c.booking.number].filter(Boolean).join(', ')}</Small> : null}
      </View>
      {lateDay(c, now) ? <Text testID="card-late" style={[type.body, { color: color.red, fontFamily: font.semi }]}>{lateDay(c, now)}</Text> : null}
      {c.place ? <View style={s.line}><FdIcon name="pin" size={18} tint={color.muted} /><Text style={[type.body, { flex: 1 }]}>{c.place}</Text></View> : null}
      {c.type === 'service' && c.why ? <Text style={[type.body, { color: color.ink, marginBottom: space.xs }]}>{c.why}</Text> : null}
      {c.type === 'service' && c.update ? <Small>Last update: {c.update.status.replace(/_/g, ' ')}{c.update.note ? `, ${c.update.note}` : ''}{c.update.by ? ` (${c.update.by})` : ''}</Small> : null}
      {c.type === 'clean' ? <Small>{c.days != null ? `Last checked clean ${c.days} day${c.days === 1 ? '' : 's'} ago.` : 'No clean check on record yet.'}</Small> : null}
      {steps.length > 0 ? (
        <View accessibilityLabel="Steps" style={{ marginVertical: space.sm, gap: space.xs }}>
          {steps.map((x) => (
            <View key={x.label} style={s.line} accessible accessibilityLabel={`${x.label}${x.done ? ', done' : ', to do'}`}>
              <View style={[s.mark, x.done && { backgroundColor: color.ok, borderColor: color.ok }]}>{x.done ? <FdIcon name="check" size={14} tint={color.white} /> : null}</View>
              <Text style={[type.body, { flex: 1 }, x.done && { color: color.muted }]}>{x.label}</Text>
            </View>))}
        </View>) : null}
      {officeNote(c.instructions) ? <Text style={[type.small, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi }}>From the office:</Text> {officeNote(c.instructions)}</Text> : null}
      {primary()}
      {open && step.what === 'clean' ? <CleanCheck c={c} ctx={ctx} onDone={() => setOpen(false)} /> : null}
      {open && step.what === 'addons' ? <AddonTicks addons={c.addons ?? []} ctx={ctx} /> : null}
      {open && step.what === 'update' ? <CarUpdate c={c} ctx={ctx} /> : null}
      {open && step.what === 'photos' ? <PhotoStart c={c} ctx={ctx} /> : null}
      {open && step.what === 'prep' ? <PrepItems c={c} ctx={ctx} /> : null}
      {jobHref ? <Pressable accessibilityRole="link" onPress={() => ctx.open(jobHref)} testID="open-job" style={s.link}>
        <Text style={[type.body, { color: color.red, textDecorationLine: 'underline' }]}>Open the {c.leg === 'return' ? 'return' : c.leg === 'pickup' ? 'pickup' : 'job'}</Text></Pressable> : null}
      {(c.place || c.booking) && !c.done ? (
        <View>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={s.link}>
            <Text style={[type.button, { color: color.ink }]}>{more ? '▾' : '▸'} More</Text>
          </Pressable>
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
    </Box>
  );
};

const s = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  time: { fontFamily: font.displayHeavy, fontSize: 28, color: color.ink },
  ampm: { fontFamily: font.semi, fontSize: 14, color: color.muted },
  kind: { backgroundColor: color.red, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 3, flexShrink: 1 },
  id: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', marginVertical: space.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.quiet, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: TOUCH, justifyContent: 'center' }
});
