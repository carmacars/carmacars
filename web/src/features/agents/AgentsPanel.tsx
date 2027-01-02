'use client';
import './agents.css';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Card, t } from '@/features/admin/ui';
import { SpeakButton } from '@/features/dictation/SpeakButton';
import Link from '@/components/Link';
import { DESK_ORDER, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, academyDone, agentSilent, bookingRefs, canUndo, deskCounts, type AgentContact, type AgentItem, type AgentOverview, type AgentRole } from './model';

// REQ-781 (6150): one panel for Admin, Agents and the staff page. Staff: ask an agent, see their own requests, cancel a waiting one.
// Admin: every request with what the agent did (each connector call with the values before and after), retry, undo, and the setup of each agent.
type Say = { kind: 'idle' | 'busy' | 'ok' | 'error'; text: string };

export async function post(body: Record<string, unknown>): Promise<{ ok: boolean; message?: string; number?: string; lines?: string[] }> {
  const r = await fetch('/api/agents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  return (await r?.json().catch(() => null)) ?? { ok: false, message: 'The site did not answer. Try again.' };
}
const j = (v: unknown) => (v === null || v === undefined ? 'not logged' : JSON.stringify(v));

/** REQ-1174: one box. Say it in your own words; the agent of the role the words name takes it (or choose one). */
function Ask({ roles, onDone }: { roles: AgentRole[]; onDone: () => void }) {
  const on = roles.filter((r) => r.enabled);
  const [role, setRole] = useState('');
  const [text, setText] = useState('');
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  if (!on.length) return <p className="ag-note" data-testid="ag-none">No agent is switched on yet. An Admin switches them on in Admin, Agent desk.</p>;
  const send = async () => {
    setSay({ kind: 'busy', text: 'Sending...' });
    const r = await post({ action: 'tell', text, role });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not send.' });
    setText('');
    setSay({ kind: 'ok', text: `Sent as ${r.number}. It shows on the desk below.` });
    onDone();
  };
  return (
    <form className="ag-form" onSubmit={(e) => { e.preventDefault(); void send(); }} data-testid="ag-ask">
      <div className="field"><label className="label" htmlFor="ag-text">What should the agent do</label>
        <textarea className="input" id="ag-text" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Enter this booking: Ali Khan, Corolla, 3 days from Friday, paid by e-Transfer" /></div>
      <div className="row">
        <label className="field"><span className="label">Agent</span>
          <select className="select" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Pick for me</option>{on.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}</select></label>
        <SpeakButton value={text} onText={setText} max={4000} testId="ag-speak" />
        <button type="submit" className="btn" disabled={say.kind === 'busy' || text.trim().length < 3} title={text.trim().length < 3 ? 'Say what the agent should do first' : 'Send to the agent'} data-testid="ag-send">Send</button>
        {say.text ? <span className={say.kind === 'error' ? 'ag-warn' : 'ag-note'} role="status">{say.text}</span> : null}</div>
    </form>
  );
}

function Setup({ role, admins, onDone }: { role: AgentRole; admins: AgentOverview['admins']; onDone: () => void }) {
  const [name, setName] = useState(role.name);
  const [shown, setShown] = useState(role.name_shown);
  const [user, setUser] = useState(role.user_id ?? '');
  const [enabled, setEnabled] = useState(role.enabled);
  const [note, setNote] = useState(role.note ?? '');
  const [max, setMax] = useState(String(role.max_per_hour));
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const save = async () => {
    setSay({ kind: 'busy', text: 'Saving...' });
    const r = await post({ action: 'set_role', role: role.role, name, shown, user, enabled, note, max: Number(max) });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not save.' });
    setSay({ kind: 'ok', text: 'Saved.' });
    onDone();
  };
  return (
    <form className="ag-form" onSubmit={(e) => { e.preventDefault(); void save(); }} data-testid={`ag-setup-${role.role}`}>
      <div className="field"><label className="label" htmlFor={`ag-name-${role.role}`}>Name</label>
        <input className="input" id={`ag-name-${role.role}`} value={name} maxLength={20} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <label className="row"><input type="checkbox" checked={shown} title="The agent signs with this name" onChange={(e) => setShown(e.target.checked)} /> <span>Customers see this name</span></label></div>
      <div className="field"><label className="label" htmlFor={`ag-u-${role.role}`}>Agent account (an Admin account with its own API key)</label>
        <select className="select" id={`ag-u-${role.role}`} value={user} onChange={(e) => setUser(e.target.value)}><option value="">None</option>{admins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
      <div className="field"><label className="label" htmlFor={`ag-n-${role.role}`}>Extra instructions for this agent</label>
        <textarea className="input" id={`ag-n-${role.role}`} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="row">
        <label className="field"><span className="label">Runs an hour at most</span><input className="input" type="number" min={1} max={120} value={max} onChange={(e) => setMax(e.target.value)} /></label>
        <label className="row"><input type="checkbox" checked={enabled} disabled={!academyDone(role) && !role.enabled} title={academyDone(role) ? 'Switch this agent on' : 'The agent must pass its academy first'} onChange={(e) => setEnabled(e.target.checked)} /> <span>Switched on</span></label>
      </div>
      <div className="ag-note" data-testid={`ag-academy-${role.role}`}>{role.user_id ? `Academy (${role.academy.path}): ${role.academy.passed} of ${role.academy.sections} sections passed${academyDone(role) ? '' : '. On the office PC run the runner with --academy, then switch it on.'}` : 'Choose the agent account, then it takes the academy.'}</div>
      <div className="row"><button type="submit" className="btn btn--ghost" disabled={say.kind === 'busy'} title="Save this agent's setup">Save</button>{say.text ? <span className={say.kind === 'error' ? 'ag-warn' : 'ag-note'} role="status">{say.text}</span> : null}</div>
    </form>
  );
}

function Item({ it, admin, onDone }: { it: AgentItem; admin: boolean; onDone: () => void }) {
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const act = async (action: 'cancel' | 'retry' | 'undo') => {
    setSay({ kind: 'busy', text: '...' });
    const r = await post({ action, id: it.id });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not do that.' });
    setSay({ kind: 'ok', text: action === 'undo' ? `Asked the agent to undo it (${r.number}).` : 'Done.' });
    onDone();
  };
  return (
    <li className="ag-item" data-testid="ag-item" data-status={it.status}>
      <div className="ag-item__head"><strong>{it.number}</strong><Badge s={STATUS_TONE[it.status]}>{STATUS_LABEL[it.status]}</Badge><span>{it.title}</span></div>
      <div className="ag-note">{SOURCE_LABEL[it.source]} · {it.agent ?? it.role} · {t(it.created_at)}{it.asked_by ? ` · ${it.asked_by}` : ''}</div>
      {bookingRefs(it).length ? <div className="ag-refs">{bookingRefs(it).map((n) => <Link key={n} prefetch={false} className="link" href={`/admin/search?q=${n}`}>{n}</Link>)}</div> : null}
      {it.outcome ? <p className="ag-text">{it.outcome}</p> : null}
      {it.task_id ? <div className="ag-note">A To do was opened for a person.</div> : null}
      {admin && it.actions.length ? (
        <details><summary>What the agent did ({it.action_count})</summary>
          <ol className="ag-log">{/* order: one job step by step */ it.actions.map((a, i) => (
            <li key={i}>{t(a.at)} {a.tool}{a.target ? ` on ${a.target}` : ''}{a.ok ? '' : ` (refused: ${a.error ?? 'error'})`}{a.before !== null || a.after !== null ? `. Before: ${j(a.before)}. After: ${j(a.after)}` : ''}</li>))}</ol>
        </details>
      ) : null}
      <div className="ag-actions">
        {it.status === 'queued' ? <button type="button" className="btn btn--ghost btn--sm" disabled={say.kind === 'busy'} title="Cancel this request" onClick={() => void act('cancel')}>Cancel</button> : null}
        {admin && ['failed', 'cancelled', 'handed_back'].includes(it.status) ? <button type="button" className="btn btn--ghost btn--sm" disabled={say.kind === 'busy'} title="Put this request back in the queue" onClick={() => void act('retry')}>Try again</button> : null}
        {admin && canUndo(it) ? <button type="button" className="btn btn--ghost btn--sm" disabled={say.kind === 'busy'} title="Ask the agent to reverse its changes" onClick={() => void act('undo')} data-testid="ag-undo">Undo its changes</button> : null}
        {say.text ? <span className={say.kind === 'error' ? 'ag-warn' : 'ag-note'} role="status">{say.text}</span> : null}
      </div>
    </li>
  );
}


/** REQ-1071: talk to one agent. Each exchange is one request: your words, then the agent's answer (its outcome). New answers appear by themselves. */
function Chat({ role, items, onDone }: { role: AgentRole; items: AgentItem[]; onDone: () => void }) {
  const [text, setText] = useState('');
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const mine = items.filter((it) => it.role === role.role && it.source === 'staff').slice(0, 6).reverse();
  const waiting = mine.some((it) => it.status === 'queued' || it.status === 'running');
  useEffect(() => { if (!waiting) return; const id = setInterval(onDone, 15_000); return () => clearInterval(id); }, [waiting, onDone]);
  const send = async () => {
    setSay({ kind: 'busy', text: 'Sending...' });
    const r = await post({ action: 'ask', role: role.role, title: text.trim().slice(0, 200), detail: text.trim().length > 200 ? text.trim() : '' });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not send.' });
    setText(''); setSay({ kind: 'idle', text: '' }); onDone();
  };
  return (
    <div className="ag-chat" data-testid="ag-chat">
      <strong>Talk to this agent</strong>
      {!role.enabled ? <p className="ag-note">This agent is off. Switch it on to talk to it.</p> : null}
      <ul className="ag-chat__log" aria-live="polite">{mine.map((it) => (
        <li key={it.id}>
          <p className="ag-bubble ag-bubble--you">{it.title}</p>
          <p className="ag-bubble ag-bubble--agent">{it.outcome ?? STATUS_LABEL[it.status]}</p>
        </li>))}</ul>
      <form className="ag-chat__form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label className="label" htmlFor={`ag-chat-${role.role}`}>Your message</label>
        <textarea className="input" id={`ag-chat-${role.role}`} rows={2} maxLength={3000} value={text} disabled={!role.enabled} onChange={(e) => setText(e.target.value)} />
        <div className="row"><button type="submit" className="btn btn--sm" disabled={!role.enabled || say.kind === 'busy' || text.trim().length < 3} title="Send to this agent">Send</button>
          {say.text ? <span className={say.kind === 'error' ? 'ag-warn' : 'ag-note'} role="status">{say.text}</span> : null}</div>
      </form>
    </div>
  );
}

/** REQ-856 (6341): makes every agent account and key in one step; the key lines are shown once, with one Copy button. */
function SetupAll({ onDone }: { onDone: () => void }) {
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const [lines, setLines] = useState<string[]>([]);
  const make = async () => {
    setSay({ kind: 'busy', text: 'Making the accounts and keys...' });
    const r = await post({ action: 'setup' });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not set the agents up.' });
    setLines(r.lines ?? []);
    setSay({ kind: 'ok', text: 'Done. Copy the keys now: they are shown once.' });
    onDone();
  };
  const copy = async () => { await navigator.clipboard.writeText(`${lines.join('\n')}\n`).catch(() => null); setLines([]); setSay({ kind: 'ok', text: 'Copied. The keys are no longer shown.' }); };
  return (
    <div className="ag-form" data-testid="ag-setup-all">
      <p className="ag-note">Makes an account and a working key for every agent that has none (and a new key for the others; old agent keys stop working). Nobody signs in as an agent.</p>
      <div className="row">
        <button type="button" className="btn" disabled={say.kind === 'busy'} title="Make the agent accounts and keys" onClick={() => void make()}>Set up all agents</button>
        {lines.length ? <button type="button" className="btn btn--ghost" title="Copy the keys, once" onClick={() => void copy()} data-testid="ag-copy-keys">Copy the keys</button> : null}
        {say.text ? <span className={say.kind === 'error' ? 'ag-warn' : 'ag-note'} role="status">{say.text}</span> : null}
      </div>
    </div>
  );
}

/** REQ-1218 (7294): the owners the agents report to on WhatsApp (what needs a person, answers, the day's summary) and take requests from. */
function Contacts({ contacts, onDone }: { contacts: AgentContact[]; onDone: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [say, setSay] = useState<Say>({ kind: 'idle', text: '' });
  const act = async (body: Record<string, unknown>, done: string) => {
    setSay({ kind: 'busy', text: 'Saving...' });
    const r = await post({ action: 'wa_contact', ...body });
    if (!r.ok) return setSay({ kind: 'error', text: r.message ?? 'Could not save.' });
    setName(''); setPhone(''); setSay({ kind: 'ok', text: done }); onDone();
  };
  return (
    <div className="ag-form" data-testid="ag-wa">
      {contacts.length ? <ul className="ag-items">{/* order: the contacts by name */ contacts.map((c) => (
        <li key={c.id} className="ag-item"><div className="ag-item__head"><strong>{c.name}</strong><span>{c.phone}</span><Badge s={c.active ? 'approved' : 'cancelled'}>{c.active ? 'On' : 'Off'}</Badge>
          <button type="button" className="btn btn--ghost btn--sm" disabled={say.kind === 'busy'} title={c.active ? 'Stop WhatsApp messages to this number' : 'Send WhatsApp messages to this number again'}
            onClick={() => void act({ id: c.id, active: !c.active }, 'Saved.')}>{c.active ? 'Switch off' : 'Switch on'}</button></div>
          <div className="ag-note">{c.last_sent ? `Last message ${t(c.last_sent)}` : 'No message yet'}</div></li>))}</ul> : <p className="adm-empty">Nobody yet.</p>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); void act({ name, phone }, 'Added.'); }}>
        <label className="field"><span className="label">Name</span><input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span className="label">WhatsApp number</span><input className="input" type="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} /></label>
        <button type="submit" className="btn btn--ghost" disabled={say.kind === 'busy' || !name.trim() || phone.replace(/\D/g, '').length < 10} title="Add this owner">Add</button>
        {say.text ? <span className={say.kind === 'error' ? 'ag-warn' : 'ag-note'} role="status">{say.text}</span> : null}
      </form>
    </div>
  );
}

/** REQ-1174: the desk: every request in its state, what needs a person first. */
function Desk({ data, onDone }: { data: AgentOverview; onDone: () => void }) {
  const counts = deskCounts(data.items);
  const [only, setOnly] = useState<AgentItem['status'] | ''>('');
  const shown = only ? data.items.filter((it) => it.status === only) : data.items;
  return (
    <Card title={data.admin ? 'Agent desk' : 'Your requests'} testId="ag-items">
      <div className="ag-tabs" role="group" aria-label="Show requests">
        <button type="button" className={`btn btn--sm${only === '' ? '' : ' btn--ghost'}`} aria-pressed={only === ''} onClick={() => setOnly('')}>All {data.items.length}</button>
        {DESK_ORDER.map((st) => <button key={st} type="button" className={`btn btn--sm${only === st ? '' : ' btn--ghost'}`} aria-pressed={only === st} disabled={!counts[st]} onClick={() => setOnly(st)}>{STATUS_LABEL[st]} {counts[st]}</button>)}
      </div>
      {shown.length ? <ul className="ag-items">{shown.map((it) => <Item key={it.id} it={it} admin={data.admin} onDone={onDone} />)}</ul> : <p className="adm-empty">Nothing here.</p>}
    </Card>
  );
}

export function AgentsPanel({ data }: { data: AgentOverview }) {
  const router = useRouter();
  const refresh = () => router.refresh();
  return (
    <div className="ag" data-testid="agents">
      <Card title="Tell an agent"><Ask roles={data.roles} onDone={refresh} /></Card>
      {data.admin ? (
        <Card title="The agents" testId="ag-roles">
          <SetupAll onDone={refresh} />
          <ul className="ag-roles">{/* order: the roles, a fixed order */ data.roles.map((r) => (
            <li key={r.role} className="ag-role">
              <div className="ag-role__head"><strong>{r.label}</strong><Badge s={r.enabled ? 'approved' : 'cancelled'}>{r.enabled ? 'On' : 'Off'}</Badge></div>
              <div className="ag-counts"><span>{r.queued} waiting</span><span>{r.running} working</span><span>{r.done_7d} done this week</span><span>{r.handed_back_7d} handed back</span><span>{r.failed_7d} failed</span></div>
              {r.agent ? <div className="ag-note">Account: {r.agent}{r.last_seen ? `. Last call ${t(r.last_seen)}` : '. Has not called yet'}</div> : null}
              {agentSilent(r) ? <div className="ag-warn" data-testid="ag-silent">Work is waiting and this agent has not called for 15 minutes: check that the office PC is on and signed in.</div> : null}
              <Chat role={r} items={data.items} onDone={refresh} />
              <Setup role={r} admins={data.admins} onDone={refresh} />
            </li>))}</ul>
        </Card>
      ) : null}
      {data.admin ? <Card title="WhatsApp with the owners" testId="ag-wa-card"><Contacts contacts={data.contacts ?? []} onDone={refresh} /></Card> : null}
      <Desk data={data} onDone={refresh} />
    </div>
  );
}
