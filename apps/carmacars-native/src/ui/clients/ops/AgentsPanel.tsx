// Mirrors web/src/features/agents/AgentsPanel.tsx (AgentsPanel).
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Appear, Badge, Button, Card, Check, Chip, Field, H3, Notice, Row, Small, Wrap } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { DESK_ORDER, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, academyDone, agentSilent, bookingRefs, canUndo, deskCounts, type AgentContact, type AgentItem, type AgentOverview, type AgentRole } from './_web';
import { Bold, Disc, Lnk, Pick, useOps, when } from './_kit';

// REQ-781 (6150): one panel for Admin, Agents and the staff page. Staff: ask an agent, see their own requests, cancel a waiting one.
// Admin: every request with what the agent did, retry, undo, and the setup of each agent.
type Say = { kind: 'idle' | 'busy' | 'ok' | 'error'; text: string };
const j = (v: unknown) => (v === null || v === undefined ? 'not logged' : JSON.stringify(v));
const TONE: Record<string, 'dark' | 'red' | 'ok' | 'muted'> = { open: 'muted', sent: 'dark', approved: 'ok', needs_review: 'red', failed: 'red', cancelled: 'muted' };

function Status({ s }: { s: Say }) {
  if (!s.text) return null;
  return <Text accessibilityRole="alert" style={[type.small, { color: s.kind === 'error' ? color.red : color.muted, marginTop: space.xs }]}>{s.text}</Text>;
}

/** REQ-1174: one box, in your own words; the agent of the role the words name takes it (or choose one). */
function Ask({ roles, onDone }: { roles: AgentRole[]; onDone: () => void }) {
  const { agent } = useOps();
  const on = roles.filter((r) => r.enabled);
  const [role, setRole] = useState('');
  const [text, setText] = useState('');
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  if (!on.length) return <Small>No agent is switched on yet. An Admin switches them on in Admin, Agent desk.</Small>;
  const send = async () => {
    setSay({ kind: 'busy', text: 'Sending...' });
    const r = await agent({ action: 'tell', text, role });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not send.' });
    setText('');
    setSay({ kind: 'ok', text: `Sent as ${r.number}. It shows on the desk below.` });
    onDone();
  };
  const short = text.trim().length < 3;
  return (
    <View testID="ag-ask">
      <Field label="What should the agent do" value={text} maxLength={4000} multiline onChangeText={setText} placeholder="Enter this booking: Ali Khan, Corolla, 3 days from Friday, paid by e-Transfer" />
      <Pick label="Agent" value={role} options={[['', 'Pick for me'], ...on.map((r) => [r.role, r.label] as [string, string])]} onChange={setRole} testID="ag-role" />
      <Button label="Send" busy={say.kind === 'busy'} disabled={short} hint={short ? 'Say what the agent should do first' : 'Send to the agent'} onPress={() => void send()} testID="ag-send" />
      <Status s={say} />
    </View>
  );
}

function Setup({ role, admins, onDone }: { role: AgentRole; admins: AgentOverview['admins']; onDone: () => void }) {
  const { agent } = useOps();
  const [name, setName] = useState(role.name);
  const [shown, setShown] = useState(role.name_shown);
  const [user, setUser] = useState(role.user_id ?? '');
  const [enabled, setEnabled] = useState(role.enabled);
  const [note, setNote] = useState(role.note ?? '');
  const [max, setMax] = useState(String(role.max_per_hour));
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const save = async () => {
    setSay({ kind: 'busy', text: 'Saving...' });
    const r = await agent({ action: 'set_role', role: role.role, name, shown, user, enabled, note, max: Number(max) });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not save.' });
    setSay({ kind: 'ok', text: 'Saved.' });
    onDone();
  };
  const locked = !academyDone(role) && !role.enabled;
  return (
    <View testID={`ag-setup-${role.role}`} style={{ marginTop: space.sm }}>
      <Field label="Name" value={name} maxLength={20} onChangeText={setName} />
      <Check label="Customers see this name" on={shown} onChange={setShown} />
      <Pick label="Agent account (an Admin account with its own API key)" value={user} options={[['', 'None'], ...admins.map((a) => [a.id, a.name] as [string, string])]} onChange={setUser} />
      <Field label="Extra instructions for this agent" value={note} maxLength={2000} multiline onChangeText={setNote} />
      <Field label="Runs an hour at most" value={max} keyboardType="number-pad" onChangeText={setMax} />
      <Check label="Switched on" on={enabled} onChange={(v) => { if (!locked) setEnabled(v); }} />
      {locked ? <Small>The agent must pass its academy first</Small> : null}
      <Text testID={`ag-academy-${role.role}`} style={[type.small, { marginVertical: space.sm }]}>{role.user_id ? `Academy (${role.academy.path}): ${role.academy.passed} of ${role.academy.sections} sections passed${academyDone(role) ? '' : '. On the office PC run the runner with --academy, then switch it on.'}` : 'Choose the agent account, then it takes the academy.'}</Text>
      <Button label="Save" variant="outline" busy={say.kind === 'busy'} hint="Save this agent's setup" onPress={() => void save()} />
      <Status s={say} />
    </View>
  );
}

