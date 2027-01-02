import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Badge, Busy, Button, Field, Notice, Small } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { failed, NO_SIGNAL, useField } from './parts';

// web/src/features/field/LicenceReview.tsx: the renter's licence reviewed by field staff. The licence front, back and the
// selfie of a booking on a job of their own, then "Approve all" or a reason to reject one image (the renter sees the reason
// and sends a new one). The images come through one-minute private links, loaded when the panel opens (each opening is logged).
interface Upload { id: string; kind: string; driver_id: string | null; status: string; by_site?: boolean; reject_reason: string | null; mime_type: string | null; url?: string | null; purged_at?: string | null }
interface Check { key: string; label: string; ok: boolean | null; detail: string | null }
interface Read { full_name?: string; date_of_birth?: string; licence_number?: string; licence_class?: string; expires_on?: string; issuer?: string; source?: string }
interface Swap { state: 'needed' | 'resolved' | 'undone' | 'overridden'; from_name: string | null; to_name: string | null; issuer: string | null; reason: string | null }
interface Driver { driver_id: string; full_name: string; role: string; date_of_birth: string | null; licence_number: string | null; licence_class: string | null; licence_expiry: string | null; verified_on: string | null; licence_read?: Read | null; licence_checks?: Check[] }
interface Data { booking_id: string; pickup_at: string; return_at: string; renter_name: string | null; vehicle_name: string | null; readiness: { all_drivers_verified?: boolean }; drivers: Driver[]; uploads: Upload[]; face_only?: boolean; primary_swap?: Swap | null }

const KIND: Record<string, string> = { licence_front: 'Licence, front', licence_back: 'Licence, back', selfie: 'Selfie with the licence' };
const CHECKS = ['Each flagged line below: fix it or reject with the reason', 'No sign of alteration; the photo is of the driver', 'The selfie’s face matches the licence photo'];
const fmtDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));
const day = (iso: string | null | undefined) => (iso ? fmtDay(iso) : '');
const kindOf = (k: string) => KIND[k] ?? k.replace(/_/g, ' ');
const others = (ups: Upload[], drivers: Driver[]) => { const known = new Set(drivers.map((d) => d.driver_id)); return ups.filter((u) => !u.driver_id || !known.has(u.driver_id)); };

/** features/licence/LicenceChecks.tsx: what the reader read, then each check as pass or flag. */
function LicenceChecks({ read, checks }: { read?: Read | null; checks?: Check[] }) {
  if (!checks?.length || checks.every((c) => c.ok === null)) return read && Object.keys(read).length ? null : <Text style={type.small} testID="licence-checks-none">Not read yet.</Text>;
  return (
    <View testID="licence-checks" style={{ gap: space.xs, marginVertical: space.xs }}>
      {read && (read.full_name || read.issuer) ? <Small>Read from the {read.source === 'barcode' ? 'back’s barcode' : 'photo'}: {[read.full_name, read.date_of_birth && `born ${read.date_of_birth}`, read.licence_number,
        read.licence_class && `class ${read.licence_class}`, read.expires_on && `expires ${read.expires_on}`, read.issuer].filter(Boolean).join(' · ')}</Small> : null}
      {checks.filter((c) => c.ok !== null || c.key === 'province').map((c) => (
        <View key={c.key} testID={`licence-check-${c.key}`} style={{ flexDirection: 'row', gap: space.xs, alignItems: 'flex-start' }}>
          <Badge label={c.ok === null ? 'Not checked' : c.ok ? 'Pass' : 'Flag'} tone={c.ok === false ? 'red' : 'muted'} />
          <Text style={[type.small, { flex: 1, color: color.ink }]}>{c.label}{c.detail ? `: ${c.detail}` : ''}</Text>
        </View>))}
    </View>
  );
}

