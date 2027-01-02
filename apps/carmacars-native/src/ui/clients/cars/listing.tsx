import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Badge, Busy, Button, Check, Field, Notice, Row, Wrap } from '@/ui/kit';
import { CarCopyView, type CarCopyData } from './vehicle';
import { StudioSet } from './StudioSet';
import { ListingCover } from './Cover';
import { ExtraOrder } from './ExtraOrder';
import { MarketingPhotos } from '../marketing/Marketing';
import { MissingAngles } from '../marketing/MissingAngle';
import { ShortVideo } from '../marketing/ShortVideo';
import { SocialPictures } from '../marketing/SocialPictures';
import { isExtra } from '@/shared';
import type { ClientComp, ClientCtx } from '../types';
import { useCarList } from '../common/car-filter';
import { Line, Msg, Section, Select, pickPhotos, useCall, usePhotoUrls, useRun, wire, type Picked, type Res } from './parts';
import { Icon } from '@/ui/icons';
import { CutoutEditor, PlateCarry, PlateEditor, ShowroomCarry, type PlatePhoto } from './PhotoTools';

// Listings (REQ-842): the native counterparts of web/src/features/listing/* and admin/ListingReview.tsx. Same words, same
// steps, same server calls (cars.* in fns-cars.ts run the website's own actions and routes).

// ---------------------------------------------------------------- ListingProgress.tsx
export interface Progress {
  intake_id: string; state: string; reason: string | null; decode_failed: boolean; draft_failed: boolean;
  total: number; done: number; running: number; waiting: number; failed: number; retrying: number; flagged_photos: number;
  cost_microusd: number; neurons: number; steps: Record<string, { total: number; done: number; failed: number }>;
  problems: Array<{ job_id: string; kind: string; status: string; attempts: number; max_attempts: number; error: string | null; next_attempt_at: string | null; shot: string | null }>;
}
export interface Steps {
  intake_id: string; current: 1 | 2 | 3 | 4; live: boolean; slug: string | null; state: string;
  steps: Array<{ n: 1 | 2 | 3 | 4; key: 'photos' | 'plates' | 'review' | 'live'; title: string; done: boolean; need: string }>;
}
const STEP: Record<string, string> = { decode_vin: 'Reading the VIN', draft_copy: 'Writing the copy', process_photo: 'Editing a photo', resize: 'Photo sizes', publish: 'Publishing' };
const busyP = (p: Progress) => p.running + p.waiting > 0 && !['needs_review', 'published', 'cancelled', 'failed'].includes(p.state);
function stepAction(s: Steps['steps'][number], o: { live: boolean; slug: string | null; canReview: boolean; hasCapture: boolean }): { label: string; href: string } | null {
  switch (s.key) {
    case 'photos': return o.hasCapture ? { label: s.done ? 'Change photos' : 'Add photos', href: '#lc-h' } : null;
    case 'plates': return o.canReview ? { label: 'Cover plates', href: '#lr-ph' } : null;
    case 'review': return o.canReview ? { label: s.done ? 'See the review' : 'Review', href: '#lr-chk' } : null;
    case 'live': return o.live && o.slug ? { label: 'See it on the site', href: `/cars/${o.slug}` } : o.canReview ? { label: 'Publish', href: '#lr-chk' } : null;
  }
}
/** A link of the page: a part of the same page by its hash, or another page. */
const go = (ctx: ClientCtx, href: string) => ctx.open(href.startsWith('#') ? `${ctx.path.split('#')[0]}${href}` : href);

