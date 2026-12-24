import { useState, type ReactNode } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space, type } from '@/theme';
import { Button, Chip, Field, Notice } from '@/ui/kit';
import type { ClientCtx } from '../types';
import { dayClockTo } from '../../../../../../web/src/lib/clock.ts';
import { isHand, searchDesk } from '../../../../../../web/src/features/caller/desk.ts';
import { claimGroups, claimHref, claimMoney, claimStanding, insurerHref, noteProblem, rateRowWords, type InsurerCard, type InsurerClaim, type LiveCall, type Portal } from '../../../../../../web/src/features/caller/model.ts';
import { useDesk } from './desk';
import { Kv, link } from './parts';
import { phoneDo } from './voice';

// web/src/features/caller/InsurerCall.tsx: an insurance company on the phone (REQ-1325): its active claims (the adjuster's
// own first), each with where it stands, the rate authorized, the last note and a note box, then a note on the company or
// adjuster, the rates authorized before and the profile. Not as on the website: the Call helper's tools come after the
// claims, because on a phone they would push the claims off the screen.

/** Notes being written, kept when the card is minimized or the call replaces the card opened by hand. */
const drafts = new Map<string, string>();

function NoteBox({ call, claim, insurer, onSaved, label }: { call: LiveCall; claim?: string; insurer: InsurerCard; onSaved: (body: string) => void; label: string }) {
  const key = claim ?? `${insurer.insurer.id}.${insurer.adjuster?.id ?? ''}`;
  const [body, setBody] = useState(() => drafts.get(key) ?? '');
  const [open, setOpen] = useState(() => drafts.has(key));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const write = (v: string) => { setBody(v); if (v.trim()) drafts.set(key, v); else drafts.delete(key); };
  const save = async () => {
    const problem = noteProblem(body);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    Keyboard.dismiss(); setBusy(true); setMsg(null);
    try {
      await phoneDo('insurer_note_add', { body: body.trim(), ...(isHand(call) ? {} : { call_id: call.id }),
        ...(claim ? { booking_number: claim } : { insurer_id: insurer.insurer.id, ...(insurer.adjuster ? { adjuster_id: insurer.adjuster.id } : {}) }) });
      onSaved(body.trim()); write(''); setOpen(false); setMsg({ ok: true, text: 'Note added.' });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Not saved. Try again.' }); }
    finally { setBusy(false); }
  };
  return (
    <View testID="insurer-note" style={{ marginTop: space.xs }}>
      {open ? <>
        <Field label={label} value={body} onChangeText={write} multiline numberOfLines={2} maxLength={2000} autoFocus={!body} style={{ minHeight: 64 }}
          placeholder="What they said, what was agreed, what happens next" error={msg && !msg.ok ? msg.text : null} testID="insurer-note-body" />
        <View style={s.acts}>
          <Button label={busy ? 'Saving' : 'Add note'} size="sm" busy={busy} onPress={() => void save()} testID="insurer-note-save" />
          <Button label="Cancel" size="sm" variant="ghost" onPress={() => { Keyboard.dismiss(); write(''); setOpen(false); setMsg(null); }} />
        </View>
      </> : <Button label={label} size="sm" variant="outline" onPress={() => { setOpen(true); setMsg(null); }} style={{ alignSelf: 'flex-start' }} testID="insurer-note-open" />}
      {msg?.ok ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.ok }]}>{msg.text}</Text> : null}
    </View>
  );
}

function Claim({ c, call, card, portal, ctx }: { c: InsurerClaim; call: LiveCall; card: InsurerCard; portal: Portal; ctx: ClientCtx }) {
  const [added, setAdded] = useState<string | null>(null);
  const note = added ?? c.last_note?.body ?? null;
  return (
    <View style={[s.claim, c.mine && { borderColor: color.ink }]} testID="insurer-claim">
      <Text style={type.small}><Text accessibilityRole="link" onPress={() => ctx.open(claimHref(portal, c.booking_number))} style={[type.body, link]}>{c.booking_number}</Text>
        {c.claim_number ? `  claim ${c.claim_number}` : '  no claim number'} · {c.renter}</Text>
      <Text style={type.small}>{c.car ?? 'Car not set'}{c.plate ? ` (${c.plate})` : ''} · {dayClockTo(c.pickup_at)} to {dayClockTo(c.return_at)}</Text>
      <Text style={[type.small, { color: color.ink }]}><Text style={{ fontFamily: font.semi }}>{claimStanding(c)}</Text>
        {c.authorized_daily_rate_cents != null ? ` · authorized ${claimMoney(c.authorized_daily_rate_cents)} a day${c.authorized_days ? ` for ${c.authorized_days} days` : ''}` : ''}
        {c.balance_cents ? ` · ${claimMoney(c.balance_cents)} owed${c.invoice_number ? ` on ${c.invoice_number}` : ''}` : ''}{!c.mine && c.adjuster ? ` · adjuster ${c.adjuster}` : ''}</Text>
      {note ? <Text style={[type.small, { color: color.ink }]} testID="insurer-claim-note">Last note: {note}</Text> : null}
      <NoteBox call={call} claim={c.booking_number} insurer={card} onSaved={setAdded} label={`Note on ${c.booking_number}`} />
    </View>
  );
}

function Rates({ title, rows }: { title: string; rows: InsurerCard['rates']['insurer'] }) {
  if (!rows.length) return null;
  return <View><Text style={type.label}>{title}</Text>{rows.map((r, i) => <Text key={i} style={type.small}>{rateRowWords(r)}</Text>)}</View>;
}