const SWAP: Record<Swap['state'], string> = { needed: 'Primary driver: Ontario licence needed. Pickup is blocked until it is met.', resolved: 'Met: the main driver holds an Ontario licence.',
  undone: 'Undone by an Admin: the first main driver is back.', overridden: 'Let go for this booking (staff or an Admin)' };
/** PrimarySwapPanel with canDecide false: who was moved and why. */
function SwapNote({ swap }: { swap: Swap }) {
  return (
    <View testID="primary-swap"><Notice tone={swap.state === 'needed' ? 'warn' : 'info'} title={`Main driver${swap.state === 'needed' ? ': Ontario licence needed' : ''}`}>
      <Text style={type.body}>{swap.from_name ?? 'The main driver'}{'’'}s licence is from {swap.issuer ?? 'outside Ontario'}: moved to additional driver.{swap.to_name ? ` New main driver: ${swap.to_name}.` : ' No new main driver yet.'}</Text>
      <Text style={type.body}>{SWAP[swap.state]}{swap.state === 'overridden' && swap.reason ? `: ${swap.reason}` : ''}</Text>
    </Notice></View>
  );
}

/** features/docs-view/DocView.tsx: View asks for a one-minute private link (logged) and shows the image, or a link for a PDF. */
function DocView({ upload, label, purgedAt, testId }: { upload: string; label: string; purgedAt?: string | null; testId: string }) {
  const { fn } = useField();
  const [shown, setShown] = useState<{ url: string; pdf: boolean } | null>(null);
  const [removed, setRemoved] = useState<string | null>(purgedAt ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (removed) return <Text style={type.small} testID={`${testId}-removed`}>Removed on {fmtDay(removed)}</Text>;
  const open = async () => {
    setErr(null); setPending(true);
    const r = await fn<{ url?: string | null; mime_type?: string | null; removed_on?: string | null }>('docView', { upload, call: 'field_read' });
    setPending(false);
    if (!r.ok) { setErr(failed(r)); return; }
    if (r.data.removed_on) { setRemoved(r.data.removed_on); return; }
    if (r.data.url) setShown({ url: r.data.url, pdf: r.data.mime_type === 'application/pdf' });
  };
  return (
    <View testID={testId}>
      {!shown ? <Button label={pending ? 'Opening' : 'View'} variant="outline" busy={pending} onPress={() => void open()} testID={`${testId}-open`} style={s.small} /> : null}
      {shown ? (shown.pdf ? <Button label="Open the PDF (link valid one minute)" variant="outline" onPress={() => void WebBrowser.openBrowserAsync(shown.url)} testID={`${testId}-link`} />
        : <Image source={{ uri: shown.url }} style={s.img} contentFit="contain" cachePolicy="none" accessibilityLabel={label} testID={`${testId}-img`} />) : null}
      {shown ? <Button label="Hide" variant="ghost" onPress={() => setShown(null)} style={s.small} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}

function Reject({ kind, pending, onReject }: { kind: string; pending: boolean; onReject: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={s.summary} testID={`licence-${kind}-reject-open`}>
        <Text style={[type.button, { color: color.ink }]}>{open ? '▾' : '▸'} Reject this one</Text>
      </Pressable>
      {open ? <Appear>
        <Field label="The reason the renter sees" value={reason} onChangeText={setReason} placeholder="Photo unreadable, expired, name does not match" testID={`licence-${kind}-reason`} />
        <Button label="Reject" variant="outline" disabled={pending || reason.trim().length < 5} onPress={() => onReject(reason.trim())} testID={`licence-${kind}-reject`} />
        {reason.trim().length < 5 ? <Small>Write the reason first (5 characters or more)</Small> : null}
      </Appear> : null}
    </View>
  );
}

function Shot({ u, pending, reject }: { u: Upload; pending: boolean; reject: (reason: string) => void }) {
  return (
    <View testID={`licence-doc-${u.kind}`} style={s.doc}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', marginBottom: space.xs }}>
        <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{kindOf(u.kind)}</Text>
        <Badge label={u.status === 'submitted' ? 'Waiting' : u.status === 'approved' ? 'Approved' : 'Rejected'} tone={u.status === 'approved' ? 'ok' : u.status === 'rejected' ? 'red' : 'muted'} />
      </View>
      {u.status === 'submitted' && u.url ? (u.mime_type === 'application/pdf'
        ? <Button label="Open the PDF (link valid one minute)" variant="outline" onPress={() => void WebBrowser.openBrowserAsync(u.url!)} />
        : <Image source={{ uri: u.url }} style={s.img} contentFit="contain" cachePolicy="none" accessibilityLabel={kindOf(u.kind)} />) : null}
      {u.status !== 'submitted' || u.purged_at ? <DocView upload={u.id} label={kindOf(u.kind)} purgedAt={u.purged_at} testId={`licence-${u.kind}-view`} /> : null}
      {u.status === 'rejected' && u.reject_reason ? <Small>Rejected: {u.reject_reason}</Small> : null}
      {(u.status === 'submitted' || u.by_site) && !u.purged_at ? <Reject kind={u.kind} pending={pending} onReject={reject} /> : null}
    </View>
  );
}

export const LicenceReview: ClientComp<{ job: string; waiting: number; label?: string }> = ({ p: { job, waiting, label = 'Review the licence' }, ctx }) => <Review job={job} waiting={waiting} label={label} ctx={ctx} />;

function Review({ job, waiting, label, ctx }: { job: string; waiting: number; label: string; ctx: ClientCtx }) {
  const { act, fn } = useField();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [acted, setActed] = useState(false);
  const reload = async () => { const r = await fn<Data>('licenceLoad', { job }); if (r.ok) setD(r.data); else setMsg({ ok: false, text: failed(r) }); };
  const toggle = async () => {
    // the page is read again when the panel closes (a reload while it is open would take this message away)
    if (open) { setOpen(false); if (acted) { setActed(false); ctx.reload(); } return; }
    setOpen(true); setD(null); setMsg(null);
    setPending(true); await reload(); setPending(false);
  };
  const reject = async (upload: string, kind: string, reason: string) => {
    setMsg(null); setPending(true);
    const r = await act('licence_reject', { job, upload, reason });
    if (!r.ok) { setPending(false); setMsg({ ok: false, text: failed(r) }); return; }
    await reload(); setPending(false); setActed(true);
    setMsg({ ok: true, text: `${KIND[kind] ?? 'Image'} rejected. The renter is told why and sends a new one.` });
  };
  // REQ-1291: "Not sure" approves nothing and tells an Admin at once
  const unsure = async () => {
    setMsg(null); setPending(true);
    const r = await act('licence_approve_all', { job, face: 'unsure' });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: 'The office was told and will call you. Keep the keys until then.' } : { ok: false, text: failed(r, 'No connection. Nothing was sent: call the office.') });
  };
  const approveAll = async () => {
    setMsg(null); setPending(true);
    const r = await act<{ approved: number; refused: Array<{ item: string; message: string }> }>('licence_approve_all', { job });
    if (!r.ok) { setPending(false); setMsg({ ok: false, text: failed(r, NO_SIGNAL) }); return; }
    await reload(); setPending(false); setActed(true);
    const n = r.data.approved;
    setMsg(r.data.refused.length
      ? { ok: false, text: `${n} approved. Not approved: ${r.data.refused.map((x) => `${x.item} (${x.message.replace(/^.*?ERROR:\s*/, '')})`).join('; ')}.` }
      : { ok: true, text: `${n} approved.` });
  };
  const left = d ? d.uploads.filter((u) => u.status === 'submitted').length : waiting;
  const rest = d ? others(d.uploads, d.drivers) : [];
  return (
    <View testID="licence-review" style={{ marginBottom: space.sm }}>
      <Button label={open ? 'Close' : label} variant={open ? 'outline' : 'primary'} onPress={() => void toggle()} testID="licence-review-open" />
      {open ? (
        <Appear style={s.panel}>
          <View testID="licence-review-panel" accessibilityLabel="Licence review">
            {!d && !msg ? <Busy label="Loading" rows={2} /> : null}
            {d ? <>
              <Text style={[type.small, { color: color.ink, marginBottom: space.sm }]}>{d.renter_name}, {d.vehicle_name}. Pickup {day(d.pickup_at)}, return {day(d.return_at)}. Identity {d.readiness.all_drivers_verified ? 'verified' : 'not verified yet'}.</Text>
              {left <= 0 ? <View testID="licence-review-done"><Notice tone="ok">Nothing waiting for review.</Notice></View> : (
                <View testID="licence-review-checks">
                  <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.xs }]}>{d.face_only ? 'The licence is checked. Is this the same person?' : 'Look at each image, then approve them together'}</Text>
                  {d.face_only ? <Small>Compare the person in front of you with the licence photo and the selfie.</Small> : CHECKS.map((c) => <Small key={c}>{'•'} {c}</Small>)}
                  <Button label={pending ? 'Working' : d.face_only ? 'Yes, same person' : `Approve all (${left})`} busy={pending} onPress={() => void approveAll()} testID="licence-approve-all" style={{ marginTop: space.sm }} />
                  <Button label="Not the same, or not sure" variant="outline" disabled={pending} onPress={() => void unsure()} testID="licence-face-unsure" />
                  {d.face_only ? null : <Small>One wrong? Reject that one first, with the reason.</Small>}
                </View>)}
            </> : null}
            {msg ? <View testID="licence-review-msg"><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></View> : null}
            {d?.primary_swap ? <SwapNote swap={d.primary_swap} /> : null}
            {d?.drivers.map((dr) => {
              const ups = d.uploads.filter((u) => u.driver_id === dr.driver_id);
              return (
                <View key={dr.driver_id} accessibilityLabel={dr.full_name} style={s.driver}>
                  <Text style={type.body}><Text style={{ fontFamily: font.semi, color: color.ink }}>{dr.full_name}</Text> <Text style={type.small}>{dr.role.replace(/_/g, ' ')}{dr.verified_on ? ', verified' : ''}</Text></Text>
                  <Small>Born {dr.date_of_birth ?? 'not given'} · licence {dr.licence_number ?? 'not given'} {dr.licence_class ?? ''} · expires {dr.licence_expiry ?? 'not given'}</Small>
                  <LicenceChecks read={dr.licence_read} checks={dr.licence_checks} />
                  {ups.length ? ups.map((u) => <Shot key={u.id} u={u} pending={pending} reject={(reason) => void reject(u.id, u.kind, reason)} />) : <Small>Nothing uploaded for this driver.</Small>}
                </View>);
            })}
            {rest.length > 0 ? (
              <View testID="licence-review-other" accessibilityLabel="Other documents" style={s.driver}>
                <Text style={type.body}><Text style={{ fontFamily: font.semi, color: color.ink }}>Other documents</Text> <Text style={type.small}>not tied to a driver on this booking; counted in Approve all</Text></Text>
                {rest.map((u) => <Shot key={u.id} u={u} pending={pending} reject={(reason) => void reject(u.id, u.kind, reason)} />)}
              </View>) : null}
          </View>
        </Appear>) : null}
    </View>
  );
}

const s = StyleSheet.create({
  panel: { borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md },
  driver: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.md, marginTop: space.md, gap: space.xs },
  doc: { marginTop: space.sm },
  img: { width: '100%', aspectRatio: 1.4, borderRadius: radius.sm, backgroundColor: color.field, marginVertical: space.xs },
  summary: { minHeight: TOUCH, justifyContent: 'center' },
  small: { alignSelf: 'flex-start', minHeight: TOUCH, marginBottom: 0 }
});
