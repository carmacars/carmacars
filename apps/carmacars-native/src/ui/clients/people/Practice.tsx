// Mirrors features/academy/practice/Practice.tsx: one practice run on a copy of the real screen. Nothing is saved or
// sent except the one "done" at the end (academy_practice_done). The price box and the late return choice are drawn from
// their sample data as plain lists and a choice.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Appear, Button, Card, Check, Field, H3, Notice, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { color, font, radius, space, type } from '@/theme';
import { useSite } from '@/ui/site';
import type { ClientComp } from '../types';
import { useAct } from '../act';
import { Choice } from './bits';
import { blocker, choiceWhy, inboxAt, press, sideOf, switched, widgetProblem, type Inbox, type Mode, type Run, type Values, type Widget } from './rules';

const LATE_LABEL: Record<string, string> = { extension: 'Charge as an extension', extra_days: 'Charge extra days', late_fee: 'Charge the late return fee', custom: 'Charge a custom amount', waive: 'Waive it' };
const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const secondsSince = (t: number) => Math.round((Date.now() - t) / 1000);

export const Practice: ClientComp<{ run: Run; base: string; done: boolean }> = ({ p: { run, base, done }, ctx }) => {
  const act = useAct();
  useSite();   // our own number, which staff may send, comes with the site's details (REQ-104)
  const [mode, setMode] = useState<Mode | null>(null);
  const [i, setI] = useState(0);
  const [v, setV] = useState<Values>({});
  const [mistakes, setMistakes] = useState(0);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [wrongPicks, setWrongPicks] = useState<Record<string, string>>({});
  const [finished, setFinished] = useState<null | 'saving' | 'saved' | 'error'>(null);
  const [opened, setOpened] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [toastGone, setToastGone] = useState(-1);
  const started = useRef(0);
  
  const step = run.steps[i]!;
  const side = sideOf(step);
  const left = mode ? blocker(step, v) : null;
  const showTarget = mode === 'show';
  const right = step.buttons.find((b) => b.right)?.label;
  const next = !showTarget ? '' : left ? left.hint : right ? `Press ${right}.` : 'Press Continue.';
  const arrived = (step.inbox ?? []).filter((m) => m.to === side);
  const toasts = toastGone === i ? [] : arrived;
  const box = inboxAt(run.steps, i, side);
  const who = side === 'renter' ? `${run.renter ?? 'The renter'}'s phone` : `${run.role} portal`;

  const start = (m: Mode) => { setMode(m); setI(0); setV({}); setMistakes(0); setMsg(null); setWrongPicks({}); setFinished(null); setInboxOpen(false); setToastGone(-1); started.current = Date.now(); };
  const set = (id: string, value: Values[string]) => { setV((x) => ({ ...x, [id]: value })); setMsg(null); };
  const pick = (w: Extract<Widget, { kind: 'choice' }>, n: number) => {
    set(w.id, String(n));
    const why = choiceWhy(w, n);
    if (why) { setMistakes((m) => m + 1); setWrongPicks((x) => ({ ...x, [w.id]: why })); }
    else setWrongPicks((x) => { const y = { ...x }; delete y[w.id]; return y; });
  };
  const finish = async () => {
    setFinished('saving');
    const r = await act<{ academy_done: boolean; opened: boolean }>('ops', 'academy_practice_done', { run: run.code, mode, mistakes, seconds: secondsSince(started.current) });
    if (r.ok) { setFinished('saved'); setOpened(Boolean(r.data.opened)); ctx.reload(); } else setFinished('error');
  };
  const go = (label: string | null) => {
    const r = press(step, v, label);
    if (r.mistake) setMistakes((m) => m + 1);
    if (!r.ok) { if (r.message) setMsg({ tone: 'warn', text: r.message }); return; }
    if (i + 1 < run.steps.length) { setI(i + 1); setInboxOpen(false); setMsg(r.message ? { tone: 'ok', text: r.message } : null); setWrongPicks({}); }
    else { setMsg(r.message ? { tone: 'ok', text: r.message } : null); void finish(); }
  };

  if (!mode) {
    const both = run.steps.some((s) => sideOf(s) === 'renter');
    return (
      <Card testID="practice-start">
        <H3>{run.title}</H3>
        <Text style={type.body}>{run.blurb}</Text>
        <Small style={{ marginVertical: space.sm }}>{run.steps.length} steps on a copy of {run.real}{both ? `, switching between the renter's phone and your portal so you see both sides` : ''}, with a sample customer and car. Nothing you do here is saved or sent: no offer, booking, payment, email or text. Codes and messages show up on the sample phone.{done ? ' You finished this run before; do it again any time.' : ''}</Small>
        <Button label="Show me each step" onPress={() => start('show')} testID="practice-show" />
        <Button label="Try it on my own" variant="outline" onPress={() => start('own')} testID="practice-own" />
      </Card>
    );
  }
  if (finished) return (
    <Card testID="practice-done">
      <H3>{finished === 'error' ? 'Not recorded' : 'Practice done'}</H3>
      {msg?.tone === 'ok' ? <Text style={[type.body, { fontFamily: font.semi }]}>{msg.text}</Text> : null}
      <Text style={type.body}>{run.title}: {mistakes === 0 ? 'no mistakes' : `${mistakes} mistake${mistakes === 1 ? '' : 's'}`}, {mode === 'own' ? 'on your own' : 'with each step shown'}.</Text>
      {finished === 'saving' ? <Small>Recording that you finished it…</Small> : null}
      {finished === 'error' ? <Notice tone="bad">Your run could not be recorded. Check your connection and press Try again.</Notice> : null}
      {finished === 'saved' && opened ? <View testID="practice-opened"><Notice tone="ok">Your academy is done: your portal is open.</Notice></View> : null}
      {finished === 'error' ? <Button label="Try again" onPress={() => void finish()} /> : null}
      <Button label="Back to the academy" onPress={() => ctx.open(base)} />
      <Button label={mistakes ? 'Do it again on my own' : 'Do it again'} variant="outline" onPress={() => start(mistakes ? 'own' : mode)} testID="practice-again" />
    </Card>
  );

  const target = (id: string) => showTarget && left?.id === id;
  const hint = (w: Widget) => { const p = widgetProblem(w, v); return p && (showTarget || msg) ? p : ''; };
  return (
    <View testID={`practice-${run.code}`} ref={undefined}>
      <Notice tone="warn" title="Practice">Sample customer and car. Nothing here is saved or sent.</Notice>
      <Card testID="practice-coach">
        <Small>Step {i + 1} of {run.steps.length} · {mistakes} mistake{mistakes === 1 ? '' : 's'}</Small>
        {switched(run.steps, i) ? <Text testID="practice-switch" style={[type.label, { color: color.red }]}>{side === 'renter' ? `Now you are ${run.renter ?? 'the renter'}, on their phone.` : `Back to you, in the ${run.role} portal.`}</Text> : null}
        <Text style={[type.h3, { marginVertical: space.xs }]}>{step.say}</Text>
        {next && !msg ? <Text testID="practice-next" style={[type.label, { color: color.red }]}>Next: {next}</Text> : null}
        {msg ? <Appear><Text testID="practice-msg" accessibilityLiveRegion="polite" style={[type.label, { color: msg.tone === 'ok' ? color.ok : color.warn }]}>{msg.text}</Text></Appear> : null}
        <View accessibilityElementsHidden style={{ height: 4, backgroundColor: color.track, borderRadius: 2, marginTop: space.sm }}><View style={{ width: `${(i / run.steps.length) * 100}%`, height: 4, backgroundColor: color.red, borderRadius: 2 }} /></View>
      </Card>
      <View testID={side === 'renter' ? 'practice-phone' : undefined} accessibilityLabel={who} style={{ borderWidth: 2, borderColor: color.ink, borderRadius: radius.lg, overflow: 'hidden', marginBottom: space.md }}>
        <View style={{ backgroundColor: color.ink, padding: space.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[type.small, { color: color.white }]}>{side === 'renter' ? `9:41 · ${who}` : `${step.at} · ${run.role}`}</Text>
          <Pressable testID="practice-inbox" accessibilityRole="button" accessibilityState={{ expanded: inboxOpen }} onPress={() => setInboxOpen(!inboxOpen)} hitSlop={8}>
            <Text style={[type.label, { color: color.white }]}>{side === 'renter' ? 'Messages' : 'Your phone'}{box.length ? ` (${box.length})` : ''}</Text>
          </Pressable>
        </View>
        {side === 'renter' ? <Small style={{ padding: space.sm, backgroundColor: color.field }}>carmacars.ca{step.at}</Small> : null}
        {toasts.map((m, k) => <Toast key={k} m={m} onClose={() => setToastGone(i)} />)}
        {inboxOpen ? <InboxList items={box} onClose={() => setInboxOpen(false)} /> : null}
        <View style={{ padding: space.md }}>
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{step.heading}</Text>
          {step.widgets.map((w, k) => <WidgetView key={`${step.id}-${k}`} w={w} v={v} set={set} pick={pick} on={'id' in w && target(w.id)} hint={hint(w)} wrong={'id' in w ? wrongPicks[w.id] : undefined} />)}
          {step.buttons.length === 0
            ? <Button label="Continue" onPress={() => go(null)} testID="practice-continue" variant={showTarget && !left ? 'primary' : 'dark'} />
            : step.buttons.map((b) => <Button key={b.label} label={b.label} onPress={() => go(b.label)} testID="practice-button" variant={showTarget && b.right && !left ? 'primary' : b.tone === 'primary' ? 'dark' : 'ghost'} />)}
        </View>
      </View>
    </View>
  );
};

function Toast({ m, onClose }: { m: Inbox; onClose: () => void }) {
  return (
    <Appear><View testID="practice-toast" accessibilityLiveRegion="polite" style={{ backgroundColor: color.field, padding: space.md, borderBottomWidth: 1, borderColor: color.line }}>
      <Text style={type.body}><Text style={{ fontFamily: font.semi }}>{m.via === 'text' ? 'Text' : m.via === 'email' ? 'Email' : 'Incoming call'}</Text> · {m.from}</Text>
      {m.subject ? <Text style={[type.label]}>{m.subject}</Text> : null}
      <Text style={type.body}>{m.body}</Text>
      {m.code ? <Text testID="practice-code" style={[type.h3, { color: color.red }]}>Code: {m.code}</Text> : null}
      <Button label="Dismiss" variant="ghost" onPress={onClose} />
    </View></Appear>
  );
}
function InboxList({ items, onClose }: { items: Inbox[]; onClose: () => void }) {
  return (
    <View testID="practice-inbox-list" accessibilityLabel="Messages" style={{ padding: space.md, backgroundColor: color.field }}>
      <Row style={{ justifyContent: 'space-between' }}><Text style={type.label}>Messages</Text><Button label="Close" variant="ghost" onPress={onClose} /></Row>
      {items.length === 0 ? <Small>Nothing yet.</Small> : items.map((m, k) => (
        <View key={k} style={{ marginBottom: space.sm }}>
          <Small>{m.via === 'text' ? 'Text' : m.via === 'email' ? 'Email' : 'Call'} from {m.from}</Small>
          {m.subject ? <Text style={type.label}>{m.subject}</Text> : null}<Text style={type.body}>{m.body}</Text>
          {m.code ? <Text style={[type.h3, { color: color.red }]}>Code: {m.code}</Text> : null}
        </View>))}
    </View>
  );
}

function WidgetView({ w, v, set, pick, on, hint, wrong }: { w: Widget; v: Values; set: (id: string, x: Values[string]) => void; pick: (w: Extract<Widget, { kind: 'choice' }>, n: number) => void; on: boolean; hint: string; wrong?: string }) {
  const frame = (children: React.ReactNode) => <View style={[{ marginBottom: space.md }, on && { borderWidth: 2, borderColor: color.red, borderRadius: radius.md, padding: space.xs }]}>{children}{hint ? <Small style={{ color: color.red }}>{hint}</Small> : null}</View>;
  switch (w.kind) {
    case 'info': return (
      <View style={{ backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
        <Text style={type.label}>{w.heading}</Text>
        {w.rows.map(([k, x]) => <Row key={k} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Small style={{ flex: 1 }}>{k}</Small><Text style={[type.body, { flex: 1, textAlign: 'right' }]}>{x}</Text></Row>)}
      </View>);
    case 'price': return (
      <Card>
        <H3>{w.heading}</H3>
        {w.lines.map((l, k) => <Row key={k} style={{ justifyContent: 'space-between' }}><Text style={[type.body, { flex: 1 }]}>{l.description}</Text><Text style={type.body}>{dollars(l.amount_cents)}</Text></Row>)}
        <Row style={{ justifyContent: 'space-between' }}><Text style={type.body}>HST</Text><Text style={type.body}>{dollars(w.hst)}</Text></Row>
        <Row style={{ justifyContent: 'space-between' }}><Text style={type.h3}>{w.totalLabel ?? 'Total due now'}</Text><Text testID="total-due" style={type.h3}>{dollars(w.total)}</Text></Row>
        {w.deposit !== undefined ? <Small>Refundable deposit of {dollars(w.deposit)} is a hold on the day of pickup, not today.</Small> : null}
      </Card>);
    case 'changes': return (
      <Card>
        <H3>{w.heading}</H3>
        {w.rows.map(([k, a, b]) => <View key={k} style={{ marginBottom: space.xs }}><Small>{k}</Small><Text style={type.body}><Text style={{ textDecorationLine: 'line-through', color: color.muted }}>{a}</Text>  changed to  <Text style={{ fontFamily: font.semi }}>{b}</Text></Text></View>)}
      </Card>);
    case 'late': return frame(<Choice label={`Late return: ${w.late.late_text}`} value={String(v[w.id] ?? '')} onChange={(x) => set(w.id, x)}
      options={w.late.options.map((o) => ({ v: o.key, l: LATE_LABEL[o.key] ?? o.key }))} />);
    case 'text': return frame(w.type === 'date'
      ? <WhenField label={`${w.label}${w.optional ? ' (optional)' : ''}`} mode="date" value={String(v[w.id] ?? '')} onChange={(x) => set(w.id, x)} />
      : <Field label={`${w.label}${w.optional ? ' (optional)' : ''}`} value={String(v[w.id] ?? '')} onChangeText={(x) => set(w.id, x)} multiline={w.multiline} keyboardType={w.type === 'number' ? 'number-pad' : 'default'} />);
    case 'dates': return frame(<><WhenField label={w.from} mode="date" value={String(v[`${w.id}.from`] ?? '')} onChange={(x) => set(`${w.id}.from`, x)} /><WhenField label={w.to} mode="date" value={String(v[`${w.id}.to`] ?? '')} onChange={(x) => set(`${w.id}.to`, x)} /></>);
    case 'choice': return (
      <View style={[{ marginBottom: space.md }, on && { borderWidth: 2, borderColor: color.red, borderRadius: radius.md, padding: space.xs }]}>
        <Text style={[type.label, { marginBottom: space.xs }]}>{w.label}</Text>
        {w.options.map((o, n) => {
          const sel = v[w.id] === String(n);
          return (
            <Pressable key={o} accessibilityRole="radio" accessibilityState={{ checked: sel }} onPress={() => pick(w, n)}
              style={{ minHeight: 48, justifyContent: 'center', padding: space.sm, marginBottom: space.xs, borderWidth: 1.5, borderRadius: radius.md, borderColor: sel ? (n === w.answer ? color.ok : color.red) : color.line, backgroundColor: sel ? (n === w.answer ? color.okSoft : color.redSoft) : color.white }}>
              <Text style={type.body}>{o}</Text>
            </Pressable>);
        })}
        {wrong ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red }]}>{wrong}</Text> : hint ? <Small style={{ color: color.red }}>{hint}</Small> : null}
      </View>);
    case 'check': return frame(<Check label={w.label} on={v[w.id] === true} onChange={(x) => set(w.id, x)} />);
    case 'photos': {
      const got = (v[w.id] as string[] | undefined) ?? [];
      return frame(<>
        <Text style={type.label}>{w.label} ({got.length} of {w.shots.length})</Text>
        {w.shots.map((s) => {
          const taken = got.includes(s);
          return (
            <Pressable key={s} accessibilityRole="button" accessibilityState={{ selected: taken }} onPress={() => set(w.id, taken ? got.filter((x) => x !== s) : [...got, s])}
              style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, marginTop: space.xs, borderWidth: 1.5, borderRadius: radius.md, borderColor: taken ? color.ok : color.line, backgroundColor: taken ? color.okSoft : color.white }}>
              <Text style={[type.h3, { width: 24 }]}>{taken ? '✓' : '+'}</Text><Text style={[type.body, { flex: 1 }]}>{s}</Text><Small>{taken ? 'Taken' : 'Take photo'}</Small>
            </Pressable>);
        })}
      </>);
    }
  }
}