function Tick() {
  return <Svg viewBox="0 0 16 16" width={14} height={14}><Path d="M3 8.5l3 3 7-7" fill="none" stroke={color.white} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
function Bar({ pct, small }: { pct: number; small?: boolean }) {
  return <View style={[s.bar, small && { height: 6 }]} accessibilityElementsHidden><View style={[s.barFill, { width: `${Math.max(0, Math.min(100, pct))}%` }]} /></View>;
}

export const ListingSteps: ClientComp<{ initial: Steps; progress?: Progress | null; refresh?: string[]; canReview?: boolean; hasCapture?: boolean }> = ({ p: props, ctx }) => {
  const { initial, progress, refresh = [], canReview = false, hasCapture = true } = props;
  const { fn } = useCall();
  const [st, setSt] = useState(initial);
  const [p, setP] = useState(progress ?? null);
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  useEffect(() => {
    if (!p || !busyP(p)) return;
    const t = setTimeout(async () => {
      const [r, s2] = await Promise.all([fn<Record<string, Progress>>('listingProgress', { intakes: [p.intake_id] }), fn<Steps>('listingSteps', { intake: p.intake_id })]);
      const next = r.ok ? r.data[p.intake_id] : undefined;
      if (s2.ok) setSt(s2.data);
      if (next) { setP(next); if (next.state !== p.state || next.done !== p.done) ctx.reload(); }
    }, 4000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p]);
  const retry = (job: string) => run(async () => {
    const r = await fn('listingRetryJob', { job, refresh });
    setMsg(r.ok ? { ok: true, text: 'Queued again. It runs within a minute.' } : { ok: false, text: r.message });
    const again = await fn<Record<string, Progress>>('listingProgress', { intakes: [st.intake_id] });
    if (again.ok && again.data[st.intake_id]) setP(again.data[st.intake_id]!);
    ctx.reload();
  });
  const working = p && busyP(p);
  return (
    <Section title="Steps to go live" testID="listing-steps">
      {st.steps.map((x) => {
        const now = !st.live && x.n === st.current;
        const a = stepAction(x, { live: st.live, slug: st.slug, canReview, hasCapture });
        return (
          <View key={x.key} style={s.step} accessibilityLabel={`${x.n}. ${x.title}${x.done ? ' (done)' : ''}`}>
            <View style={[s.n, x.done && { backgroundColor: color.ok, borderColor: color.ok }, now && { borderColor: color.red }]}>
              {x.done ? <Tick /> : <Text style={[type.label, { color: now ? color.red : color.ink }]}>{x.n}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[type.label, { fontSize: 15 }]}>{x.title}</Text>
              <Line muted>{x.need}</Line>
              {a ? <Button label={a.label} variant={now || (x.key === 'live' && st.live) ? 'primary' : 'outline'} onPress={() => go(ctx, a.href)} testID={`step-${x.key}`} /> : null}
            </View>
          </View>);
      })}
      {working ? <Line muted>Working on it: {p!.done} of {p!.total} done. This page updates by itself.</Line> : null}
      {p && (p.decode_failed || p.draft_failed || p.flagged_photos > 0) ? <View>
        {p.decode_failed ? <Line>{'•'} The VIN could not be read automatically: enter the details from the ownership permit.</Line> : null}
        {p.draft_failed ? <Line>{'•'} The copy draft failed: retry it, or write the copy in the review.</Line> : null}
        {p.flagged_photos > 0 ? <Line>{'•'} {p.flagged_photos} photo{p.flagged_photos > 1 ? 's' : ''} kept as taken or flagged: check them before approving.</Line> : null}
      </View> : null}
      {p && p.problems.length > 0 ? p.problems.map((x) => (
        <View key={x.job_id} style={s.problem}>
          <Text style={type.body}><Text style={{ fontFamily: font.semi }}>{STEP[x.kind] ?? x.kind}{x.shot ? `: ${x.shot}` : ''}</Text> · {x.status === 'failed' ? 'stopped' : `trying again (attempt ${x.attempts} of ${x.max_attempts})`}</Text>
          {x.error ? <Line muted>{x.error}</Line> : null}
          <Button label={x.status === 'failed' ? 'Retry' : 'Retry now'} variant="outline" disabled={pending} onPress={() => retry(x.job_id)} testID="listing-retry" />
        </View>)) : null}
      <Msg r={msg} />
    </Section>
  );
};

export const ProgressCell: ClientComp<{ p: Progress | undefined }> = ({ p: { p } }) => {
  if (!p || !p.total) return <Text style={[type.small]}>No steps yet</Text>;
  const pct = Math.round((p.done / p.total) * 100);
  return (
    <View accessibilityLabel={`${p.done} of ${p.total} steps done`} style={{ gap: 4, minWidth: 120 }}>
      <Bar pct={pct} small />
      <Text style={type.small}>{p.done}/{p.total}{p.failed ? <Text style={{ color: color.red, fontFamily: font.semi }}> · {p.failed} failed</Text> : p.retrying ? ` · ${p.retrying} retrying` : ''}</Text>
    </View>
  );
};

// ---------------------------------------------------------------- PhotosNeeded.tsx
type NeedRow = { vehicle_id: string; name: string; fleet_number: string | null; status: string; listing_status: string | null; handover_at: string | null;
  handover_shots: number; handover_required: number; intake: { id: string; state: string } | null };
function UseHandoverPhotos({ vehicleId, shots, required, ctx }: { vehicleId: string; shots: number; required: number; ctx: ClientCtx }) {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [msg, setMsg] = useState<Res>(null);
  return (
    <View style={{ maxWidth: '100%' }}>
      <Button variant="outline" busy={pending} label={pending ? 'Copying' : `Use the handover photos (${shots}${required ? `, ${required} required` : ''})`} testID={`use-handover-${vehicleId}`} onPress={() => run(async () => {
        setMsg(null);
        const r = await fn<{ copied: number; missing: string[]; submitted: boolean }>('listingFromHandover', { vehicle: vehicleId, refresh: ['/admin/listings'] });
        if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
        setMsg({ ok: true, text: r.data.submitted ? `${r.data.copied} photos added and sent to the studio editor; the listing waits for review.`
          : `${r.data.copied} photos added. Still needed: ${r.data.missing.join(', ') || 'none'}.` });
        ctx.reload();
      })} />
      {msg ? <Text accessibilityLiveRegion="polite" style={[type.small, !msg.ok && { color: color.red }]}>{msg.text}</Text> : null}
    </View>
  );
}
export const NeedCell: ClientComp<{ r: NeedRow }> = ({ p: { r }, ctx }) => {
  if (r.handover_shots > 0) return <UseHandoverPhotos vehicleId={r.vehicle_id} shots={r.handover_shots} required={r.handover_required} ctx={ctx} />;
  if (r.intake) return <Button variant="outline" label={`Open the listing (${r.intake.state.replace(/_/g, ' ')})`} onPress={() => ctx.open(`/admin/listings/${r.intake!.id}`)} />;
  return <Text style={type.small}>No handover photos yet: take them at the next handover, or Start a listing.</Text>;
};

// ---------------------------------------------------------------- Showroom.tsx
const madeAgain = (n: number) => `${n} outside photo${n === 1 ? ' is' : 's are'} being made in the showroom. When ready, check the plates where asked: a car that stayed where it was keeps its plate cover, put back by itself while the listings page is open.`;
function geminiDone(queued: number, resorting: number): string {
  const parts: string[] = [];
  if (queued) parts.push(`${queued} outside photo${queued === 1 ? ' is' : 's are'} being made again with Gemini`);
  if (resorting) parts.push(`${resorting} detail photo${resorting === 1 ? ' is' : 's are'} being checked: an outside view among them is moved to the outside photos and made in the showroom`);
  if (!parts.length) return 'Every photo of this car is already made to the current photo standard, or is being made now.';
  return `${parts.join('. ')}. Check the plates when asked.`;
}
/** A press that asks first: the question, Yes and Cancel (the website's inline confirm). */
function Confirm({ ask, yes, label, onYes, disabled, testID, primary }: { ask: string; yes: string; label: string; onYes: () => void; disabled?: boolean; testID: string; primary?: boolean }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <Button label={label} variant={primary ? 'primary' : 'outline'} disabled={disabled} onPress={() => setSure(true)} testID={testID} />;
  return (
    <Appear>
      <Line>{ask}</Line>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={yes} disabled={disabled} onPress={() => { setSure(false); onYes(); }} testID={`${testID}-yes`} />
        <Button label="Cancel" variant="ghost" onPress={() => setSure(false)} />
      </Row>
    </Appear>
  );
}
function ShowroomCar({ vehicle, studio, ctx }: { vehicle: string; studio: number; ctx: ClientCtx }) {
  const { fn } = useCall();
  const [res, setRes] = useState<Res>(null);
  const { pending, run } = useRun();
  if (!studio && !res) return null;
  return (
    <View testID="showroom-car">
      <Line muted>{studio} outside photo{studio === 1 ? ' is' : 's are'} on the black studio.</Line>
      <Confirm label="Apply showroom to this car" yes="Yes, apply" disabled={pending || !studio} testID="showroom-apply"
        ask="Put this car's outside photos in the dark CarmaCars showroom? The versions before are kept."
        onYes={() => run(async () => {
          const r = await fn<{ queued: number }>('staffDo', { action: 'photo_showroom', p: { action: 'apply', vehicle } });
          setRes(r.ok ? { ok: true, text: r.data.queued ? madeAgain(r.data.queued) : 'Every outside photo is already in the showroom.' } : { ok: false, text: r.message });
          if (r.ok) ctx.reload();
        })} />
      {!studio ? <Line muted>Choose the studio first</Line> : null}
      <Msg r={res} />
    </View>
  );
}
type Made = { provider?: string; model?: string | null; note?: string | null } | null;
function ShowroomPhoto({ photo, ctx }: { photo: { id: string; scene?: string | null; preset_version?: string | null; showroom?: Made }; ctx: ClientCtx }) {
  const { fn } = useCall();
  const [res, setRes] = useState<Res>(null);
  const { pending, run } = useRun();
  if (photo.scene !== 'showroom') return null;
  const sr = photo.showroom;
  const act = (action: 'redo' | 'undo') => run(async () => {
    const r = await fn<{ queued: number; restored?: boolean; public?: boolean }>('staffDo', { action: 'photo_showroom', p: { action, photo: photo.id } });
    setRes(r.ok ? { ok: true, text: action === 'redo' ? 'Being made again in the showroom.' : r.data.restored ? `Back to the version before the showroom${r.data.public ? ', on the site again' : ''}.` : 'Being made again on the black studio.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  });
  return (
    <View testID={`showroom-${photo.id}`}>
      <Badge tone="muted" label={photo.preset_version?.startsWith('studio_showroom') ? (sr?.provider === 'ai' ? 'Showroom (photographed look)' : 'Showroom') : 'Showroom (being made)'} />
      {sr?.note ? <Line muted>{sr.note}</Line> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Redo" variant="outline" disabled={pending} onPress={() => act('redo')} testID={`showroom-redo-${photo.id}`} />
        <Button label="Back to the original" variant="outline" disabled={pending} onPress={() => act('undo')} testID={`showroom-undo-${photo.id}`} />
      </Row>
      <Msg r={res} />
    </View>
  );
}
export const GeminiRedoCar: ClientComp<{ vehicle: string }> = ({ p: { vehicle }, ctx }) => (
  <View testID="gemini-redo-car"><Button variant="outline" label="Make the photos in the Gemini studio" onPress={() => ctx.open(`/admin/gemini-studio?vehicle=${vehicle}`)} testID="gemini-redo" /></View>
);
function GeminiAll({ ctx }: { ctx: ClientCtx }) {
  const { fn } = useCall();
  const [res, setRes] = useState<Res>(null);
  const { pending, run } = useRun();
  return (
    <>
      <Confirm label="Redo every car with Gemini" yes="Yes, every car" disabled={pending} testID="gemini-all"
        ask="Make every car's outside photos again to the current photo standard? The versions before are kept."
        onYes={() => run(async () => {
          const r = await fn<{ queued: number; resorting: number; sharpened: number; waiting: number }>('staffDo', { action: 'photo_showroom', p: { action: 'gemini', all: true } });
          setRes(r.ok ? { ok: true, text: `${geminiDone(r.data.queued, r.data.resorting)}${r.data.sharpened ? ` ${r.data.sharpened} blurred inside photo${r.data.sharpened === 1 ? ' is' : 's are'} made again sharp.` : ''}${r.data.waiting > 0 ? ` ${r.data.waiting} more follow by themselves within Gemini's daily allowance.` : ''}` } : { ok: false, text: r.message });
          if (r.ok) ctx.reload();
        })} />
      <Msg r={res} />
    </>
  );
}
export const ShowroomAll: ClientComp = ({ ctx }) => {
  const { fn } = useCall();
  const [res, setRes] = useState<Res>(null);
  const { pending, run } = useRun();
  return (
    <View testID="showroom-all">
      <Line>New outside photos go in the dark CarmaCars showroom by themselves.</Line>
      <Confirm label="Apply showroom to every car" yes="Yes, every car" disabled={pending} testID="showroom-all-apply"
        ask="Make every car's outside photos again in the showroom? A photo whose car moves is off the site until its plate is checked again."
        onYes={() => run(async () => {
          const r = await fn<{ queued: number }>('staffDo', { action: 'photo_showroom', p: { action: 'apply', all: true } });
          setRes(r.ok ? { ok: true, text: r.data.queued ? madeAgain(r.data.queued) : 'Every car is already in the showroom.' } : { ok: false, text: r.message });
          if (r.ok) ctx.reload();
        })} />
      <Msg r={res} />
      <GeminiAll ctx={ctx} />
      <ShowroomCarry ctx={ctx} />
    </View>
  );
};

// ---------------------------------------------------------------- PhotoStandard.tsx (and StudioGrid.tsx)
type R48Car = { angles: number; done: number; flagged: number; queued: number; handover_refs: boolean; last_run: string | null };
type R45Car = { id: string; name: string; fleet_number: string | null; total: number; at_standard: number; generated: number; flagged: number; queued: number;
  missing: number; last_run: string | null; primary: string; done: boolean; r48?: R48Car; r48_done?: boolean };
type R48Fleet = { cars: number; views: number; done: number; flagged: number; left: number; per_day: number; days: number; studio_covers: number };
type R48Cost = { calls: number; passed: number; spend_microusd: number; max_per_pass: number; daily_tries: number; paused_at: string | null; why: string | null };
type R45Fleet = { spec: string; auto: boolean; daily: number; reserve: number; left_today: number; waiting: number; cars: R45Car[]; r48_spec?: string; r48_auto?: boolean; plates?: number;
  r48_fleet?: R48Fleet; scene?: string; r48_cost?: R48Cost; cf_redo?: { on: boolean; left: number; queued: number; flagged: number } };
type RenderBackfill = { cars: number; done: number; renders_live: number; flagged: number; waiting: number; left_today: number; asked_at: string | null };
function costLine(c: R48Cost | undefined): string {
  if (!c) return '';
  const usd = (c.spend_microusd / 1_000_000).toFixed(2);
  const per = c.passed ? (c.calls / c.passed).toFixed(1) : null;
  return `Last 24 hours: ${c.calls} Gemini image call${c.calls === 1 ? '' : 's'} (${usd} USD), ${c.passed} view${c.passed === 1 ? '' : 's'} passed${per ? `, ${per} calls a view` : ''}. At most ${c.daily_tries} calls a view a day; the studio pauses above ${c.max_per_pass} calls a passed view.`;
}
function cfLine(c: NonNullable<R45Fleet['cf_redo']>): string {
  if (!c.left) return 'Old automatic edits: none left. Every photo is made from its original.';
  return `Old automatic edits: ${c.left} photo${c.left === 1 ? '' : 's'} left to make again from the original${c.queued ? `, ${c.queued} being made` : ''}${c.flagged ? `, ${c.flagged} refused three times (off the site)` : ''}.${c.on ? ' A few go every 10 minutes within the daily limit.' : ' Paused: switch on "listing photo cf redo" in Program settings, Listings.'}`;
}
function progressLine(f: R48Fleet | undefined): string {
  if (!f) return '';
  const pct = f.views ? Math.round((f.done / f.views) * 100) : 0;
  return `Studio set: ${f.done} of ${f.views} views made (${pct}%), ${f.studio_covers} of ${f.cars} cars with their studio cover.${f.left ? ` About ${f.days} day${f.days === 1 ? '' : 's'} left at ${f.per_day} Gemini images a day.` : ' Every view is made.'}${f.flagged ? ` ${f.flagged} refused three times.` : ''}`;
}
function r48Line(f: Pick<R45Fleet, 'cars' | 'r48_spec'>): string {
  const cars = f.cars.filter((c) => c.r48);
  const done = cars.filter((c) => c.r48_done).length;
  const made = cars.reduce((a, c) => a + (c.r48?.done ?? 0), 0), all = cars.reduce((a, c) => a + (c.r48?.angles ?? 9), 0);
  const flagged = cars.reduce((a, c) => a + (c.r48?.flagged ?? 0), 0);
  return `Generated set ${f.r48_spec ?? 'r48.2'}: ${done} of ${cars.length} car${cars.length === 1 ? '' : 's'} complete, ${made} of ${all} views made${flagged ? `, ${flagged} flagged (the real photo shows)` : ''}.`;
}
const r48Cell = (r: R48Car | undefined) => (r ? `${r.done} / ${r.angles}${r.queued ? ` (${r.queued} being made)` : ''}${r.flagged ? `, ${r.flagged} flagged` : ''}` : '0 / 9');
function fleetLine(f: Pick<R45Fleet, 'cars' | 'waiting' | 'left_today' | 'spec'>): string {
  const done = f.cars.filter((c) => c.done).length;
  const photos = f.cars.reduce((a, c) => a + c.at_standard, 0), total = f.cars.reduce((a, c) => a + c.total, 0);
  return `${done} of ${f.cars.length} car${f.cars.length === 1 ? '' : 's'} at ${f.spec}, ${photos} of ${total} photos. ${f.waiting} waiting for Gemini, ${f.left_today} Gemini calls left today.`;
}
const whenShort = (v: string | null) => (v ? new Date(v).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never');
const backfillLine = (b: RenderBackfill | null) => (!b || !b.cars ? 'Not started. New cars get their renders by themselves.'
  : `${b.done} of ${b.cars} car${b.cars === 1 ? '' : 's'} done, ${b.renders_live} render${b.renders_live === 1 ? '' : 's'} live${b.flagged ? `, ${b.flagged} refused` : ''}. ${b.waiting} waiting, ${b.left_today} image calls left today.`);

export const PhotoStandard: ClientComp = () => {
  const { fn } = useCall();
  const [f, setF] = useState<R45Fleet | null>(null);
  const list = useCarList(useMemo(() => (f?.cars ?? []).map((c) => ({ ...c, vehicle_id: c.id })), [f])); // REQ-1356: also filters the studio grid below
  const [bf, setBf] = useState<RenderBackfill | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { pending, run } = useRun();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let gone = false;
    const load = async () => {
      const [r, b] = await Promise.all([fn<R45Fleet>('staffRead', { what: 'photo_r45_fleet' }), fn<RenderBackfill>('staffRead', { what: 'photo_render_backfill' })]);
      if (gone) return; if (r.ok) { setF(r.data); setErr(null); } else setErr(r.message); if (b.ok) setBf(b.data);
    };
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => { gone = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);
  const redo = (p: Record<string, unknown>, done: (d: Record<string, number>) => string) => run(async () => {
    const r = await fn<Record<string, number>>('staffDo', { action: 'photo_r45_redo', p });
    setNote(r.ok ? done(r.data) : r.message); if (r.ok) setTick((n) => n + 1);
  });
  if (err) return <Notice tone="bad">{err}</Notice>;
  if (!f) return <Busy label="Loading the photo standard" rows={3} />;
  const backfill = () => run(async () => {
    const r = await fn<{ cars: number; first_run: string }>('staffDo', { action: 'photo_render_backfill' });
    setNote(r.ok ? `Saved. ${r.data.cars} published car${r.data.cars === 1 ? '' : 's'} will be rendered, the side profile first. ${r.data.first_run}.` : r.message); if (r.ok) setTick((n) => n + 1);
  });
  return (
    <View testID="photo-standard">
      <Line>Every car gets nine standard views, then its real outside photos on the same room, then inside and detail photos (up to 30 a car). Gemini makes each view and the site checks it. {f.r48_auto ? 'Runs by itself every 5 minutes, the cover of every car first.' : 'The automatic run is off in Program settings.'}</Line>
      {f.r48_cost?.paused_at ? <Notice tone="bad">{`Paused by the cost guard: ${f.r48_cost.why}. It starts again 24 hours after the pause, or when an Admin clears the pause in Program settings.`}</Notice> : null}
      {f.r48_cost ? <Line>{costLine(f.r48_cost)}</Line> : null}
      {f.r48_fleet ? <Line bold>{progressLine(f.r48_fleet)}</Line> : null}
      {f.r48_fleet ? <View accessibilityRole="progressbar" accessibilityLabel="Studio views made" accessibilityValue={{ min: 0, max: Math.max(1, f.r48_fleet.views), now: f.r48_fleet.done }} style={{ marginBottom: space.sm }}>
        <Bar pct={(100 * f.r48_fleet.done) / Math.max(1, f.r48_fleet.views)} /></View> : null}
      <Line>{r48Line(f)}</Line>
      <Line muted>{fleetLine(f)}</Line>
      {f.cf_redo ? <Line>{cfLine(f.cf_redo)}</Line> : null}
      <Confirm label="Redo every car" yes="Yes, every car" disabled={pending} testID="r45-all"
        ask="Generate every view of every car again, also those done already? The versions on the site stay until the new ones pass."
        onYes={() => redo({ all: true }, (d) => `${d.r48_waiting ?? 0} generated views and ${d.waiting ?? 0} photos will be made again, newest listed cars first. ${d.queued ?? 0} are queued now.`)} />
      <Line>Renders of every published car: {backfillLine(bf)}</Line>
      <Button label={pending ? 'Starting' : 'Render every published car'} busy={pending} onPress={backfill} testID="render-backfill" />
      {note ? <Notice tone="ok">{note}</Notice> : null}
      {list.bar}
      {list.rows.map((c) => (
        <View key={c.id} style={s.carRow} testID={`r45-car-${c.id}`}>
          <Text style={[type.label, { fontSize: 15 }]}>{c.name}{c.fleet_number ? ` (${c.fleet_number})` : ''}</Text>
          {c.primary === 'not_exterior' ? <Badge tone="red" label="Inside photo first" /> : null}
          <Line>Generated set: {r48Cell(c.r48)}{c.r48_done ? ' · Done' : ''}{c.r48?.handover_refs ? ' (from check-in photos)' : ''}</Line>
          <Line>At standard: {c.at_standard} / {c.total}{c.queued ? ` (${c.queued} being made)` : ''}{c.done ? ' · Done' : ''}</Line>
          <Line>AI angles: {c.generated}{c.missing ? ` (${c.missing} to make)` : ''}{c.flagged ? ` · Flagged: ${c.flagged}` : ''}</Line>
          <Line muted>Last run: {whenShort(c.last_run)}</Line>
          <Button label="Redo this car now" variant="outline" disabled={pending} testID={`r45-redo-${c.id}`}
            onPress={() => redo({ vehicle: c.id }, (d) => `${c.name}: ${d.r48 ?? 0} views generated again now, ${d.queued ?? 0} photos made again.`)} />
        </View>))}
      <StudioGrid only={list.chosen ? new Set(list.rows.map((c) => c.id)) : null} />
    </View>
  );
};

type GridView = { shot: string; path: string | null; live: boolean; state: string | null; tries: number | null;
  gate: { pass?: boolean; reasons?: string[] } | null; why: string | null; reasons: string[] | null };
type GridData = { spec: string; order: string[]; total: number; cars: Array<{ vehicle: string; name: string; fleet_number: string | null; live: number; views: GridView[] }> };
const VIEW_LABEL: Record<string, string> = { left: 'Side', front_left: 'Front 3/4', front: 'Front', rear_left: 'Rear 3/4', rear: 'Rear', dashboard: 'Dashboard', front_seats: 'Front seats', rear_seats: 'Rear seats', trunk: 'Trunk', wheel: 'Wheel' };
function viewWords(v: GridView): string {
  if (v.live) return 'Live';
  if (v.state === 'flagged') return `Flagged: ${(v.gate?.reasons?.length ? v.gate.reasons : v.reasons ?? []).join(', ').replace(/gate_|_/g, ' ').trim() || v.why || 'refused three times'}`;
  if (v.gate && v.gate.pass === false) return `Gate refused: ${(v.gate.reasons ?? []).join(', ').replace(/gate_|_/g, ' ').trim()}`;
  if (v.state === 'queued' || v.state === 'redo') return 'Being made';
  return v.path ? 'Not live' : 'Not made yet';
}
function StudioGrid({ only }: { /** the cars the filter keeps */ only: Set<string> | null }) {
  const { fn } = useCall();
  const [d, setD] = useState<GridData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const per = only ? 200 : 20; // a chosen filter looks through every car, not one page
  const [at, setAt] = useState({ per, page: 0 });
  const page = at.per === per ? at.page : 0;
  const setPage = (n: number) => setAt({ per, page: n });
  useEffect(() => {
    let on = true;
    void fn<GridData>('staffRead', { what: 'photo_r48_grid', p: { limit: per, offset: page * per } }).then((r) => { if (!on) return; if (r.ok) { setD(r.data); setErr(null); } else setErr(r.message); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, per]);
  const cars = (d?.cars ?? []).filter((c) => !only || only.has(c.vehicle));
  const urls = usePhotoUrls(cars.flatMap((c) => c.views.map((v) => v.path)));
  if (err) return <Notice tone="bad">{err}</Notice>;
  if (!d) return <Line muted>Loading the studio grid</Line>;
  const pages = Math.max(1, Math.ceil(d.total / per));
  return (
    <View testID="studio-grid" style={{ marginTop: space.lg }}>
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Studio grid</Text>
      <Line muted>Each car&apos;s nine views side by side (standard {d.spec}). Every row should look the same: the same room, floor, car size and angle in each column. Only views marked Live are on the site.</Line>
      {cars.map((c) => (
        <View key={c.vehicle} style={s.carRow} testID={`studio-grid-${c.vehicle}`}>
          <Text style={type.label}>{c.name}{c.fleet_number ? ` (${c.fleet_number})` : ''}</Text>
          <Line muted>{c.live} of {d.order.length} live</Line>
          <Wrap>{c.views.map((v) => (
            <View key={v.shot} style={{ width: '31%' }}>
              {v.path && urls[v.path] ? <Image source={{ uri: urls[v.path] }} style={s.thumb} contentFit="cover" accessibilityLabel={`${c.name}, ${VIEW_LABEL[v.shot] ?? v.shot}`} /> : <View style={[s.thumb, { backgroundColor: color.field }]} />}
              <Text style={[type.small, { fontSize: 11 }, v.live && { color: color.ink }]} numberOfLines={3}>{VIEW_LABEL[v.shot] ?? v.shot}: {viewWords(v)}</Text>
            </View>))}</Wrap>
        </View>))}
      {pages > 1 ? <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Previous" variant="outline" disabled={page === 0} onPress={() => setPage(page - 1)} />
        <Text style={type.small}>Page {page + 1} of {pages}</Text>
        <Button label="Next" variant="outline" disabled={page + 1 >= pages} onPress={() => setPage(page + 1)} />
      </Row> : null}
    </View>
  );
}

// ---------------------------------------------------------------- admin/ListingReview.tsx
type AutoPlate = { who?: string; decision?: 'covered' | 'not_visible' | 'unsure'; confidence?: number | null; model?: string | null; at?: string; path?: string | null; undone?: boolean };
type Photo = { id: string; vehicle_id: string; shot_type: string; shot_label: string | null; processed_path: string | null; original_path: string | null; original_url?: string | null; status: string; is_cover: boolean; alt_text: string | null;
  plate_status: 'unchecked' | 'covered' | 'not_visible'; enhance?: Record<string, unknown> | null; enhance_off?: boolean; edit_version?: number;
  plate_boxes?: PlatePhoto['plate_boxes']; plate_carry?: { boxes?: NonNullable<PlatePhoto['plate_boxes']> } | null; variants?: Array<{ width: number }> | null;
  scene?: string | null; preset_version?: string | null; showroom?: Made; plate_auto?: AutoPlate | null; plate_checked_by?: string | null;
  ai_generated?: boolean; r45?: { state?: string; spec?: string; tries?: number; why?: string | null } | null };
type Plates = { required: boolean; unchecked: string[]; private_shots: string[]; detect?: boolean; auto?: boolean; auto_waiting?: number };
type L = { id: string; vehicle_id: string; state: string; reason: string | null; vehicle: { name: string; plate: string | null };
  listing: { status: string; slug: string | null } | null; photos: Photo[];
  problems: { copy: string[] | null; photos: string[] | null; specs: string[] | null; missing_shots: string[] | null } };
const PLATE: Record<Photo['plate_status'], string> = { unchecked: 'Plate not checked', covered: 'Plate covered', not_visible: 'No plate visible' };
function autoShown(p: Photo): boolean {
  const a = p.plate_auto;
  return !!a && a.who === 'auto' && !a.undone && !p.plate_checked_by && p.plate_status !== 'unchecked' && a.path === p.processed_path && (a.decision === 'covered' || a.decision === 'not_visible');
}
function autoText(a: AutoPlate | null | undefined): string | null {
  if (!a || a.who !== 'auto' || a.undone) return null;
  const c = typeof a.confidence === 'number' ? ` (${Math.round(a.confidence)}% sure)` : '';
  if (a.decision === 'covered') return `Covered automatically${c}`;
  if (a.decision === 'not_visible') return `No plate seen automatically${c}`;
  if (a.decision === 'unsure') return 'Checked automatically: not sure, check it yourself';
  return null;
}
const DECISIONS: Array<[string, string]> = [['approve', 'Approve'], ['use_original', 'Use the original'], ['reject', 'Reject']];

export const ListingReview: ClientComp<{ l: L; plates?: Plates | null; copy?: CarCopyData | null; exterior?: string[] }> = ({ p: { l, plates, copy, exterior = [] }, ctx }) => {
  const { fn, act } = useCall();
  const [ph, setPh] = useState<Record<string, string>>({});
  const [cover, setCover] = useState<string | null>(l.photos.find((x) => x.is_cover)?.id ?? null);
  const [note, setNote] = useState('');
  const [res, setRes] = useState<Res>(null);
  const { pending, run } = useRun();
  const urls = usePhotoUrls(l.photos.map((x) => (x.processed_path && x.processed_path !== x.original_path ? x.processed_path : null)));
  const [tool, setTool] = useState<{ id: string; what: 'plate' | 'cut' } | null>(null);
  const flip = (id: string, what: 'plate' | 'cut') => setTool(tool?.id === id && tool.what === what ? null : { id, what });
  const plateCheck = (x: Photo) => !!plates && !plates.private_shots.includes(x.shot_type) && !!x.processed_path && ['processed', 'approved'].includes(x.status) && (ph[x.id] ?? '') !== 'reject';
  const toCheck = l.photos.filter((x) => plateCheck(x) && x.plate_status === 'unchecked');
  const reviewable = ['needs_review', 'approved'].includes(l.state);
  const paths = [`/admin/listings/${l.id}`, '/admin/listings'];
  const edits = (publish: boolean) => ({ photos: l.photos.map((x) => ({ photo_id: x.id, decision: ph[x.id] ?? undefined, cover: cover === x.id })).filter((x) => x.decision || x.cover), publish });
  const decide = (approve: boolean, publish = true) => run(async () => {
    const r = await act<{ state?: string; slug?: string; publish_waiting?: boolean; message?: string }>('admin', 'listing_review', { intake: l.id, approve, edits: edits(publish), note: approve ? null : note });
    setRes(r.ok ? { ok: true, text: approve ? (r.data?.publish_waiting ? (r.data.message ?? 'Approved. It goes on the site once 10 photos are approved and a cover is chosen.') : publish ? 'Approved and published.' : 'Approved.') : 'Sent back with your note.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  });
  const problems = [...(l.problems.copy ?? []), ...(l.problems.photos ?? []), ...(l.problems.specs ?? []), ...(l.problems.missing_shots ?? []).map((x) => `missing photo: ${x.replace(/_/g, ' ')}`),
    ...(plates?.required && toCheck.length ? [`licence plate not covered or marked "no plate visible": ${toCheck.map((x) => x.shot_label ?? x.shot_type).join(', ')}`] : [])];
  const undoAuto = (x: Photo, to: 'unchecked' | 'not_visible') => run(async () => {
    const r = await fn<never>('listingPlateUndo', { photo: x.id, undo: to }) as unknown as { ok?: boolean; message?: string };
    if (!r?.ok) { setRes({ ok: false, text: r?.message ?? 'The decision could not be undone.' }); return; }
    setRes({ ok: true, text: to === 'not_visible' ? 'The cover is off and the photo is marked "No plate visible".' : 'Undone: the plate is not checked. Cover it or mark it "No plate visible".' });
    ctx.reload();
  });
  const noneVisible = () => run(async () => {
    for (const x of toCheck) { const r = await fn('staffDo', { action: 'photo_plate_record', p: { photo: x.id, status: 'not_visible' } }); if (!r.ok) { setRes({ ok: false, text: r.message }); return; } }
    setRes({ ok: true, text: 'Marked: no plate visible.' }); ctx.reload();
  });
  const recompose = (x: Photo, off: boolean) => run(async () => {
    const r = await fn<never>('listingRecompose', { photo: x.id, enhance_off: off }) as unknown as { ok?: boolean; message?: string; queued?: boolean };
    if (r?.ok) { setRes({ ok: true, text: r.queued ? 'The photo is being made again. Approve it again when it is ready.' : off ? 'Original colours: the photo is drawn again without the touch-up.' : 'Touched up again.' }); ctx.reload(); }
    else setRes({ ok: false, text: r?.message ?? 'The photo was not changed.' });
  });
  const studio = l.photos.filter((x) => exterior.includes(x.shot_type) && x.processed_path && x.processed_path !== x.original_path && x.status !== 'rejected' && x.scene !== 'showroom').length;
  return (
    <View testID="listing-review">
      {copy ? <CarCopyView d={copy} slug={l.listing?.slug} ctx={ctx} /> : <Section title="Copy"><Line muted>Written automatically from the car&apos;s facts once the car is saved. Nothing to type.</Line></Section>}
      <Section title="Photos">
        {plates ? <Line muted>Every photo that goes on the website needs its licence plate covered, or a check that no plate can be read{plates.required ? ' before the listing is published' : ''}. The photo as it was is kept privately.</Line> : null}
        {plates ? <PlateCarry photos={l.photos} ctx={ctx} /> : null}
        {plates?.auto && (plates.auto_waiting ?? 0) > 0 ? <Line muted>The plates are being checked automatically: {plates.auto_waiting} photo{plates.auto_waiting === 1 ? '' : 's'} waiting. A plate found is covered, a photo with none is marked &quot;No plate visible&quot;, and a photo the check is not sure of stays for you.</Line> : null}
        {plates && toCheck.length > 1 ? <Confirm label={`No plate visible on the ${toCheck.length} photos left`} yes="Yes, none visible" disabled={pending} testID="plates-none-visible"
          ask={`No plate can be read on any of these ${toCheck.length} photos?`} onYes={noneVisible} /> : null}
        {l.photos.some((x) => exterior.includes(x.shot_type) && x.processed_path && x.processed_path !== x.original_path) ? <Confirm label="Frame the outside photos again" yes="Yes, frame again" disabled={pending} testID="photos-reframe"
          ask="Make the outside photos again with the newest framing (the model's name behind the car on the cover and the main outside views)? They leave the site until their plates are checked again."
          onYes={() => run(async () => {
            const r = await fn<{ queued: number }>('staffDo', { action: 'listing_photos_reframe', p: { intake: l.id } });
            setRes(r.ok ? { ok: true, text: r.data.queued ? `${r.data.queued} outside photo${r.data.queued === 1 ? ' is' : 's are'} being made again. When ready, check the plate on each: on a listing that is on the site, each goes back on by itself once its plate is checked.` : 'Every outside photo already has the newest framing.' } : { ok: false, text: r.message });
            if (r.ok && r.data.queued) ctx.reload();
          })} /> : null}
        <ShowroomCar vehicle={l.vehicle_id} studio={studio} ctx={ctx} />
        <GeminiRedoCar p={{ vehicle: l.vehicle_id }} ctx={ctx} />
        <StudioSet p={{ vehicle: l.vehicle_id }} ctx={ctx} />
        <MarketingPhotos p={{ vehicle: l.vehicle_id }} ctx={ctx} />
        <ListingCover p={{ vehicle: l.vehicle_id }} ctx={ctx} />
        <MissingAngles p={{ vehicle: l.vehicle_id }} ctx={ctx} />
        <ShortVideo p={{ vehicle: l.vehicle_id }} ctx={ctx} />
        <SocialPictures p={{ vehicle: l.vehicle_id }} ctx={ctx} />
        {l.photos.map((x) => {
          const path = x.processed_path && x.processed_path !== x.original_path ? urls[x.processed_path] : x.original_url ?? null;
          const label = x.shot_label ?? x.shot_type;
          const rejected = (ph[x.id] ?? x.status) === 'reject';
          return (
            <View key={x.id} style={[s.photo, cover === x.id && { borderColor: color.red }, rejected && { opacity: 0.55 }]}>
              {path ? <Image source={{ uri: path }} style={s.photoImg} contentFit="cover" accessibilityLabel={x.alt_text ?? label} /> : <Text style={[type.small]}>no file</Text>}
              <Text style={type.body}><Text style={{ fontFamily: font.semi }}>{label}</Text> · {x.status}</Text>
              <Select label={`Decision for ${label}`} value={ph[x.id] ?? ''} none="Keep as is" options={DECISIONS} disabled={!reviewable} onChange={(v) => setPh({ ...ph, [x.id]: v })} />
              <Check label="Cover" on={cover === x.id} onChange={() => { if (reviewable) setCover(x.id); }} />
              {x.processed_path && x.processed_path !== x.original_path ? <Check label={`Use original colours${x.enhance && !x.enhance_off ? ' (touched up now)' : ''}`} on={!!x.enhance_off} onChange={(v) => { if (!pending) recompose(x, v); }} testID={`enhance-off-${x.id}`} /> : null}
              {exterior.includes(x.shot_type) && x.processed_path && x.processed_path !== x.original_path && x.status !== 'rejected' ? <Button variant="outline" testID={`cutout-edit-${x.shot_type}`}
                label={`Edit the cut-out${x.edit_version ? ` (edited ${x.edit_version}x)` : ''}`} onPress={() => flip(x.id, 'cut')} /> : null}
              {tool?.id === x.id && tool.what === 'cut' ? <CutoutEditor photo={x} onClose={() => setTool(null)} onDone={ctx.reload} /> : null}
              {exterior.includes(x.shot_type) && x.processed_path && x.status !== 'rejected' ? <ShowroomPhoto photo={x} ctx={ctx} /> : null}
              <Wrap>
                {x.ai_generated ? <Badge label="AI generated" /> : null}
                {x.r45?.state === 'flagged' ? <Badge tone="red" label="Flagged: off the site" /> : null}
                {x.r45?.state === 'queued' ? <Badge tone="muted" label="Being made with Gemini" /> : null}
              </Wrap>
              {plates && plateCheck(x) ? <View testID={`plate-${x.shot_type}`} style={{ gap: space.xs, marginTop: space.sm }}>
                <Badge tone={x.plate_status === 'unchecked' ? 'red' : 'muted'} label={PLATE[x.plate_status]} />
                <Button label={x.plate_status === 'covered' ? 'Cover again' : 'Cover the plate'} variant="outline" testID={`plate-edit-${x.shot_type}`} onPress={() => flip(x.id, 'plate')} />
                {tool?.id === x.id && tool.what === 'plate' ? <PlateEditor photo={x} uri={path ?? undefined} onClose={() => setTool(null)} onDone={ctx.reload} /> : null}
                {x.plate_status === 'unchecked' ? <Button label="No plate visible" variant="outline" disabled={pending} testID={`plate-none-${x.shot_type}`}
                  onPress={() => run(async () => { const r = await fn('staffDo', { action: 'photo_plate_record', p: { photo: x.id, status: 'not_visible' } }); if (r.ok) ctx.reload(); else setRes({ ok: false, text: r.message }); })} /> : null}
                {autoText(x.plate_auto) && (autoShown(x) || (x.plate_auto?.decision === 'unsure' && !x.plate_checked_by && x.plate_status !== 'covered')) ? <Badge tone="muted" label={autoText(x.plate_auto)!} /> : null}
                {autoShown(x) ? <Button label="Undo" variant="outline" disabled={pending} onPress={() => undoAuto(x, 'unchecked')} testID={`plate-auto-undo-${x.shot_type}`} /> : null}
                {autoShown(x) && x.plate_status === 'covered' ? <Button label="Not a plate: no plate visible" variant="outline" disabled={pending} onPress={() => undoAuto(x, 'not_visible')} testID={`plate-auto-none-${x.shot_type}`} /> : null}
              </View> : null}
            </View>);
        })}
        <ExtraOrder key={l.photos.filter((x) => isExtra(x.shot_type)).map((x) => x.id).join()} p={{ vehicle: l.vehicle_id, photos: l.photos.filter((x) => isExtra(x.shot_type) && x.status !== 'rejected') }} ctx={ctx} />
        {!l.photos.length ? <Line muted>No photos uploaded yet.</Line> : null}
      </Section>
      <Section title="Before publishing">
        {problems.length ? problems.map((x) => <Line key={x}>{'•'} {x}</Line>) : <Line>The database sees nothing missing.</Line>}
        {reviewable ? <>
          <Button label={pending ? 'Working' : 'Approve and publish'} busy={pending} onPress={() => decide(true, true)} testID="listing-approve" />
          <Button label="Approve, publish later" variant="outline" disabled={pending} onPress={() => decide(true, false)} />
          <Field label="What needs to change" multiline value={note} onChangeText={setNote} />
          <Button label="Send back" variant="outline" disabled={pending || !note.trim()} hint={!note.trim() ? 'Write the note first' : undefined} onPress={() => decide(false)} />
        </> : <Line muted>This listing is {l.state.replace(/_/g, ' ')}: nothing to review.</Line>}
        {l.state === 'approved' && l.listing?.status !== 'published' ? <Button label="Publish now" disabled={pending} onPress={() => run(async () => {
          const r = await act('admin', 'listing_publish', { vehicle: l.vehicle_id });
          setRes(r.ok ? { ok: true, text: 'Published.' } : { ok: false, text: /no rates are set/.test(r.message) ? `${r.message}. Set them on the car's Rates tab: the rates, kilometres and deposit save together in one step.` : r.message });
          if (r.ok) ctx.reload();
        })} /> : null}
        <Msg r={res} />
        {l.listing?.status === 'published' && l.listing.slug ? <Button variant="outline" label="See the public page" onPress={() => ctx.open(`/cars/${l.listing!.slug}`)} /> : null}
      </Section>
    </View>
  );
};

// ---------------------------------------------------------------- ListingCapture.tsx
interface Capture {
  intake_id: string; vehicle_id: string; vehicle_name: string; state: string; submitted: boolean; reason: string | null; may_upload: boolean; may_remove?: boolean;
  missing: string[]; counted?: number; min_photos?: number; photo_count?: number; max_photos?: number;
  shots: Array<{ code: string; label: string; seq: number; required: boolean; max_count: number; guide: string | null; rebackground: boolean;
    photos: Array<{ id: string; status: string; background_status: string; original_path?: string | null; processed_path?: string | null }> }>;
}
type Up = { status?: number; ok?: boolean; message?: string; similar?: number; watermark?: boolean };
/** The website's PHOTO preset (lib/image-shrink.ts): 2048 px on the long side, JPEG 80. */
const SHRINK = { maxEdge: 2048, quality: 0.8 } as const;

export const ListingCapture: ClientComp<{ initial: Capture; refresh?: string[] }> = ({ p: { initial, refresh = [] }, ctx }) => {
  const { fn } = useCall();
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Res>(null);
  const [failed, setFailed] = useState<Record<string, Picked>>({});
  const [similar, setSimilar] = useState(0);
  const [sure, setSure] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);
  const [batch, setBatch] = useState<{ at: number; of: number } | null>(null);
  const { pending, run } = useRun();
  const urls = usePhotoUrls(c.shots.flatMap((x) => x.photos.map((p) => (p.processed_path && p.processed_path !== p.original_path ? p.processed_path : null))));
  const reload = async () => { const r = await fn<Capture>('listingCapture', { intake: c.intake_id }); if (r.ok) setC(r.data); };
  const send = async (shot: string, f: Picked) => (await fn<never>('listingUpload', { intake: c.intake_id, shot, width: f.width || undefined, height: f.height || undefined, file: wire(f) })) as unknown as Up;
  const upload = async (shot: string, f: Picked | undefined) => {
    if (!f) return;
    setBusy(shot); setMsg(null);
    try {
      const j = await send(shot, f).catch((): Up => ({ ok: false, message: 'No connection. Check your signal and send it again.' }));
      if (!j.ok) { setMsg({ ok: false, text: j.message ?? 'The upload failed.' }); setFailed((x) => ({ ...x, [shot]: f })); }
      else { setFailed((x) => { const n = { ...x }; delete n[shot]; return n; }); if (j.similar) setSimilar(j.similar); }
      await reload();
    } finally { setBusy(null); }
  };
  const remove = (photo: string) => run(async () => {
    const r = await fn('listingPhotoRemove', { photo, refresh });
    setSure(null);
    setMsg(r.ok ? { ok: true, text: 'Taken off.' } : { ok: false, text: r.message });
    await reload(); ctx.reload();
  });
  const submit = () => run(async () => {
    const r = await fn('listingSubmit', { intake: c.intake_id, refresh });
    setMsg(r.ok ? { ok: true, text: 'Submitted. The details and photos are being prepared; this takes a few minutes.' } : { ok: false, text: r.message });
    await reload(); ctx.reload();
  });
  const MIN = c.min_photos ?? 10;
  const done = c.counted ?? c.shots.filter((x) => x.code !== 'odometer').reduce((n, x) => n + x.photos.length, 0);
  const pct = Math.min(100, Math.round((100 * done) / MIN));
  const MAX = c.max_photos ?? 30;
  const have = c.photo_count ?? c.shots.filter((x) => x.code !== 'odometer').reduce((n, x) => n + x.photos.length, 0);
  const room = Math.max(0, MAX - have);
  const addMany = async (all: Picked[], shot = 'auto') => {
    if (!all.length) return;
    const list = all.slice(0, room);
    const over = all.length - list.length;
    setMsg(null);
    if (!list.length) { setMsg({ ok: false, text: `This car has ${MAX} photos, the most a car takes. Remove a photo before you add another.` }); return; }
    let failedN = 0, flagged = 0, refused: string | null = null;
    for (let i = 0; i < list.length; i++) {
      setBatch({ at: i + 1, of: list.length }); setBusy('auto');
      try {
        const j = await send(shot, { ...list[i]!, name: `photo-${i + 1}.jpg` });
        if (!j.ok) { failedN++; if (j.status === 422 && j.message) refused = j.message; } else { if (j.similar) setSimilar(j.similar); if (j.watermark) flagged++; }
      } catch { failedN++; }
    }
    setBatch(null); setBusy(null);
    const added = list.length - failedN;
    const notSent = over > 0 ? ` ${over} not added: a car takes ${MAX} photos at most. Remove a photo to add another.` : '';
    setMsg(failedN || over ? { ok: false, text: `${added} of ${all.length} photos added.${failedN ? ` ${failedN} did not upload${refused ? ` (${refused})` : ''}. Add those again.` : ''}${notSent}` }
      : { ok: true, text: `${added} photo${added === 1 ? '' : 's'} added and sorted to their angles.${flagged ? ` ${flagged} with a watermark or text on it: kept off the site until replaced.` : ''}` });
    await reload(); ctx.reload();
  };
  const choose = async (o: { camera?: boolean; many?: boolean }, then: (files: Picked[]) => Promise<void>) => {
    const r = await pickPhotos({ ...o, limit: o.many ? room || 1 : 1, ...SHRINK });
    if (!r.ok) { if (r.text) setMsg({ ok: false, text: r.text }); return; }
    await then(r.files);
  };
  const photos = c.shots.flatMap((x) => x.photos.map((p) => ({ ...p, shot: x })));
  return (
    <Section title="Photos" testID="listing-capture">
      <Line muted>{c.submitted ? 'Submitted. A retake replaces the photo and is processed again.' : `Daylight, landscape, the whole car in frame, no people, no other plates readable. ${done} of at least ${MIN} photos added; no angle is required.`}</Line>
      {c.may_upload ? <View style={s.drop} testID="listing-add-photos">
        <Button label={batch ? `Adding ${batch.at} of ${batch.of}` : 'Add photos'} busy={!!batch} disabled={!!busy || room === 0} onPress={() => void choose({ many: true }, (f) => addMany(f))} testID="listing-add-photos-input" />
        <Button label="Take photos" variant="outline" disabled={!!busy || room === 0} onPress={() => void choose({ camera: true }, (f) => addMany(f))} />
        <Line muted>Choose photos, up to {MAX} for this car, in any order. Each is sorted to its angle; outside photos get the studio background, inside and detail photos are touched up.</Line>
        <Text style={[type.small, { color: color.ink }]} testID="listing-photo-count"><Text style={{ fontFamily: font.semi }}>{have} of {MAX}</Text> photos{room === 0 ? ': full. Remove a photo to add another.' : ''}</Text>
      </View> : null}
      {photos.length > 0 ? <View testID="listing-photos" style={{ gap: space.sm, marginTop: space.md }}>{photos.map((x) => {
        const src = x.processed_path && x.processed_path !== x.original_path ? urls[x.processed_path] : null;
        return (
          <View key={x.id} style={s.capRow}>
            {src ? <Image source={{ uri: src }} style={s.capImg} contentFit="cover" /> : <View style={[s.capImg, s.capPh]}><Text style={type.label}>{x.shot.label.charAt(0)}</Text></View>}
            <Text style={[type.small, { flex: 1, color: color.ink }]} numberOfLines={2}>{x.shot.label}</Text>
            {c.may_remove !== false ? (sure === x.id
              ? <View><Button label="Remove it" disabled={pending} onPress={() => remove(x.id)} testID={`photo-remove-yes-${x.id}`} /><Button label="Keep" variant="ghost" onPress={() => setSure(null)} /></View>
              : <Button label="Remove" variant="outline" hint={`Remove the ${x.shot.label} photo`} disabled={pending || !!busy} onPress={() => setSure(x.id)} testID={`photo-remove-${x.id}`} />) : null}
          </View>);
      })}</View> : null}
      <View accessibilityRole="progressbar" accessibilityLabel="Photos added" accessibilityValue={{ min: 0, max: MIN, now: done }} testID="capture-progress" style={{ marginVertical: space.md }}>
        <Bar pct={pct} />
      </View>
      {similar > 0 ? <Notice tone="warn">This car looks like another car on file. Staff check it before it is published; keep going.</Notice> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: guide }} onPress={() => setGuide(!guide)} style={s.summary}>
        <Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>Shot guide</Text> (optional): take each angle with the camera</Text>
        <Icon name="down" size={18} tint={color.ink} />
      </Pressable>
      {guide ? c.shots.map((x) => {
        const has = x.photos.length > 0;
        const last = x.photos[x.photos.length - 1];
        return (
          <Appear key={x.code} style={[s.shot, has && { borderColor: color.ok }]}>
            <Text style={type.label}>{x.label}</Text>
            {x.guide ? <Line muted>{x.guide}</Line> : null}
            <Line>{busy === x.code ? 'Uploading' : has ? `Added${last?.status === 'processed' ? ', processed' : last?.background_status === 'original_used' ? ', kept as taken' : ''}` : 'Not taken (optional)'}</Line>
            {c.may_upload ? <Row style={{ flexWrap: 'wrap' }}>
              <Button label={has && x.max_count === 1 ? 'Retake' : 'Take photo'} hint={`for ${x.label}`} variant="outline" disabled={!!busy} testID={`shot-${x.code}`}
                onPress={() => void choose({ camera: true }, async (f) => upload(x.code, { ...f[0]!, name: `${x.code}.jpg` }))} />
              <Button label="From photos" hint={`for ${x.label}`} variant="outline" disabled={!!busy} testID={`shot-pick-${x.code}`}
                onPress={() => void choose({ many: x.max_count > 1 }, async (f) => { if (x.max_count > 1 && f.length > 1) await addMany(f, x.code); else await upload(x.code, f[0] && { ...f[0], name: `${x.code}.jpg` }); })} />
              {failed[x.code] ? <Button label="Send again" disabled={!!busy} onPress={() => void upload(x.code, failed[x.code])} testID={`shot-retry-${x.code}`} /> : null}
            </Row> : null}
          </Appear>);
      }) : null}
      {!c.submitted && c.may_upload ? <View style={{ marginTop: space.md }}>
        <Button label={pending ? 'Submitting' : done === 0 ? 'Submit without photos (sample photos)' : 'Submit for listing'} busy={pending} disabled={!!busy} onPress={submit} testID="listing-submit" />
        {c.missing.length > 0 ? <Line muted>{done > 0 ? 'Can be added later' : 'Still needed'}: {c.missing.join(', ')}.</Line> : null}
      </View> : null}
      <Msg r={msg} />
    </Section>
  );
};

const s = StyleSheet.create({
  bar: { height: 10, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: color.red, borderRadius: radius.pill },
  step: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm },
  n: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: color.line, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  problem: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.sm, marginTop: space.sm },
  carRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.md, marginTop: space.md },
  thumb: { width: '100%', height: 64, borderRadius: radius.sm, marginBottom: 2 },
  photo: { borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.md },
  photoImg: { width: '100%', aspectRatio: 3 / 2, borderRadius: radius.sm, marginBottom: space.sm },
  drop: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.line, borderRadius: radius.md, padding: space.md },
  capRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH },
  capImg: { width: 72, height: 48, borderRadius: radius.sm },
  capPh: { backgroundColor: color.field, alignItems: 'center', justifyContent: 'center' },
  summary: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  shot: { borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm }
});