export function InsurerBody({ c, portal, tools, ctx }: { c: LiveCall; portal: Portal; tools: ReactNode; ctx: ClientCtx }) {
  const card = c.insurer!;
  const [extra, setExtra] = useState<string[]>([]);
  const { mine, others } = claimGroups(card.claims);
  const adj = card.adjuster;
  const page = () => ctx.open(insurerHref(card.insurer.id));
  const list = (title: string, claims: InsurerClaim[]) => (claims.length ? <View style={{ gap: space.sm }}><Text style={type.label}>{title}</Text>
    {claims.map((x) => <Claim key={x.booking_number} c={x} call={c} card={card} portal={portal} ctx={ctx} />)}</View> : null);
  return (
    <View style={{ gap: space.md }} testID="insurer-card">
      <View>
        <Kv k="Company" testID="insurer-name">{portal === 'admin' ? <Text accessibilityRole="link" onPress={page} style={[type.body, link]}>{card.insurer.name}</Text>
          : <Text style={s.v}>{card.insurer.name}</Text>}</Kv>
        {adj ? <Kv k="Adjuster" testID="insurer-adjuster"><Text style={s.v}>{adj.name ?? adj.email}{adj.email && adj.name ? `, ${adj.email}` : ''}</Text></Kv> : null}
        <Kv k="Active claims" testID="insurer-claim-count"><Text style={s.v}>{card.claims.length ? `${card.claims.length}${adj ? `, ${mine.length} with this adjuster` : ''}` : 'None open'}</Text></Kv>
      </View>
      {list('This adjuster\u2019s claims', mine)}
      {list(mine.length ? 'Other active claims with this company' : 'Active claims with this company', others)}
      <NoteBox call={c} insurer={card} onSaved={(b) => setExtra((e) => [b, ...e])} label={adj ? `Note on ${adj.name ?? 'this adjuster'}` : `Note on ${card.insurer.name}`} />
      {extra.map((b, i) => <Text key={i} style={type.small}>Just now: {b}</Text>)}
      <Rates title={adj ? `Rates ${adj.name ?? 'this adjuster'} authorized before` : 'Rates authorized before'} rows={card.rates.adjuster} />
      <Rates title={`Rates ${card.insurer.name} authorized before`} rows={card.rates.insurer} />
      {card.log.length ? <View testID="insurer-log"><Text style={type.label}>Profile</Text>
        {card.log.slice(0, 6).map((l) => <Text key={l.id} style={type.small}>{dayClockTo(l.at)} · {l.body}{l.by ? `, ${l.by}` : ''}</Text>)}</View> : null}
      {tools}
      {portal === 'admin' ? <Button label="Open the insurer's page" variant="outline" onPress={page} testID="insurer-open" /> : null}
    </View>
  );
}

/** An unknown caller is an insurance company (REQ-1327): the company, then somebody saved or a new name. Saved, the same card
 *  becomes the claims card. Not shown to a person the database refuses. */
export function InsuranceCaller({ threadId, onSaved }: { threadId: string; onSaved: () => void }) {
  const desk = useDesk(true);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [company, setCompany] = useState<string | null>(null);
  const [adjuster, setAdjuster] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState('');
  if (desk.at === 'refused' || desk.at === 'loading' || (desk.at === 'ready' && !desk.maySave)) return null;
  if (state === 'done') return <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.ok }]}>Saved. Calls from this number open the claims.</Text>;
  if (!open) return <Button label="Insurance company" variant="outline" onPress={() => setOpen(true)} testID="caller-insurer" />;
  const i = desk.list.find((x) => x.id === company);
  const found = searchDesk(desk.list, q);
  const save = async () => {
    if (!i) return;
    setState('busy'); setErr('');
    try {
      await phoneDo('insurer_caller_save', { thread_id: threadId, insurer_id: i.id, ...(adjuster ? { adjuster_id: adjuster } : name.trim() ? { name: name.trim() } : {}) });
      setState('done'); onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Not saved. Try again.'); setState('idle'); }
  };
  return (
    <View style={{ gap: space.sm }} testID="caller-insurer-form">
      {!i ? <>
        <Field label="Insurance company" value={q} onChangeText={setQ} placeholder="Name" autoCorrect={false} autoComplete="off" maxLength={60} testID="caller-insurer-find" />
        {desk.at === 'failed' ? <><Notice tone="warn">The companies did not load.</Notice><Button label="Try again" size="sm" variant="outline" onPress={desk.reload} /></>
          : found.length ? <View style={s.chips}>{found.slice(0, 8).map((x) => <Chip key={x.id} label={x.name} on={false} onPress={() => setCompany(x.id)} />)}</View> : <Text style={type.small}>No company found.</Text>}
      </> : <>
        <Text style={type.label}>Insurance company</Text>
        <View style={s.chips}><Chip label={i.name} on onPress={() => { setCompany(null); setAdjuster(null); }} /></View>
        {i.adjusters.length ? <><Text style={type.label}>Adjuster</Text>
          <View style={s.chips}>{i.adjusters.map((a) => <Chip key={a.id} label={a.name} on={adjuster === a.id} onPress={() => { setAdjuster(adjuster === a.id ? null : a.id); setName(''); }} />)}</View></> : null}
        <Field label="New adjuster" value={name} onChangeText={(v) => { setName(v); setAdjuster(null); }} help="Empty: the claims desk." autoCapitalize="words" autoComplete="off" maxLength={200} testID="caller-insurer-name" />
      </>}
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
      <View style={s.acts}>
        <Button label={state === 'busy' ? 'Saving' : 'Save'} size="sm" busy={state === 'busy'} disabled={!i} onPress={() => void save()} testID="caller-insurer-save" />
        <Button label="Cancel" size="sm" variant="ghost" onPress={() => setOpen(false)} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  claim: { gap: 2, padding: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.md },
  acts: { flexDirection: 'row', gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  v: { ...type.body, color: color.ink }
});
