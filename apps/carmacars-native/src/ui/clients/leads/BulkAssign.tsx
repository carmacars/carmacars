import { useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Button, Card, Check, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { BEFORE_TODAY_FILTER, bulkWords, type BulkResult, type Person } from './model';
import { Choice, useLeads, type Msg } from './parts';

// web/src/features/sales-leads/BulkAssign.tsx. The Admin's bulk assignment (2411) above the lead list.
/** The website's form id: the lead cards' ticks (input form="sl-bulk" name="ids") belong to it. */
export const BULK_FORM = 'sl-bulk';

// The ticked lead cards. On the web they are checkboxes of the form; here the screen renderer draws each one with LeadPick.
// They show only while the bulk bar is on the screen: a tick on every card says nothing before that.
const picks = { bar: 0, all: new Set<string>(), on: new Set<string>(), subs: new Set<() => void>(), v: 0 };
const changed = () => { picks.v += 1; for (const f of picks.subs) f(); };
const subscribe = (f: () => void) => { picks.subs.add(f); return () => { picks.subs.delete(f); }; };
const usePicks = () => useSyncExternalStore(subscribe, () => picks.v);

/** One lead card's tick (the web's input form="sl-bulk" name="ids" value={id}, label "Choose <name>"). */
export function LeadPick({ id, label }: { id: string; label: string }) {
  usePicks();
  useEffect(() => { picks.all.add(id); return () => { picks.all.delete(id); picks.on.delete(id); }; }, [id]);
  if (!picks.bar) return null;
  return <Check label={label} on={picks.on.has(id)} onChange={(v) => { if (v) picks.on.add(id); else picks.on.delete(id); changed(); }} testID="lead-pick" />;
}

const confirm = (text: string) => new Promise<boolean>((res) => Alert.alert('Assign leads', text, [{ text: 'Cancel', style: 'cancel', onPress: () => res(false) }, { text: 'OK', onPress: () => res(true) }], { cancelable: true, onDismiss: () => res(false) }));

/** The chosen cards, or everything the list's filter matches, to a Sales person or back to the pool; and every open lead
 *  nobody has that came in before today, in one press. Each asks first with the count. */
export const BulkAssign: ClientComp<{ people: Person[]; filter: Record<string, unknown>; count: number }> = ({ p: { people, filter, count }, ctx }) => {
  const leads = useLeads();
  usePicks();
  useEffect(() => { picks.bar += 1; changed(); return () => { picks.bar -= 1; picks.on.clear(); changed(); }; }, []);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [scope, setScope] = useState<'chosen' | 'filter'>('chosen');
  const [to, setTo] = useState('');
  const run = async (target: Record<string, unknown>, what: string) => {
    if (!to) { setMsg({ ok: false, text: 'Choose who gets the leads, or Return to the pool.' }); return; }
    const dest = to === 'pool' ? { pool: true } : { to };
    setPending(true);
    try {
      const pre = await leads.lead<BulkResult>('leads_bulk_assign', { ...target, ...dest, preview: true });
      if (!pre.ok) { setMsg({ ok: false, text: pre.message }); return; }
      if (!pre.data.matched) { setMsg({ ok: false, text: 'No open lead matches.' }); return; }
      const name = to === 'pool' ? 'back to the pool' : `to ${people.find((x) => x.id === to)?.name ?? 'them'}`;
      if (!(await confirm(`${what}: ${bulkWords(pre.data)}\nMove ${Math.min(pre.data.matched, pre.data.cap)} ${name}?`))) return;
      const r = await leads.lead<BulkResult>('leads_bulk_assign', { ...target, ...dest });
      setMsg(r.ok ? { ok: true, text: bulkWords(r.data) } : { ok: false, text: r.message });
      if (r.ok) { picks.on.clear(); changed(); ctx.reload(); }
    } finally { setPending(false); }
  };
  const go = () => {
    if (scope === 'filter') return void run({ filter }, `Every open lead this list's filter matches (${count})`);
    const ids = [...picks.on];
    if (!ids.length) { setMsg({ ok: false, text: 'Tick at least one lead, or choose Everything the filter matches.' }); return; }
    void run({ ids }, `${ids.length} chosen`);
  };
  const selectAll = () => { const on = [...picks.all].some((i) => !picks.on.has(i)); picks.on.clear(); if (on) for (const i of picks.all) picks.on.add(i); changed(); setScope('chosen'); };
  return (
    <Card testID="lead-bulk" label="Assign leads in bulk">
      <Text accessibilityRole="header" style={[type.label, { marginBottom: space.sm }]}>Assign in bulk</Text>
      <Button label="Select all on this page" variant="outline" onPress={selectAll} testID="lead-bulk-all" />
      <Choice label="Which" value={scope} onChange={(v) => setScope(v as 'chosen' | 'filter')} options={[['chosen', 'The ticked leads'], ['filter', 'Everything the filter matches']]} testID="lead-bulk-scope" />
      {scope === 'filter' ? <Small style={{ marginTop: -space.sm, marginBottom: space.sm }}>({count} in the list)</Small> : null}
      <Choice label="Assign to" value={to} onChange={setTo} options={[...people.map((x): [string, string] => [x.id, x.name]), ['pool', 'Return to the pool']]} testID="lead-bulk-to" />
      <Button label="Assign" busy={pending} onPress={go} testID="lead-bulk-go" />
      <Button label="Assign every unassigned lead older than today" variant="outline" disabled={pending} onPress={() => void run({ filter: BEFORE_TODAY_FILTER }, 'Every open lead nobody has that came in before today')} testID="lead-bulk-old" />
      {msg ? <Text accessibilityLiveRegion="polite" style={[type.small, !msg.ok && { color: color.red }]} testID="lead-bulk-msg">{msg.text}</Text> : null}
      {!people.length ? <Small>Nobody can take leads yet: only active, fully onboarded Sales staff can.</Small> : null}
    </Card>
  );
};