function Item({ it, admin, onDone, open }: { it: AgentItem; admin: boolean; onDone: () => void; open: (h: string) => void }) {
  const { agent } = useOps();
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const act = async (action: 'cancel' | 'retry' | 'undo') => {
    setSay({ kind: 'busy', text: '...' });
    const r = await agent({ action, id: it.id });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not do that.' });
    setSay({ kind: 'ok', text: action === 'undo' ? `Asked the agent to undo it (${r.number}).` : 'Done.' });
    onDone();
  };
  const busy = say.kind === 'busy';
  return (
    <Appear><View testID="ag-item" accessibilityLabel={`${it.number} ${STATUS_LABEL[it.status]}`} style={{ paddingVertical: space.md, borderTopWidth: 1, borderTopColor: color.line, gap: space.xs }}>
      <Row style={{ flexWrap: 'wrap' }}><Text style={[type.body, { color: color.ink }]}><Bold>{it.number}</Bold></Text><Badge label={STATUS_LABEL[it.status]} tone={TONE[STATUS_TONE[it.status]] ?? 'muted'} /></Row>
      <Text style={type.body}>{it.title}</Text>
      <Small>{SOURCE_LABEL[it.source]} · {it.agent ?? it.role} · {when(it.created_at)}{it.asked_by ? ` · ${it.asked_by}` : ''}</Small>
      {bookingRefs(it).length ? <Wrap>{bookingRefs(it).map((n) => <Lnk key={n} label={n} onPress={() => open(`/admin/search?q=${n}`)} />)}</Wrap> : null}
      {it.outcome ? <Text style={type.body}>{it.outcome}</Text> : null}
      {it.task_id ? <Small>A To do was opened for a person.</Small> : null}
      {admin && it.actions.length ? (
        <Disc title={`What the agent did (${it.action_count})`}>
          {it.actions.map((a, i) => <Small key={i}>{`${i + 1}. ${when(a.at)} ${a.tool}${a.target ? ` on ${a.target}` : ''}${a.ok ? '' : ` (refused: ${a.error ?? 'error'})`}${a.before !== null || a.after !== null ? `. Before: ${j(a.before)}. After: ${j(a.after)}` : ''}`}</Small>)}
        </Disc>
      ) : null}
      <Wrap>
        {it.status === 'queued' ? <Button label="Cancel" variant="outline" disabled={busy} hint="Cancel this request" onPress={() => void act('cancel')} /> : null}
        {admin && ['failed', 'cancelled', 'handed_back'].includes(it.status) ? <Button label="Try again" variant="outline" disabled={busy} hint="Put this request back in the queue" onPress={() => void act('retry')} /> : null}
        {admin && canUndo(it) ? <Button label="Undo its changes" variant="outline" disabled={busy} hint="Ask the agent to reverse its changes" onPress={() => void act('undo')} testID="ag-undo" /> : null}
      </Wrap>
      <Status s={say} />
    </View></Appear>
  );
}

