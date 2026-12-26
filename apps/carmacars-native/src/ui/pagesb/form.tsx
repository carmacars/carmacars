import { useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { SEARCH_OVER, type Me } from '@/shared';
import { Picker } from '@/ui/clients/common/parts';
import type { BField, BForm, BFormDone } from '../../../../../web/src/features/mobile-api/routes-pages.ts';
import { money } from '@/logic/format';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Check, Chip, Field, Notice, Pair, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { useOpenLink } from '@/ui/pagesb/blocks';
import { estimateRows } from '../../../../../web/src/features/chauffeur/price.ts';
import { quoteParts } from '../../../../../web/src/features/trackers/quote.ts';

// REQ-844 slice 1, pages B: a form of a public page (the 'b-form' block). The server sends the web form's fields and
// words (web/src/server/mobile/seo-b/forms.ts); pagesb.form posts them to the web form's own server action, and answers
// with the words the web form shows once sent.
type Val = string | boolean | string[];
type Vals = Record<string, Val>;

const KEYBOARD = { email: 'email-address', tel: 'phone-pad', number: 'number-pad', url: 'url' } as const;
const AUTO = { name: 'name', email: 'email', tel: 'tel', 'street-address': 'street-address', 'postal-code': 'postal-code', organization: 'organization' } as const;

function prefill(x: BField, me: Me | null): Val {
  if (x.kind === 'check') return false;
  if (x.kind === 'checks') return [];
  if (x.value !== undefined) return x.value;
  if (x.auto === 'name') return me?.roles.name ?? '';
  if (x.auto === 'email') return me?.user.email ?? '';
  if (x.auto === 'tel') return me?.user.phone ?? '';
  return '';
}

export function PageForm({ spec }: { spec: BForm }) {
  const { api, me } = useApp();
  const go = useOpenLink();
  const bot = useBotCheck();
  const [v, setV] = useState<Vals>(() => Object.fromEntries(spec.fields.map((x) => [x.name, prefill(x, me)])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<BFormDone | null>(null);
  const set = (k: string, x: Val) => setV((o) => ({ ...o, [k]: x }));
  const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : spec.hidden?.[k] ?? '');
  const shown = spec.fields.filter((x) => !x.when || x.when[1].includes(str(x.when[0])));

  const send = async () => {
    setBusy(true); setMessage(null); setErrors({});
    const token = await bot.ask();
    if (token === null) { setBusy(false); setMessage(BOT_CHECK_FAILED); return; }
    const fields: Vals = { ...spec.hidden };
    for (const x of shown) fields[x.name] = v[x.name] ?? '';
    const r = await api.call('pagesb.form', { body: { form: spec.id, fields, turnstile: token || undefined } });
    setBusy(false);
    if (!r.ok) { setErrors(r.fieldErrors ?? {}); setMessage(r.message); return; }
    setDone(r.data);
  };

  if (done) return (
    <Appear>
      <Card testID="page-form-done">
        <Text accessibilityRole="header" style={type.h2}>{done.title}</Text>
        {done.body.map((p, i) => <Text key={i} style={[type.body, { marginTop: space.sm }]}>{p}</Text>)}
        {done.message ? <Notice tone="warn">{done.message}</Notice> : null}
        {done.fix ? <Button label="Change my answers" onPress={() => { setErrors(done.fix ?? {}); setDone(null); }} /> : null}
        {done.links.map((l, i) => <Button key={i} label={l.label} variant={l.primary ? 'primary' : 'outline'} onPress={() => go(l.to)} />)}
      </Card>
    </Appear>
  );

  const rate = spec.chauffeur?.rates[str('vehicle_id')];
  const estimate = spec.chauffeur && rate ? estimateRows({ rate_2h_cents: rate[0], rate_3plus_cents: rate[1], name: rate[2] }, Number(str('hours')) || 2, spec.chauffeur.hstBps, money) : null;
  const quote = spec.tracker ? quoteParts({ ...spec.tracker, cars: str('cars'), owner: v.owner === true, want: str('want') === 'waitlist' ? 'waitlist' : 'preorder' }, money) : null;
  const submit = spec.submitBy ? spec.submitBy.labels[str(spec.submitBy.field)] ?? spec.submit : spec.submit;

  return (
    <Card testID={`page-form-${spec.id}`}>
      <Text accessibilityRole="header" style={type.h2}>{spec.title}</Text>
      {spec.note ? <Text style={[type.body, { marginTop: space.xs }]}>{spec.note}</Text> : null}
      <View style={{ marginTop: space.md }}>
        {shown.map((x) => <FormField key={x.name} x={x} value={v[x.name] ?? ''} error={errors[x.name]} onChange={(y) => set(x.name, y)} />)}
      </View>
      {estimate ? (
        <View style={{ marginBottom: space.md }} accessibilityLiveRegion="polite">
          {estimate.map(([k, w], i) => <Pair key={k} k={k} v={w} strong={i === estimate.length - 1} />)}
          <Small>{spec.chauffeur!.note}</Small>
        </View>) : null}
      {quote ? <Text style={[type.small, { marginBottom: space.md }]} accessibilityLiveRegion="polite">{quote.map((p, i) => <Text key={i} style={p.bold ? { color: color.ink, fontWeight: '700' } : null}>{p.text}</Text>)}</Text> : null}
      {message ? <Notice tone="bad">{message}</Notice> : null}
      <Button label={busy ? 'Sending' : submit} onPress={() => void send()} busy={busy} testID={`page-form-${spec.id}-send`} />
      {spec.fine ? <Small style={{ marginTop: space.xs }}>{spec.fine}</Small> : null}
      {bot.sheet}
    </Card>
  );
}

function FormField({ x, value, error, onChange }: { x: BField; value: Val; error?: string; onChange: (v: Val) => void }) {
  const label = x.optional && x.kind !== 'check' ? `${x.label} (optional)` : x.label;
  const err = error ? <Text style={[type.small, { color: color.red }]}>{error}</Text> : null;
  const hint = x.hint ? <Small>{x.hint}</Small> : null;
  switch (x.kind) {
    case 'check': return <Check label={label} on={value === true} onChange={onChange} error={error} />;
    case 'date': case 'time': return <View><WhenField label={label} mode={x.kind} value={String(value)} onChange={onChange} error={error} />{hint}</View>;
    case 'select': case 'radio': case 'checks': {
      const many = x.kind === 'checks';
      const list = Array.isArray(value) ? value : [];
      if (x.kind === 'select' && (x.options?.length ?? 0) > SEARCH_OVER) return (
        <View style={{ marginBottom: space.md }}>
          <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
          <Picker label={label} value={String(value)} options={x.options ?? []} onChange={onChange} error={error} />
          {hint}{err}
        </View>);
      return (
        <View style={{ marginBottom: space.md }} accessibilityRole={many ? undefined : 'radiogroup'} accessibilityLabel={label}>
          <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
          {hint}
          <Wrap style={{ marginTop: space.xs }}>{(x.options ?? []).map(([k, w]) => (
            <Chip key={k} label={w} on={many ? list.includes(k) : value === k}
              onPress={() => onChange(many ? (list.includes(k) ? list.filter((y) => y !== k) : [...list, k]) : x.optional && value === k ? '' : k)} />))}
          </Wrap>
          {err}
        </View>);
    }
    default: return (
      <Field label={label} value={String(value)} onChangeText={onChange} error={error} help={x.hint} multiline={x.kind === 'para'}
        keyboardType={x.kind in KEYBOARD ? KEYBOARD[x.kind as keyof typeof KEYBOARD] : 'default'} autoCapitalize={x.kind === 'email' || x.kind === 'url' ? 'none' : undefined}
        autoComplete={x.auto && x.auto in AUTO ? AUTO[x.auto as keyof typeof AUTO] : undefined} />);
  }
}
