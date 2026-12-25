import { useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { color, radius, space, type } from '@/theme';
import { Badge, Busy, Button, Field, Notice, P, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Buttons, Fold, kitVariant, Kicker, Msg, Sheet, useCall, Why } from './parts';

// Renter documents of one booking (migration 0078, 0151; web features/admin/DocumentReview.tsx and the parts it uses:
// LicenceChecks, PrimarySwapPanel, AcceptCard, DocView). Every licence image, selfie, proof of coverage and the Protection
// Plan on one screen, what to check said once, then one "Approve all" or a reason to reject one item, which the renter
// sees. otherUploads, approvableItems, approveLabel and removedOn are copied from web features/admin/doc-split.ts,
// doc-approve.ts and features/docs-view/types.ts (pure).
type Msg = { ok: boolean; text: string };
interface DocUpload { id: string; kind: string; driver_id: string | null; status: string; by_site?: boolean; reject_reason: string | null; mime_type: string | null; url?: string | null; purged_at?: string | null }
interface LicenceCheck { key: string; label: string; ok: boolean | null; detail: string | null }
interface LicenceRead { full_name?: string; date_of_birth?: string; licence_number?: string; licence_class?: string; expires_on?: string; issuer?: string; source?: string }
interface PrimarySwap { state: 'needed' | 'resolved' | 'undone' | 'overridden'; from_name: string | null; to_name: string | null; issuer: string | null; reason: string | null }
interface Driver { driver_id: string; full_name: string; role: string; date_of_birth: string | null; licence_number: string | null; licence_class: string | null; licence_expiry: string | null; verified_on: string | null; licence_read?: LicenceRead | null; licence_checks?: LicenceCheck[] }
interface Coverage {
  option: number | null; option_label: string; confirmed: boolean; proof_waiting?: boolean; plan_waiting?: boolean; needs?: Array<{ label: string }>; page_kinds?: Record<string, string>;
  card: { brand: string | null; last4: string | null; funding: string | null; cardholder_name: string | null; renter_name?: string | null; name_matches: boolean; eligible: boolean; message: string | null };
  proof: null | { id: string; status: string; rejection_reason: string | null; insurer_name: string | null; policy_number: string | null; policy_expiry: string | null; policy_valid: boolean;
    renter_confirmed_at: string | null; confirmation_text: string | null; pages: Array<{ id: string; status: string }> };
}
interface DocReview {
  booking_id: string; pickup_at: string; return_at: string; renter_name: string | null; vehicle_name: string | null;
  readiness: { all_drivers_verified?: boolean; coverage_confirmed?: boolean }; licence_only?: boolean; drivers: Driver[]; uploads: DocUpload[];
  primary_swap?: PrimarySwap | null; licence_auto_approve?: boolean; coverage: Coverage | null; waiting: number;
}

const KIND: Record<string, string> = { licence_front: 'Licence, front', licence_back: 'Licence, back', selfie: 'Selfie' };
const CHECKS = ['Each flagged line below: fix it or reject with the reason', 'No sign of alteration; the photo is of the driver', 'The selfie’s face matches the licence photo'];
const PAGE_KIND: Record<string, string> = { pink_slip: 'pink slip', endorsement: 'OPCF 27 endorsement page', card_benefit: 'card benefit document' };
const COVERAGE_CHECK = 'The coverage is active to the return date and covers this car and every driver';
const tz = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', ...o });
const day = (iso: string | null | undefined) => (iso ? tz({ month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso)) : '');
const removedOn = (at: string) => `Removed on ${day(at)}`;
const otherUploads = (uploads: DocUpload[], drivers: Driver[]) => { const known = new Set(drivers.map((d) => d.driver_id)); return uploads.filter((u) => !u.driver_id || !known.has(u.driver_id)); };
const ITEM: Record<string, string> = { licence_front: 'licence front', licence_back: 'licence back', selfie: 'selfie' };
function approvableItems(d: DocReview | null, covWaiting: boolean, planWaiting: boolean): string[] {
  if (!d) return [];
  const ups = d.uploads.filter((u) => u.status === 'submitted').map((u) => ITEM[u.kind] ?? u.kind.replace(/_/g, ' '));
  return [...ups, ...(covWaiting ? ['proof of coverage'] : []), ...(planWaiting ? ['Protection Plan'] : [])];
}
function approveLabel(items: string[]): string {
  if (items.length === 0) return 'Approve all';
  if (items.length === 1) return `Approve the ${items[0]}`;
  return `Approve all ${items.length}: ${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const Shown = ({ url, pdf, label, testID }: { url: string; pdf: boolean; label: string; testID?: string }) => (pdf
  ? <Pressable accessibilityRole="link" accessibilityLabel="Open the PDF (link valid one minute)" onPress={() => void Linking.openURL(url)} style={{ minHeight: 48, justifyContent: 'center' }} testID={testID}>
    <Text style={[type.body, { color: color.red, textDecorationLine: 'underline' }]}>Open the PDF (link valid one minute)</Text></Pressable>
  : <Image source={{ uri: url }} accessibilityLabel={label} contentFit="contain" cachePolicy="none" style={{ width: '100%', aspectRatio: 1.5, borderRadius: radius.sm, backgroundColor: color.field, marginBottom: space.sm }} testID={testID} />);

/** The View button of a reviewed document (web features/docs-view/DocView.tsx): a one-minute private link, logged. */
function DocView({ upload, label, purgedAt, testId }: { upload: string; label: string; purgedAt?: string | null; testId?: string }) {
  const [shown, setShown] = useState<{ url: string; pdf: boolean } | null>(null);
  const [removed, setRemoved] = useState<string | null>(purgedAt ?? null);
  const [err, setErr] = useState<string | null>(null);
  const { pending, run } = useCall();
  const tid = testId ?? `doc-view-${upload}`;
  if (removed) return <View testID={`${tid}-removed`}><Small>{removedOn(removed)}</Small></View>;
  const open = async () => {
    setErr(null);
    const r = await run((act) => act<{ url: string | null; mime_type: string | null; removed_on: string | null }>('fn', 'todo.docView', { upload, call: 'ops_read' }));
    if (!r.ok) { setErr(r.message); return; }
    if (r.data.removed_on) { setRemoved(r.data.removed_on); return; }
    if (r.data.url) setShown({ url: r.data.url, pdf: r.data.mime_type === 'application/pdf' });
  };
  return (
    <View testID={tid}>
      {!shown ? <Button label={pending ? 'Opening' : 'View'} variant="outline" busy={pending} hint={`View ${label}`} onPress={() => void open()} testID={`${tid}-open`} /> : null}
      {shown ? <Shown url={shown.url} pdf={shown.pdf} label={label} /> : null}
      {shown ? <Button label="Hide" variant="ghost" onPress={() => setShown(null)} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}

function Reject({ testId, pending, onReject }: { testId: string; pending: boolean; onReject: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const short = reason.trim().length < 5;
  return (
    <Fold summary="Reject this one" open={open} onToggle={() => setOpen((o) => !o)} testID={`${testId}-reject-open`}>
      <Field label="The reason the renter sees" value={reason} onChangeText={setReason} placeholder="Photo unreadable, expired, name does not match" testID={`${testId}-reason`} />
      <Button label="Reject" variant="outline" disabled={pending || short} onPress={() => onReject(reason.trim())} testID={`${testId}-reject`} />
      <Why why={short ? 'Write the reason first (5 characters or more)' : null} />
    </Fold>
  );
}

function Upload({ u, pending, reject }: { u: DocUpload; pending: boolean; reject: (reason: string) => void }) {
  const name = KIND[u.kind] ?? u.kind.replace(/_/g, ' ');
  return (
    <View testID={`doc-${u.kind}`} style={{ marginBottom: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs }}>
        <Kicker>{name}</Kicker><Badge label={u.status === 'submitted' ? 'waiting' : u.by_site ? 'approved by the website' : u.status} tone={u.status === 'submitted' ? 'dark' : 'muted'} />
      </View>
      {u.status === 'submitted' && u.url ? <Shown url={u.url} pdf={u.mime_type === 'application/pdf'} label={KIND[u.kind] ?? u.kind} /> : null}
      {u.status !== 'submitted' || u.purged_at ? <DocView upload={u.id} label={name} purgedAt={u.purged_at} testId={`doc-${u.kind}-view`} /> : null}
      {u.status === 'rejected' && u.reject_reason ? <Small>Rejected: {u.reject_reason}</Small> : null}
      {(u.status === 'submitted' || u.by_site) && !u.purged_at ? <Reject testId={`doc-${u.kind}`} pending={pending} onReject={reject} /> : null}
    </View>
  );
}

/** The licence reader's lines (web features/licence/LicenceChecks.tsx#LicenceChecks). */
function LicenceChecks({ read, checks }: { read?: LicenceRead | null; checks?: LicenceCheck[] }) {
  if (!checks?.length || checks.every((c) => c.ok === null)) return read && Object.keys(read).length ? null : <View testID="licence-checks-none"><Small>Not read yet.</Small></View>;
  return (
    <View testID="licence-checks" style={{ gap: space.xs, marginBottom: space.sm }}>
      {read && (read.full_name || read.issuer) ? <Small>Read from the {read.source === 'barcode' ? 'back’s barcode' : 'photo'}: {[read.full_name, read.date_of_birth && `born ${read.date_of_birth}`, read.licence_number,
        read.licence_class && `class ${read.licence_class}`, read.expires_on && `expires ${read.expires_on}`, read.issuer].filter(Boolean).join(' · ')}</Small> : null}
      {checks.filter((c) => c.ok !== null).map((c) => (
        <View key={c.key} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }} testID={`licence-check-${c.key}`}>
          <Badge label={c.ok ? 'Pass' : 'Flag'} tone={c.ok ? 'muted' : 'red'} />
          <Text style={[type.small, { flex: 1, color: color.ink }]}>{c.label}{c.detail ? `: ${c.detail}` : ''}</Text>
        </View>))}
    </View>
  );
}

const SWAP: Record<PrimarySwap['state'], string> = { needed: 'Primary driver: Ontario licence needed. Pickup is blocked until it is met.', resolved: 'Met: the main driver holds an Ontario licence.',
  undone: 'Undone by an Admin: the first main driver is back.', overridden: 'Let go for this booking (staff or an Admin)' };
/** The main driver swap (web features/licence/LicenceChecks.tsx#PrimarySwapPanel). */
function PrimarySwapPanel({ booking, swap, onDone }: { booking: string; swap: PrimarySwap; onDone: (m: Msg) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const { pending, run } = useCall();
  const decide = async (action: 'undo' | 'override') => {
    const r = await run((act) => act('fn', 'todo.guided', { action: 'primary_swap_decide', p: { booking, action, reason: reason.trim() } }));
    onDone(r.ok ? { ok: true, text: action === 'undo' ? 'Undone: the first main driver is back.' : 'Let go: pickup can go ahead.' } : { ok: false, text: r.message });
  };
  return (
    <View testID="primary-swap"><Notice tone={swap.state === 'needed' ? 'warn' : 'info'} title={`Main driver${swap.state === 'needed' ? ': Ontario licence needed' : ''}`}>
      <Text style={type.body}>{swap.from_name ?? 'The main driver'}{'’'}s licence is from {swap.issuer ?? 'outside Ontario'}: moved to additional driver.{swap.to_name ? ` New main driver: ${swap.to_name}.` : ' No new main driver yet.'}</Text>
      <Text style={type.body}>{SWAP[swap.state]}{swap.state === 'overridden' && swap.reason ? `: ${swap.reason}` : ''}</Text>
      {swap.state === 'needed' ? (
        <Fold summary="Let it go (staff) or undo (Admin)" open={open} onToggle={() => setOpen((o) => !o)} testID="primary-swap-admin">
          <Field label="Reason (needed to let it go)" value={reason} onChangeText={setReason} testID="primary-swap-reason" />
          <Buttons>
            <Button label="Undo the swap" variant="outline" disabled={pending} onPress={() => void decide('undo')} testID="primary-swap-undo" />
            <Button label="Let it go" variant="outline" disabled={pending || reason.trim().length < 5} onPress={() => void decide('override')} testID="primary-swap-override" />
          </Buttons>
          <Why why={reason.trim().length < 5 ? 'Write the reason first (5 characters or more)' : null} />
        </Fold>) : null}
    </Notice></View>
  );
}

/** "Accept this card" (web features/card/AcceptCard.tsx). */
function AcceptCard({ booking, cardholder, renter, reload }: { booking: string; cardholder: string | null; renter: string; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<Msg | null>(null);
  const { pending, run } = useCall();
  if (msg?.ok) return <View testID="card-accepted"><Small>{msg.text}</Small></View>;
  const short = reason.trim().length < 4;
  return (
    <View testID="card-name-check" style={{ marginTop: space.sm }}>
      <P style={type.small}>The name on the card ({cardholder ?? 'not given'}) is not quite the renter&apos;s ({renter}). The booking went ahead. Check the card and the licence, then accept it or contact the renter.</P>
      {!open ? <Button label="Accept this card" variant="outline" onPress={() => setOpen(true)} testID="card-accept-open" /> : (
        <View>
          <Field label="Why this card is fine" maxLength={300} value={reason} onChangeText={setReason} placeholder="Middle name on the card; licence seen" testID="card-accept-reason" />
          <Buttons>
            <Button label={pending ? 'Saving' : 'Accept this card'} busy={pending} disabled={short} testID="card-accept"
              onPress={() => void run((act) => act('fn', 'todo.acceptCard', { booking, reason: reason.trim() })).then((r) => { setMsg(r.ok ? { ok: true, text: 'Card accepted. The reason is in the booking history.' } : { ok: false, text: r.message }); if (r.ok) reload(); })} />
            <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
          </Buttons>
          <Why why={short ? 'Write the reason first (4 characters or more)' : null} />
        </View>)}
      {msg && !msg.ok ? <Notice tone="bad">{msg.text}</Notice> : null}
    </View>
  );
}

const Section = ({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) => (
  <View accessibilityLabel={title} testID={testID} style={{ borderTopWidth: 1, borderTopColor: color.track, paddingTop: space.md, marginTop: space.md }}>{children}</View>);

export const DocumentReview: ClientComp<{ booking: string; label?: string; variant?: 'primary' | 'ghost'; refresh?: string[] }> = ({ p, ctx }) => {
  const { booking, label = 'Review documents', variant = 'primary', refresh = [] } = p;
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<DocReview | null>(null);
  const [msg, setMsg] = useState<Msg | null>(null);
  const { pending, run } = useCall();
  const changed = useRef(false);
  const loadReq = (act: Parameters<Parameters<typeof run>[0]>[0]) => act<DocReview>('fn', 'todo.docReviewLoad', { booking });
  const reload = async () => { const again = await run(loadReq); if (again.ok) setD(again.data); };
  const load = async () => { const r = await run(loadReq); if (r.ok) { setD(r.data); setMsg(null); } else setMsg({ ok: false, text: r.message }); };
  const act = async (action: 'doc_review_upload' | 'doc_review_coverage', body: Record<string, unknown>, done: string) => {
    const r = await run((a) => a('fn', 'todo.guided', { action, p: body, refresh }));
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    await reload();
    setMsg({ ok: true, text: done });
    changed.current = true;
  };
  const approveAll = async () => {
    const r = await run((a) => a<{ approved: number; refused: Array<{ item: string; message: string }> }>('fn', 'todo.guided', { action: 'doc_review_approve_all', p: { booking }, refresh }));
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    await reload();
    const n = r.data.approved;
    setMsg(r.data.refused.length
      ? { ok: false, text: `${n} approved. Not approved: ${r.data.refused.map((x) => `${x.item} (${x.message.replace(/^.*?ERROR:\s*/, '')})`).join('; ')}.` }
      : { ok: true, text: `${n} approved.` });
    changed.current = true;
  };
  const close = () => { setOpen(false); if (changed.current) { changed.current = false; ctx.reload(); } };
  const cov = d?.coverage ?? null;
  const cp = cov?.proof ?? null;
  const covWaiting = Boolean(cov?.proof_waiting);
  const planWaiting = Boolean(cov?.plan_waiting);
  const needs = cov?.needs ?? [];
  const waiting = typeof d?.waiting === 'number' ? d.waiting : (d?.uploads.filter((u) => u.status === 'submitted').length ?? 0) + (covWaiting ? 1 : 0) + (planWaiting ? 1 : 0);
  const items = approvableItems(d, covWaiting, planWaiting);
  const done = d && (waiting <= 0 || items.length === 0);
  const licenceOnly = Boolean(d?.licence_only);
  const rejectUpload = (u: DocUpload) => (reason: string) => void act('doc_review_upload', { upload: u.id, approve: false, reason }, `${KIND[u.kind] ?? 'Document'} rejected. The renter is told why.`);
  const others = d ? otherUploads(d.uploads, d.drivers) : [];
  return (
    <>
      <Button label={label} variant={kitVariant(variant)} hint="Opens a pop-up" testID="doc-review-open" onPress={() => { setD(null); setMsg(null); setOpen(true); void load(); }} />
      <Sheet open={open} onClose={close} title={`Renter documents, booking ${booking}`} testID="doc-review-dialog">
        {!d && !msg ? <Busy label="Loading" rows={2} /> : null}
        {!d ? <Msg msg={msg} testID="doc-review-msg" /> : (
          <View>
            <P style={type.small}>{d.renter_name}, {d.vehicle_name}. Pickup {day(d.pickup_at)}, return {day(d.return_at)}.
              {' '}Identity {d.readiness.all_drivers_verified ? 'verified' : 'not verified yet'}{licenceOnly ? '.' : `; coverage ${d.readiness.coverage_confirmed ? 'confirmed' : 'not confirmed yet'}.`}</P>
            {done ? <View testID="doc-review-done"><Notice tone="ok">{needs.length ? 'Nothing to approve: it waits for the renter (below).' : 'Nothing waiting for review.'}</Notice></View> : (
              <View testID="doc-review-checks" style={{ marginBottom: space.md }}>
                <Kicker>Look at each item below, then approve them together</Kicker>
                {(licenceOnly ? CHECKS : [...CHECKS, COVERAGE_CHECK]).map((c) => <Small key={c}>{'• '}{c}</Small>)}
                <View style={{ height: space.sm }} />
                <Button label={pending ? 'Working' : approveLabel(items)} busy={pending} onPress={() => void approveAll()} testID="doc-review-approve-all" />
                <Small>One wrong? Reject that one first, with the reason.</Small>
              </View>)}
            <Msg msg={msg} testID="doc-review-msg" />
            {d.primary_swap ? <PrimarySwapPanel booking={d.booking_id} swap={d.primary_swap} onDone={(m) => void reload().then(() => { setMsg(m); changed.current = true; })} /> : null}
            {d.licence_auto_approve ? <View testID="licence-auto-on"><Small>The website approves a clear Ontario licence. The face is compared at the handover.</Small></View> : null}
            {d.drivers.map((dr) => {
              const ups = d.uploads.filter((u) => u.driver_id === dr.driver_id);
              return (
                <Section key={dr.driver_id} title={dr.full_name}>
                  <Kicker>{dr.full_name} ({dr.role.replace(/_/g, ' ')}){dr.verified_on ? ', verified' : ''}</Kicker>
                  <Small style={{ marginBottom: space.sm }}>Born {dr.date_of_birth ?? 'not given'} {'·'} licence {dr.licence_number ?? 'not given'} {dr.licence_class ?? ''} {'·'} expires {dr.licence_expiry ?? 'not given'}</Small>
                  <LicenceChecks read={dr.licence_read} checks={dr.licence_checks} />
                  {ups.length ? ups.map((u) => <Upload key={u.id} u={u} pending={pending} reject={rejectUpload(u)} />) : <Small>Nothing uploaded for this driver.</Small>}
                </Section>);
            })}
            {others.length > 0 ? (
              <Section title="Other documents" testID="doc-review-other">
                <Kicker>Other documents</Kicker>
                <Small style={{ marginBottom: space.sm }}>Not tied to a driver on this booking. They are counted in Approve all.</Small>
                {others.map((u) => <Upload key={u.id} u={u} pending={pending} reject={rejectUpload(u)} />)}
              </Section>) : null}
            {cov ? (
              <Section title="Coverage" testID="doc-review-coverage">
                <Kicker>Coverage: {cov.option_label}{cov.confirmed ? ', confirmed' : ''}</Kicker>
                {cov.option === 1 && cp ? <P style={type.small}>{cp.insurer_name}, policy {cp.policy_number}, valid to {cp.policy_expiry}{cp.policy_valid ? ' (after the return: fine)' : ' (NOT after the return date)'}</P> : null}
                {cov.option === 2 ? <P style={type.small}>{cov.card.brand ? `${cov.card.brand.toUpperCase()} ending ${cov.card.last4 ?? ''}, ${cov.card.funding ?? 'unknown'}` : 'Not paid yet'}; cardholder {cov.card.cardholder_name ?? ''}{cov.card.name_matches ? ' (matches the renter)' : ' (does NOT match the renter)'}.
                  {cov.card.eligible ? ' A credit card in the renter’s name.' : ` ${cov.card.message ?? ''}`} {cp?.renter_confirmed_at ? `The renter confirmed the card covers this rental: ${cp.confirmation_text ?? ''}` : 'The renter has not confirmed the card covers it yet.'}</P> : null}
                {cp && cp.pages.length > 0 ? cp.pages.map((pg, i) => {
                  const k = cov.page_kinds?.[pg.id]; const name = `Page ${i + 1}${k ? `, ${PAGE_KIND[k] ?? k}` : ''}`;
                  return <View key={pg.id} style={{ marginBottom: space.sm }}><Small>{name} ({pg.status})</Small><DocView upload={pg.id} label={name} testId={`doc-page-${i + 1}-view`} /></View>;
                }) : null}
                {needs.length > 0 ? <View testID="coverage-needs"><Notice tone="warn">{`Waiting for the renter: ${needs.map((n) => n.label.replace(/^your /, 'their ')).join('; ')}. Nothing to approve until it comes; the renter's checklist asks for exactly this.`}</Notice></View> : null}
                {covWaiting && cp ? <Reject testId="coverage" pending={pending} onReject={(reason) => void act('doc_review_coverage', { proof: cp.id, approve: false, reason }, 'Proof of coverage rejected. The renter is told why.')} /> : null}
                {cp && cp.status === 'rejected' ? <Small>Rejected: {cp.rejection_reason}. The renter sends a new one.</Small> : null}
                {!cp && cov.option !== 3 ? <Small>No proof sent yet.</Small> : null}
                {cov.card.cardholder_name && !cov.card.name_matches ? <AcceptCard booking={d.booking_id} cardholder={cov.card.cardholder_name} renter={cov.card.renter_name ?? d.renter_name ?? ''} reload={ctx.reload} /> : null}
                {planWaiting ? <P style={type.small}>The Protection Plan is on the booking and waits to be confirmed active (included in Approve all).</P> : null}
              </Section>) : null}
          </View>)}
      </Sheet>
    </>
  );
};