/** REQ-1071: talk to one agent. Each exchange is one request: your words, then the agent's answer. Checks every 15 seconds while a request waits. */
function Chat({ role, items, onDone }: { role: AgentRole; items: AgentItem[]; onDone: () => void }) {
  const { agent } = useOps();
  const [text, setText] = useState('');
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const mine = items.filter((it) => it.role === role.role && it.source === 'staff').slice(0, 6).reverse();
  const waiting = mine.some((it) => it.status === 'queued' || it.status === 'running');
  useEffect(() => { if (!waiting) return; const id = setInterval(onDone, 15_000); return () => clearInterval(id); }, [waiting, onDone]);
  const send = async () => {
    setSay({ kind: 'busy', text: 'Sending...' });
    const t = text.trim();
    const r = await agent({ action: 'ask', role: role.role, title: t.slice(0, 200), detail: t.length > 200 ? t : '' });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not send.' });
    setText(''); setSay({ kind: 'idle', text: '' }); onDone();
  };
  const short = text.trim().length < 3;
  return (
    <View testID="ag-chat" style={{ gap: space.xs }}>
      <Text style={type.body}><Bold>Talk to this agent</Bold></Text>
      {!role.enabled ? <Small>This agent is off. Switch it on to talk to it.</Small> : null}
      {mine.map((it) => (
        <View key={it.id} style={{ gap: space.xs }}>
          <Text style={[type.body, { alignSelf: 'flex-end', maxWidth: '90%' }]}>{it.title}</Text>
          <Text style={[type.body, { alignSelf: 'flex-start', maxWidth: '90%', color: color.muted }]}>{it.outcome ?? STATUS_LABEL[it.status]}</Text>
        </View>))}
      <Field label="Your message" value={text} maxLength={3000} multiline onChangeText={setText} />
      <Button label="Send" busy={say.kind === 'busy'} disabled={!role.enabled || short} hint="Send to this agent" onPress={() => void send()} />
      <Status s={say} />
    </View>
  );
}

/** REQ-856 (6341): every agent account and key in one step; the keys are never drawn, only copied, once. */
function SetupAll({ onDone }: { onDone: () => void }) {
  const { agent } = useOps();
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const [lines, setLines] = useState<string[]>([]);
  const make = async () => {
    setSay({ kind: 'busy', text: 'Making the accounts and keys...' });
    const r = await agent<{ ok: boolean; message?: string; lines?: string[] }>({ action: 'setup' });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not set the agents up.' });
    setLines(r.lines ?? []);
    setSay({ kind: 'ok', text: 'Done. Copy the keys now: they are shown once.' });
    onDone();
  };
  const copy = async () => {
    const ok = await Clipboard.setStringAsync(`${lines.join('\n')}\n`).catch(() => false);
    if (!ok) return setSay({ kind: 'error', text: 'The keys could not be copied. Try again.' });
    setLines([]); setSay({ kind: 'ok', text: 'Copied. The keys are no longer shown.' });
  };
  return (
    <Disc title="Set up all agents" testID="ag-setup-all">
      <Small>Makes an account and a working key for every agent. Old agent keys stop working.</Small>
      <Wrap>
        <Button label="Set up all agents" variant="outline" busy={say.kind === 'busy'} hint="Make the agent accounts and keys" onPress={() => void make()} />
        {lines.length ? <Button label="Copy the keys" hint="Copy the keys, once" onPress={() => void copy()} testID="ag-copy-keys" /> : null}
      </Wrap>
      <Status s={say} />
    </Disc>
  );
}

/** REQ-1174: the desk: every request in its state, what needs a person first. */
function Desk({ data, onDone, open }: { data: AgentOverview; onDone: () => void; open: (h: string) => void }) {
  const counts = deskCounts(data.items);
  const [only, setOnly] = useState<AgentItem['status'] | ''>('');
  const shown = only ? data.items.filter((it) => it.status === only) : data.items;
  return (
    <Card testID="ag-items"><H3>{data.admin ? 'Agent desk' : 'Your requests'}</H3>
      <Wrap>
        <Chip label={`All ${data.items.length}`} on={only === ''} onPress={() => setOnly('')} testID="ag-show-all" />
        {DESK_ORDER.filter((st) => counts[st] > 0 || only === st).map((st) => <Chip key={st} label={`${STATUS_LABEL[st]} ${counts[st]}`} on={only === st} onPress={() => setOnly(st)} testID={`ag-show-${st}`} />)}
      </Wrap>
      {shown.length ? shown.map((it) => <Item key={it.id} it={it} admin={data.admin} onDone={onDone} open={open} />) : <Small>Nothing here.</Small>}
    </Card>
  );
}

