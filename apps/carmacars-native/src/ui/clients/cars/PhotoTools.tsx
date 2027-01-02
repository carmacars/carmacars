import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { Canvas, Group, Image as SkImage, Path, useImage } from '@shopify/react-native-skia';
import { color, radius, space } from '@/theme';
import { Busy, Button, Notice, Row } from '@/ui/kit';
import { Range } from '@/ui/inputs';
import { holdPage, OWN_DRAG } from '@/ui/hold-page';
import { clampBox, forSave, fromCorners, inside, nearCorner, type NBox } from '../../../../../../web/src/features/listing/plate-cover.ts';
import { adjustPlace, type Adjust } from '../../../../../../web/src/features/listing/subject-frame.ts';
import type { ClientCtx } from '../types';
import { Line, Seg, Section, useCall, useRun } from './parts';

// Mirrors web/src/features/listing/{PlateEditor,PlateCarry,CutoutEditor,StudioMove}.tsx (REQ-844): the same words and steps.
// The phone keeps what the person drew (boxes, brush strokes, the move and size); the server makes the pixels with the
// website's own code (web/src/server/mobile/listing-photo.ts), so nothing large is drawn or sent from the phone.
type Said = { ok?: boolean; message?: string };
const FW = 1800, FH = 1200;
type Pt = { x: number; y: number };

/** A finger on a box of the page, as fractions of the box; the page stays still while it draws. */
function useDraw(on: { down: (p: Pt) => void; move: (p: Pt) => void; up: () => void }) {
  const live = useRef(on); live.current = on;
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const size = useRef({ w: 1, h: 1 });
  const from = useRef<Pt>({ x: 0, y: 0 });
  const letGo = useRef<() => void>(() => undefined);
  const [width, setWidth] = useState(0);
  useEffect(() => () => letGo.current(), []);
  const at = (e: GestureResponderEvent): Pt => ({ x: e.nativeEvent.locationX / size.current.w, y: e.nativeEvent.locationY / size.current.h });
  const end = () => { letGo.current(); live.current.up(); };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (e) => { letGo.current = holdPage(box.current); from.current = at(e); live.current.down(from.current); },
    // from the start and the distance moved: a finger that leaves the frame keeps its place
    onPanResponderMove: (_e, g) => live.current.move({ x: from.current.x + g.dx / size.current.w, y: from.current.y + g.dy / size.current.h }),
    onPanResponderRelease: end, onPanResponderTerminate: end
  })).current;
  return { width, props: { ref: box, nativeID: OWN_DRAG, ...pan.panHandlers,
    onLayout: (e: { nativeEvent: { layout: { width: number; height: number } } }) => { const { width: w, height: h } = e.nativeEvent.layout; size.current = { w: Math.max(1, w), h: Math.max(1, h) }; setWidth(w); } } };
}

export interface PlatePhoto { id: string; shot_label: string | null; shot_type: string; processed_path: string | null; plate_status: string; plate_boxes?: NBox[] | null; variants?: Array<{ width: number }> | null }
const widthsOf = (p: { variants?: Array<{ width: number }> | null }) => (p.variants ?? []).map((v) => v.width);

