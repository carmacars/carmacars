import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp } from '@/app-state';
import { color, font, radius, space, textSize, type } from '@/theme';
import { Appear, Busy, Button, Notice, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Bullets } from '@/ui/bullets';
import { StepHead, useGo } from '@/ui/renter/parts';
import { useView } from '@/ui/renter/load';
import { STAGES, walkView, type Walk, type WalkStep } from '@/logic/renter/shared';

// The rental walkthrough (the site's /account/bookings/[number]/walkthrough): the step to do now on top, then every step
// by stage. A step to read has "Got it"; a task has its own screen and is done when it is done. Steps and words come
// from the site's walkthrough/model.ts.
function Body({ s, small }: { s: WalkStep; small?: boolean }) {
  return (<>
    <Text style={[small ? type.small : type.body, { marginBottom: space.xs }]}>{s.body}</Text>
    {s.points.length ? <Bullets items={s.points} small={small} /> : null}
  </>);
}

function Actions({ s, busy, onGotIt, primary }: { s: WalkStep; busy: string | null; onGotIt: (k: string) => void; primary?: boolean }) {
  const go = useGo();
  const read = s.read && s.state !== 'done';
  if (!s.cta && !read) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm }}>
      {s.cta ? <Button variant={primary && !read ? 'primary' : 'outline'} label={s.cta.label} testID={`walk-cta-${s.key}`} onPress={() => go(s.cta!.href)} /> : null}
      {read ? <Button variant={primary ? 'primary' : 'outline'} label={busy === s.key ? 'Saving' : 'Got it'} busy={busy === s.key} testID={`walk-got-${s.key}`} onPress={() => onGotIt(s.key)} /> : null}
    </View>
  );
}

function Walkthrough({ initial, facts, number }: { initial: Walk; facts: Parameters<typeof walkView>[1]; number: string }) {
  const { api } = useApp();
  const [w, setW] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const v = walkView(w, facts);
  const at = STAGES.findIndex((s) => s.key === v.stage);
  const gotIt = async (key: string) => {
    setErr(null); setBusy(key);
    const r = await api.call('renter.walkGot', { params: { number }, body: { step: key } });
    setBusy(null);
    if (!r.ok) { setErr(r.message || 'No connection. Try again.'); return; }
    setW(r.data);
  };
  const pct = v.total ? Math.round((v.done / v.total) * 100) : 0;
  return (
    <View testID="walkthrough">
      <View testID="walk-progress" style={{ marginBottom: space.lg }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={[type.body, { fontFamily: font.semi }]}>{v.done} of {v.total} done</Text><Text style={type.small}>{v.now ? STAGES[at]?.title : 'All done'}</Text></View>
        <View accessibilityRole="progressbar" accessibilityLabel="Steps done" accessibilityValue={{ min: 0, max: v.total, now: v.done }} style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.line, marginTop: space.xs, overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: 8, backgroundColor: color.red }} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm }}>
          {STAGES.map((s, i) => <Text key={s.key} accessibilityState={{ selected: i === at }} style={[type.small, { color: i < at ? color.muted : i === at ? color.red : color.ink, fontFamily: i === at ? font.semi : font.text }]}>{i + 1}. {s.title}</Text>)}
        </View>
      </View>
      <Appear>
        {v.now ? (
          <View testID="walk-now" style={{ backgroundColor: color.white, borderRadius: 16, padding: space.lg, marginBottom: space.lg }}>
            <Text style={[type.eyebrow, { color: color.red }]}>{STAGES.find((s) => s.key === v.now!.stage)?.title} · Next</Text>
            <Text accessibilityRole="header" style={[type.h2, { marginVertical: space.xs }]}>{v.now.title}</Text>
            <Body s={v.now} />
            <Actions s={v.now} busy={busy} onGotIt={(k) => void gotIt(k)} primary />
          </View>
        ) : (
          <View testID="walk-all-done" style={{ borderWidth: 2, borderColor: color.ink, borderRadius: radius.lg, padding: space.md, marginBottom: space.lg }}>
            <Text accessibilityRole="header" style={type.h2}>Every step is done</Text>
            <Text style={type.body}>Thank you for renting with us. Your statement and receipts are on your booking.</Text>
          </View>
        )}
      </Appear>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {STAGES.map((s, i) => {
        const list = v.views.filter((x) => x.stage === s.key);
        if (!list.length) return null;
        const done = list.filter((x) => x.state === 'done').length;
        return (
          <View key={s.key} testID={`walk-stage-${s.key}`} style={{ marginBottom: space.lg }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: space.sm }}>
              <Text accessibilityRole="header" style={[type.h3, i === at ? { color: color.red } : null]}>{i + 1}. {s.title}</Text><Small>{done} of {list.length}</Small>
            </View>
            {list.map((x) => (
              <View key={x.key} testID={`walk-step-${x.key}`} style={{ flexDirection: 'row', gap: space.sm, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line }}>
                <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: 20, height: 20, marginTop: 3, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', borderColor: x.state === 'done' ? color.ok : x.state === 'now' ? color.red : color.muted, backgroundColor: x.state === 'done' ? color.ok : 'transparent' }}>
                  {x.state === 'done' ? <Text style={{ fontSize: textSize.cap, lineHeight: 14, color: color.white, fontFamily: font.semi }}>{'✓'}</Text> : x.state === 'now' ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.red }} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[type.body, { fontFamily: font.semi, color: x.state === 'done' ? color.muted : color.ink }]} accessibilityLabel={`${x.title}${x.state === 'done' ? ' (done)' : x.state === 'now' ? ' (next)' : ''}`}>{x.title}</Text>
                  {x.state !== 'now' ? <Body s={x} small /> : null}
                  {x.state !== 'now' ? <Actions s={x} busy={busy} onGotIt={(k) => void gotIt(k)} /> : null}
                  {x.state === 'now' ? <Small>Shown above</Small> : null}
                </View>
              </View>))}
          </View>);
      })}
      {facts.phone ? <Small>Questions at any step? Call us at <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(`tel:${facts.phone!.replace(/[^\d+]/g, '')}`)}>{facts.phone}</Text> or message us on your booking.</Small> : null}
    </View>
  );
}

export default function RentalWalkthrough() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.walkthrough', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  return (
    <Screen grouped testID="renter-walkthrough" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <StepHead kicker="Rental walkthrough" title="Your rental, step by step" meta={`${v.data.car} · ${v.data.dates}`} />
      <Walkthrough key={JSON.stringify(v.data.walk)} initial={v.data.walk} facts={v.data.facts} number={number} />
    </Screen>
  );
}