// REQ-1218 (7294): the owners the agents report to on WhatsApp and take requests from.
function Contacts({ contacts, onDone }: { contacts: AgentContact[]; onDone: () => void }) {
  const { agent } = useOps();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const act = async (body: Record<string, unknown>, done: string) => {
    setSay({ kind: 'busy', text: 'Saving...' });
    const r = await agent({ action: 'wa_contact', ...body });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not save.' });
    setName(''); setPhone(''); setSay({ kind: 'ok', text: done }); onDone();
  };
  return (
    <View testID="ag-wa" style={{ gap: space.xs }}>
      {contacts.length ? contacts.map((c) => (
        <View key={c.id} style={{ paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: color.line }}>
          <Row><Text style={type.body}><Bold>{c.name}</Bold> {c.phone}</Text><Badge label={c.active ? 'On' : 'Off'} tone={c.active ? 'ok' : 'muted'} /></Row>
          <Small>{c.last_sent ? `Last message ${when(c.last_sent)}` : 'No message yet'}</Small>
          <Button label={c.active ? 'Switch off' : 'Switch on'} busy={say.kind === 'busy'} hint={c.active ? 'Stop WhatsApp messages to this number' : 'Send WhatsApp messages to this number again'} onPress={() => void act({ id: c.id, active: !c.active }, 'Saved.')} />
        </View>)) : <Small>Nobody yet.</Small>}
      <Field label="Name" value={name} maxLength={80} onChangeText={setName} />
      <Field label="WhatsApp number" value={phone} maxLength={30} onChangeText={setPhone} />
      <Button label="Add" busy={say.kind === 'busy'} disabled={!name.trim() || phone.replace(/\D/g, '').length < 10} hint="Add this owner" onPress={() => void act({ name, phone }, 'Added.')} />
      <Status s={say} />
    </View>
  );
}

export const AgentsPanel: ClientComp<{ data: AgentOverview }> = ({ p, ctx }) => {
  const data = p.data;
  const refresh = () => ctx.reload();
  return (
    <View testID="agents" style={{ gap: space.lg }}>
      <Card><H3>Tell an agent</H3><Ask roles={data.roles} onDone={refresh} /></Card>
      {data.admin ? (
        <Card testID="ag-roles"><H3>The agents</H3>
          <SetupAll onDone={refresh} />
          {data.roles.map((r) => (
            <View key={r.role} style={{ paddingVertical: space.md, borderTopWidth: 1, borderTopColor: color.line, gap: space.xs }}>
              <Row><Text style={type.body}><Bold>{r.label}</Bold></Text><Badge label={r.enabled ? 'On' : 'Off'} tone={r.enabled ? 'ok' : 'muted'} /></Row>
              <Wrap>{[`${r.queued} waiting`, `${r.running} working`, `${r.done_7d} done this week`, `${r.handed_back_7d} handed back`, `${r.failed_7d} failed`].map((x) => <Small key={x}>{x}</Small>)}</Wrap>
              {r.agent ? <Small>Account: {r.agent}{r.last_seen ? `. Last call ${when(r.last_seen)}` : '. Has not called yet'}</Small> : null}
              {agentSilent(r) ? <View testID="ag-silent"><Notice tone="bad">Work is waiting and this agent has not called for 15 minutes: check that the office PC is on and signed in.</Notice></View> : null}
              <Chat role={r} items={data.items} onDone={refresh} />
              <Disc title="Setup"><Setup role={r} admins={data.admins} onDone={refresh} /></Disc>
            </View>))}
        </Card>
      ) : null}
      {data.admin ? <Card testID="ag-wa-card"><H3>WhatsApp with the owners</H3><Contacts contacts={data.contacts ?? []} onDone={refresh} /></Card> : null}
      <Desk data={data} onDone={refresh} open={ctx.open} />
    </View>
  );
};