export function PlateEditor({ photo, uri, onClose, onDone }: { photo: PlatePhoto; uri?: string; onClose: () => void; onDone: () => void }) {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [boxes, setBoxes] = useState<NBox[]>(photo.plate_boxes ?? []);
  const [sel, setSel] = useState(-1);
  const [ratio, setRatio] = useState(3 / 2);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const drag = useRef<{ mode: 'new' | 'move' | 'size'; i: number; start: Pt; orig?: NBox } | null>(null);
  const draw = useDraw({
    down: (p) => {
      const corner = boxes.findIndex((b) => nearCorner(b, p, 0.05)), hit = corner >= 0 ? corner : boxes.findIndex((b) => inside(b, p));
      if (hit >= 0) { setSel(hit); drag.current = { mode: corner >= 0 ? 'size' : 'move', i: hit, start: p, orig: boxes[hit] }; return; }
      drag.current = { mode: 'new', i: boxes.length, start: p }; setSel(boxes.length); setBoxes([...boxes, { x: p.x, y: p.y, w: 0.01, h: 0.01 }]);
    },
    move: (p) => {
      const d = drag.current; if (!d) return;
      setBoxes((all) => all.map((b, n) => (n !== d.i ? b : d.mode === 'new' ? fromCorners(d.start, p)
        : clampBox(d.mode === 'move' ? { ...d.orig!, x: d.orig!.x + p.x - d.start.x, y: d.orig!.y + p.y - d.start.y } : { ...d.orig!, w: d.orig!.w + p.x - d.start.x, h: d.orig!.h + p.y - d.start.y }))));
    },
    // a tap without a drag is not a box
    up: () => { const d = drag.current; drag.current = null; if (d) setBoxes((all) => all.filter((b, n) => n !== d.i || d.mode !== 'new' || (b.w > 0.015 && b.h > 0.01)).map((b, n) => (n === d.i ? { x: b.x, y: b.y, w: b.w, h: b.h } : b))); }
  });
  const suggest = () => run(async () => {
    setNote('Looking for the plate'); setErr(null);
    const r = await fn<{ boxes: NBox[] }>('plateSuggest', { photo: photo.id });
    if (!r.ok) { setNote(`No suggestion: ${r.message} Draw the box yourself.`); return; }
    const n = r.data.boxes.length;
    if (!n) { setNote('No plate was found. Draw a box over the plate, or mark the photo "no plate visible" if there is none.'); return; }
    setBoxes((b) => [...b, ...r.data.boxes.map((x) => ({ ...x, suggested: true }))]);
    setNote(`Suggested ${n} box${n > 1 ? 'es' : ''}. Check each covers the whole plate; move or resize it if not.`);
  });
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !photo.processed_path || boxes.length || photo.plate_status !== 'unchecked') return;
    asked.current = true; suggest();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the editor opens
  }, []);
  const answer = (r: Said, d: string) => { if (r?.ok) { onDone(); onClose(); } else setErr(r?.message ?? d); };
  const save = () => run(async () => { setErr(null); answer(await fn<never>('plateCover', { photo: photo.id, boxes: forSave(boxes), widths: widthsOf(photo) }) as unknown as Said, 'The photo could not be saved.'); });
  const none = () => run(async () => { setErr(null); answer(await fn('staffDo', { action: 'photo_plate_record', p: { photo: photo.id, status: 'not_visible' } }), 'The photo could not be saved.'); });
  return (
    <Section title={`Plate on the ${photo.shot_label ?? photo.shot_type.replace(/_/g, ' ')} photo`} testID="plate-editor">
      {!photo.processed_path || !uri ? <Line muted>This photo is still being processed. Come back when it is ready.</Line> : <>
        <Line muted>Drag over each plate to put a box on it; drag a box to move it, or its corner to resize it.</Line>
        <View {...draw.props} testID="plate-canvas" accessible accessibilityLabel={`The photo with ${boxes.length} box${boxes.length === 1 ? '' : 'es'} over the plate`} style={[s.frame, { aspectRatio: ratio }]}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="fill" pointerEvents="none" onLoad={(e) => { if (e.source.width && e.source.height) setRatio(e.source.width / e.source.height); }} />
          {boxes.map((b, n) => (
            <View key={n} pointerEvents="none" style={[s.box, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, borderStyle: b.suggested ? 'dashed' : 'solid', borderColor: n === sel ? color.red : color.white }]}>
              <View style={[s.corner, { backgroundColor: n === sel ? color.red : color.white }]} />
            </View>))}
        </View>
        <Line muted>The plate is blurred so no character can be read.</Line>
        {note ? <Line>{note}</Line> : null}
        <Button label={pending ? 'Working' : 'Save the covered photo'} busy={pending} disabled={!boxes.length} hint={!boxes.length ? 'Draw a box over the plate first' : undefined} onPress={save} testID="plate-save" />
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label="Suggest the plate" variant="outline" disabled={pending} onPress={suggest} testID="plate-suggest" />
          <Button label="Clear the boxes" variant="outline" disabled={pending || !boxes.length} onPress={() => { setBoxes([]); setSel(-1); }} />
          <Button label="No plate visible on this photo" variant="outline" disabled={pending} onPress={none} testID="plate-none" />
        </Row>
      </>}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label="Close" variant="ghost" onPress={onClose} />
    </Section>
  );
}

type Carried = PlatePhoto & { status: string; plate_carry?: { boxes?: NBox[] } | null };
/** An edited photo whose car stayed where it was keeps its plate cover: the same boxes are blurred on the new file. */
export function PlateCarry({ photos, ctx }: { photos: Carried[]; ctx: ClientCtx }) {
  const { fn } = useCall();
  const done = useRef(new Set<string>());
  const [note, setNote] = useState<string | null>(null);
  const todo = photos.filter((p) => p.plate_status === 'unchecked' && p.processed_path && ['processed', 'approved'].includes(p.status) && (p.plate_carry?.boxes?.length ?? 0) > 0);
  const key = todo.map((p) => `${p.id}:${p.processed_path}`).join();
  useEffect(() => {
    const list = todo.filter((p) => !done.current.has(`${p.id}:${p.processed_path}`));
    if (!list.length) return;
    void (async () => {
      let n = 0;
      for (const p of list) {
        done.current.add(`${p.id}:${p.processed_path}`);
        const r = await fn<never>('plateCover', { photo: p.id, boxes: p.plate_carry!.boxes!, widths: widthsOf(p) }) as unknown as Said;
        if (r?.ok) n++; // one it cannot cover is left to staff: "Cover the plate"
      }
      if (n) { setNote(`The plate cover was put back on ${n} edited photo${n === 1 ? '' : 's'}.`); ctx.reload(); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per photo file
  }, [key]);
  return note ? <Line>{note}</Line> : null;
}
/** The same for every car, read every 15 seconds while the card is on the screen (the website's ShowroomCarry). */
export function ShowroomCarry({ ctx }: { ctx: ClientCtx }) {
  const { fn } = useCall();
  const [photos, setPhotos] = useState<Carried[]>([]);
  useEffect(() => {
    let on = true;
    const load = () => void fn<{ photos: Carried[] }>('staffRead', { what: 'showroom_carry_pending' }).then((r) => { if (on && r.ok) setPhotos(r.data.photos); });
    load();
    const t = setInterval(load, 15_000);
    return () => { on = false; clearInterval(t); };
  }, [fn]);
  return <PlateCarry photos={photos} ctx={ctx} />;
}

/** REQ-445: the car of a studio view moved and sized by hand; "Put back" returns it to its standard place. */
export function StudioMove({ photo, label, onDone }: { photo: string; label: string; onDone: (text: string, ok: boolean) => void }) {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [a, setA] = useState({ dx: 0, dy: 0, scale: 100 });
  const save = (reset: boolean) => run(async () => {
    const r = await fn<never>('listingRecompose', reset ? { photo, reset: true } : { photo, adjust: { dx: a.dx / 100, dy: a.dy / 100, scale: a.scale / 100 } }) as unknown as Said;
    onDone(r?.ok ? `${label}: ${reset ? 'the car is back in its place' : 'the car is moved'}.` : r?.message ?? 'The photo was not changed.', !!r?.ok);
    if (r?.ok) { setOpen(false); setA({ dx: 0, dy: 0, scale: 100 }); }
  });
  if (!open) return <Button label="Move the car" variant="outline" hint={label} onPress={() => setOpen(true)} testID={`studio-move-${photo}`} />;
  const range = (k: 'dx' | 'dy' | 'scale', text: string, min: number, max: number) => <Range label={text} value={a[k]} min={min} max={max} onChange={(v) => setA({ ...a, [k]: v })} valueText={`${k !== 'scale' && a[k] > 0 ? '+' : ''}${a[k]}%`} testID={`studio-move-${k}`} />;
  return (
    <View testID="studio-move-panel" style={{ width: '100%' }}>
      <Line bold>Move the car on the {label.toLowerCase()} view</Line>
      {range('dx', 'Left or right', -30, 30)}{range('dy', 'Down or up', -20, 20)}{range('scale', 'Size', 70, 130)}
      <Button label={pending ? 'Saving' : 'Save the move'} busy={pending} onPress={() => save(false)} testID="studio-move-save" />
      <Row style={{ flexWrap: 'wrap' }}><Button label="Put back" variant="outline" disabled={pending} onPress={() => save(true)} testID="studio-move-reset" /><Button label="Cancel" variant="ghost" disabled={pending} onPress={() => setOpen(false)} /></Row>
    </View>
  );
}

type Info = { id: string; is_cover: boolean; model: string | null; auto_mask: string | null; mask: string | null; adjust: Partial<Adjust> | null; scene?: string | null; pending: boolean; mask_pending: boolean; versions: number };
type Part = { uri: string; width: number; height: number };
type Place = Parameters<typeof adjustPlace>[0];
/** Points as fractions of the cut-out; r, the brush's radius as a fraction of its width (the server draws them the same). */
interface Stroke { mode: 'erase' | 'restore'; r: number; pts: Array<[number, number]> }
const STILL: Adjust = { dx: 0, dy: 0, scale: 1 };
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const keep = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function CutCanvas({ orig, cut, strokes, live, width, height, view }: { orig: Part; cut: Part; strokes: Stroke[]; live: Stroke | null; width: number; height: number; view: { z: number; x: number; y: number } }) {
  const photo = useImage(orig.uri), mask = useImage(cut.uri);
  if (!photo || !mask) return <Busy label="Opening the photo" rows={3} />;
  const full = { x: 0, y: 0, width, height, fit: 'fill' as const };
  return (
    <Canvas style={{ width, height }}>
      <Group transform={[{ translateX: view.x * width }, { translateY: view.y * height }, { scale: view.z }]}>
        {/* the photo as taken, faint, shows what Restore brings back */}
        <SkImage image={photo} {...full} opacity={0.28} />
        <Group layer>
          <SkImage image={mask} {...full} />
          {[...strokes, ...(live ? [live] : [])].map((k, i) => (
            <Path key={i} path={k.pts.map(([x, y], n) => `${n ? 'L' : 'M'}${x * width} ${y * height}`).join(' ') + (k.pts.length === 1 ? ` L${k.pts[0]![0] * width + 0.01} ${k.pts[0]![1] * height}` : '')}
              style="stroke" strokeWidth={k.r * width * 1.6} strokeCap="round" strokeJoin="round" color={color.black} blendMode={k.mode === 'erase' ? 'dstOut' : 'srcOver'} />))}
          <SkImage image={photo} {...full} blendMode="srcIn" />
        </Group>
      </Group>
    </Canvas>
  );
}

/** The cut-out of one outside photo: erase or restore with a finger, move and size the car on the studio, save a new version. */
export function CutoutEditor({ photo, onClose, onDone }: { photo: { id: string; shot_label: string | null; shot_type: string }; onClose: () => void; onDone: () => void }) {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [info, setInfo] = useState<Info | null>(null);
  const [parts, setParts] = useState<{ orig: Part; cut: Part; backdrop: Part } | null>(null);
  const [auto, setAuto] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<'cut' | 'studio'>('cut');
  const [tool, setTool] = useState<'erase' | 'restore' | 'pan'>('erase');
  const [size, setSize] = useState(24);
  const [at, setAt] = useState({ z: 1, x: 0, y: 0 });
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [line, setLine] = useState<Stroke | null>(null);
  const [adjust, setAdjust] = useState<Adjust>(STILL);
  const [start, setStart] = useState<Adjust>(STILL);
  const [studio, setStudio] = useState<{ key: string; uri: string; place: Place } | null>(null);
  const part = async (name: string) => { const r = await fn<Part>('cutoutPart', { photo: photo.id, part: name }); if (!r.ok) throw new Error(r.message); return r.data; };
  const open = async () => {
    const r = await fn<Info>('cutoutInfo', { photo: photo.id });
    if (!r.ok) { setErr(r.message); return; }
    setInfo(r.data);
    if (!r.data.mask && !r.data.auto_mask) return;
    try {
      const [orig, cut, backdrop] = await Promise.all([part('original'), part('mask'), part('backdrop')]);
      const a = { dx: Number(r.data.adjust?.dx) || 0, dy: Number(r.data.adjust?.dy) || 0, scale: Number(r.data.adjust?.scale) || 1 };
      setParts({ orig, cut, backdrop }); setAdjust(a); setStart(a); setNote(null);
    } catch (e) { setErr(e instanceof Error ? e.message : 'The photo could not be opened.'); }
  };
  useEffect(() => { void open(); /* eslint-disable-next-line react-hooks/exhaustive-deps -- once */ }, []);
  // a cut-out asked for: looked for again every 5 seconds until it is made
  const waiting = !!info && !parts && !info.mask && !info.auto_mask && info.mask_pending;
  useEffect(() => { if (!waiting) return; const t = setInterval(() => void open(), 5000); return () => clearInterval(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [waiting]);
  const ask = () => run(async () => {
    const r = await fn('cutoutMask', { photo: photo.id });
    if (!r.ok) { setErr(r.message); return; }
    setNote('Making the cut-out. This takes about a minute; the editor opens by itself.'); await open();
  });
  const drawn = useMemo(() => ({ photo: photo.id, auto, strokes: strokes.map((k) => ({ ...k, pts: k.pts.map(([x, y]) => [r4(x), r4(y)]) })) }), [photo.id, auto, strokes]);
  const key = JSON.stringify([auto, strokes.length, strokes.reduce((n, k) => n + k.pts.length, 0), parts?.cut.uri.length]);
  useEffect(() => {
    if (view !== 'studio' || !parts || studio?.key === key) return;
    let on = true;
    void fn<{ uri: string; place: Place }>('cutoutStudio', { ...drawn, scene: info?.scene }).then((r) => { if (!on) return; if (r.ok) setStudio({ key, ...r.data }); else { setErr(r.message); setView('cut'); } });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, key, parts]);

  const live = useRef<Stroke | null>(null), from = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  const cut = useDraw({
    down: (p) => {
      from.current = { ...p, vx: at.x, vy: at.y };
      if (tool !== 'pan') { live.current = { mode: tool, r: size / 2 / Math.max(1, cut.width * at.z), pts: [[(p.x - at.x) / at.z, (p.y - at.y) / at.z]] }; setLine(live.current); }
    },
    move: (p) => {
      if (tool === 'pan') { const f = from.current; setAt({ z: at.z, x: keep(f.vx + p.x - f.x, 1 - at.z, 0), y: keep(f.vy + p.y - f.y, 1 - at.z, 0) }); return; }
      if (live.current) { live.current = { ...live.current, pts: [...live.current.pts, [(p.x - at.x) / at.z, (p.y - at.y) / at.z]] }; setLine(live.current); }
    },
    up: () => { const k = live.current; live.current = null; setLine(null); if (k) setStrokes((all) => [...all, k]); }
  });
  const grab = useRef({ x: 0, y: 0, a: STILL });
  const move = useDraw({ down: (p) => { grab.current = { ...p, a: adjust }; }, up: () => undefined,
    move: (p) => { const g = grab.current; setAdjust({ ...g.a, dx: keep(g.a.dx + p.x - g.x, -0.5, 0.5), dy: keep(g.a.dy + p.y - g.y, -0.5, 0.5) }); } });
  const zoom = (z: number) => { setAt({ z, x: keep(0.5 - ((0.5 - at.x) / at.z) * z, 1 - z, 0), y: keep(0.5 - ((0.5 - at.y) / at.z) * z, 1 - z, 0) }); if (z === 1 && tool === 'pan') setTool('erase'); };
  const moved = adjust.dx !== start.dx || adjust.dy !== start.dy || adjust.scale !== start.scale;
  const changed = auto || strokes.length > 0 || moved;
  const reset = () => run(async () => {
    try { const c = await part('automask'); setParts((p) => p && { ...p, cut: c }); setAuto(true); setStrokes([]); setAdjust(STILL); setNote('Back to the automatic cut-out. Save to use it.'); }
    catch (e) { setErr(e instanceof Error ? e.message : 'The automatic cut-out could not be opened.'); }
  });
  const save = () => run(async () => {
    setErr(null);
    const r = await fn('cutoutSave', { ...drawn, adjust });
    if (!r.ok) { setErr(r.message); return; }
    setAuto(false); setStrokes([]); await open();
    setNote('Saved as a new version. The photo is being made again (about a minute); the version before is kept. If the car moved, check its plate again.');
    onDone();
  });
  const label = photo.shot_label ?? photo.shot_type.replace(/_/g, ' ');
  const pl = studio && studio.key === key ? adjustPlace(studio.place, adjust, FW, FH) : null;
  const ratio = parts ? parts.cut.width / parts.cut.height : 3 / 2;
  return (
    <Section title={`Cut-out of the ${label} photo`} testID="cutout-editor">
      {info && !info.mask && !info.auto_mask ? <>
        <Line muted>This photo was made before the cut-out was kept. Make it again from the photo as taken, then edit it.</Line>
        <Button label={info.mask_pending ? 'Making the cut-out' : 'Make the cut-out'} disabled={pending || info.mask_pending} onPress={ask} testID="cutout-make-mask" />
      </> : null}
      {info?.pending && !info.mask_pending ? <Notice tone="warn">The photo is being made now. Edits saved after it is ready start from the newest version.</Notice> : null}
      {!parts && !err && !(info && !info.mask && !info.auto_mask) ? <Busy label="Opening the photo" rows={3} /> : null}
      {parts ? <>
        <Seg label="View" value={view} options={[['cut', 'Cut-out'], ['studio', 'On the studio']]} onChange={setView} />
        {view === 'cut' ? <>
          <Line muted>Brush over what should go (Erase) or what the cut-out took off, such as a mirror, the roof or a wheel (Restore). The photo as taken shows faintly behind the car.</Line>
          <Seg label="Brush" value={tool} options={[['erase', 'Erase'], ['restore', 'Restore'], ...(at.z > 1 ? [['pan', 'Move the view'] as const] : [])]} onChange={setTool} />
          <View {...cut.props} testID="cutout-canvas" accessible accessibilityLabel="The cut-out of the car. Draw with a finger." style={[s.frame, { aspectRatio: ratio, backgroundColor: color.ink }]}>
            {cut.width > 0 ? <View pointerEvents="none"><CutCanvas {...parts} strokes={strokes} live={line} width={cut.width} height={cut.width / ratio} view={at} /></View> : null}
          </View>
          <Range label="Brush size" value={size} min={6} max={90} onChange={setSize} valueText={`${size}`} testID="cutout-brush-size" />
          <Range label="Zoom" value={at.z} min={1} max={4} step={0.5} onChange={zoom} valueText={`${at.z}x`} testID="cutout-zoom" />
        </> : <>
          <Line muted>Drag the car to move it; the slider sizes it.{info?.is_cover && info.model && info.scene !== 'showroom' ? " The model's name is drawn behind the car when you save." : ''}</Line>
          <View {...move.props} testID="cutout-studio" accessible accessibilityLabel="The car on the studio background" style={[s.frame, { aspectRatio: FW / FH }]}>
            <Image source={{ uri: parts.backdrop.uri }} style={StyleSheet.absoluteFill} contentFit="cover" pointerEvents="none" />
            {pl && studio ? <Image source={{ uri: studio.uri }} contentFit="fill" pointerEvents="none"
              style={{ position: 'absolute', left: `${(pl.left / FW) * 100}%`, bottom: `${(pl.bottom / FH) * 100}%`, width: `${(pl.width / FW) * 100}%`, height: `${(pl.height / FH) * 100}%` }} /> : null}
          </View>
          {!pl ? <Line muted>Placing the car</Line> : null}
          <Range label="Size" value={Math.round(adjust.scale * 100)} min={40} max={160} onChange={(v) => setAdjust({ ...adjust, scale: v / 100 })} valueText={`${Math.round(adjust.scale * 100)}%`} testID="cutout-scale" />
          <Button label="Centre and full size" variant="outline" disabled={!adjust.dx && !adjust.dy && adjust.scale === 1} onPress={() => setAdjust(STILL)} />
        </>}
        <Button label={pending ? 'Saving' : 'Save as a new version'} busy={pending} disabled={!changed} hint={!changed ? 'Adjust the cut-out first' : undefined} onPress={save} testID="cutout-save" />
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label="Undo" variant="outline" disabled={pending || !strokes.length} onPress={() => setStrokes(strokes.slice(0, -1))} testID="cutout-undo" />
          <Button label="Reset to the automatic cut-out" variant="outline" disabled={pending} onPress={reset} testID="cutout-reset" />
        </Row>
        {info && info.versions > 0 ? <Line muted>Versions kept: {info.versions} before this one, and the photo as taken.</Line> : null}
      </> : null}
      {note ? <Line>{note}</Line> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label="Close" variant="ghost" onPress={onClose} />
    </Section>
  );
}

const s = StyleSheet.create({
  frame: { width: '100%', borderRadius: radius.sm, overflow: 'hidden', marginBottom: space.sm, backgroundColor: color.field },
  box: { position: 'absolute', borderWidth: 2 },
  corner: { position: 'absolute', right: -6, bottom: -6, width: 14, height: 14 }
});
