// Mirrors web/src/features/lens (LensPanel, Player, Heatmaps, WatchLive): Visitors > Lens (REQ-1096) and Watch page (REQ-1097).
// The overview, the recording list and the heat map's page list are native; the masked page copy, the replay cursor, the heat
// map and the live view are drawn in a WebView from one small page (web/src/features/lens/webview.ts). Staff only.
import { newestFirst } from '@/ui/clients/common/rules';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Busy, Button, Card, Chip, H3, Notice, Row, SegTabs, Small, Wrap } from '@/ui/kit';
import { useApp } from '@/app-state';
import { color, space, type } from '@/theme';
import { Text } from 'react-native';
import type { ClientComp } from '../types';
import { agoWords, DEVICE_WORDS, pageName, stateAt, webDoc, type LensCopy, type LensFrame, type LensHeat, type LensOverview, type LensPageRow, type LensRecording, type LensRecRow } from './_web';
import { Bold, Lnk, Pick, Tag, sentence, useOps, usePoll } from './_kit';

const DAYS: Array<[number, string]> = [[7, '7 days'], [30, '30 days'], [90, '90 days']];
type Tab = 'overview' | 'recordings' | 'heat';

function useLens() {
  const { lensRead, lensDo } = useOps();
  return { lensRead, lensDo };
}
function useLensRead<T>(what: string, p: Record<string, string | number | undefined>) {
  const { lensRead } = useLens();
  const [d, setD] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const key = JSON.stringify(p);
  useEffect(() => {
    let live = true;
    setD(null); setErr('');
    lensRead<T>(what, JSON.parse(key) as Record<string, string | number | undefined>).then((x) => { if (live) setD(x); }).catch((e: unknown) => { if (live) setErr(sentence(e, 'Could not load')); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [what, key]);
  return { d, err };
}

/** The page copy in a WebView. `push` moves the cursor and scroll without loading the page again. */
function Stage({ html, vw, vh, height, heat, layer, push }: { html: string; vw: number; vh: number; height: number; heat?: LensHeat | null; layer?: 'clicks' | 'rage' | 'dead' | 'scroll'; push?: Record<string, unknown> | null }) {
  const { config } = useApp();
  const ref = useRef<ComponentRef<typeof WebView>>(null);
  const base = (config?.site_url ?? 'https://carmacars.ca').replace(/\/$/, '');
  const doc = useMemo(() => webDoc({ html, vw, vh, height, heat: heat ? { cells: heat.cells, depth: heat.depth } : null, layer, base }), [html, vw, vh, height, base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (push) ref.current?.injectJavaScript(`window.lensSet&&window.lensSet(${JSON.stringify(push).replace(/</g, '\\u003c')});true;`); }, [push]);
  useEffect(() => { if (heat) ref.current?.injectJavaScript(`window.lensSet&&window.lensSet(${JSON.stringify({ heat: { cells: heat.cells, depth: heat.depth }, layer }).replace(/</g, '\\u003c')});true;`); }, [heat, layer]);
  const h = Math.min(Math.round(height * 0.4), 520);
  return <View style={{ height: Math.max(h, 220), borderRadius: 12, overflow: 'hidden', backgroundColor: color.white }} testID="lens-viewer">
    <WebView ref={ref} source={{ html: doc, baseUrl: base }} originWhitelist={['*']} javaScriptEnabled incognito scrollEnabled={height > vh} style={{ backgroundColor: color.white }} />
  </View>;
}

function Replay({ view, onOpen, onClose }: { view: number; onOpen: (v: number) => void; onClose: () => void }) {
  const { lensRead } = useLens();
  const [rec, setRec] = useState<LensRecording | null>(null);
  const [copy, setCopy] = useState<LensCopy | null>(null);
  const [err, setErr] = useState('');
  const [t, setT] = useState(0);
  const [play, setPlay] = useState(true);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    let live = true;
    setRec(null); setCopy(null); setErr(''); setT(0); setPlay(true);
    Promise.all([lensRead<LensRecording>('lens_recording', { view }), lensRead<LensCopy>('lens_snapshot', { view })])
      .then(([r, c]) => { if (live) { setRec(r); setCopy(c); } }).catch((e: unknown) => { if (live) setErr(sentence(e, 'Could not load')); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const end = rec?.track.length ? rec.track[rec.track.length - 1]![0]! + 1500 : 3000;
  usePoll(() => setT((x) => Math.min(end, x + 250 * speed)), 250, play && !!rec);
  useEffect(() => { if (t >= end) setPlay(false); }, [t, end]);
  const push = useMemo(() => (rec ? stateAt(rec.track, t) : null), [rec, t]);
  if (err) return <Notice tone="bad">{err}</Notice>;
  if (!rec || !copy) return <Busy />;
  if (!copy.html) return <Small>This copy is no longer kept.</Small>;
  return (
    <View testID="lens-player" style={{ gap: space.sm }}>
      <Stage html={copy.html} vw={rec.vw} vh={rec.vh} height={rec.vh} push={push} />
      <Wrap>
        <Button label={play ? 'Pause' : t >= end ? 'Replay' : 'Play'} size="sm" onPress={() => { if (t >= end) setT(0); setPlay(!play); }} testID="lens-play" />
        <Button label={`${speed}x`} variant="ghost" size="sm" onPress={() => setSpeed(speed === 1 ? 2 : speed === 2 ? 4 : 1)} />
        <Button label="Close" variant="ghost" size="sm" onPress={onClose} />
      </Wrap>
      <Small>{Math.round(t / 1000)} of {Math.round(end / 1000)} seconds</Small>
      {rec.others.length > 1 ? <Wrap>{rec.others.map((o) => <Chip key={o.view} label={`${o.label ?? o.path}${o.rage + o.dead ? ' !' : ''}`} on={o.view === view} onPress={() => onOpen(o.view)} />)}</Wrap> : null}
    </View>
  );
}

function Overview({ days, onHeat }: { days: number; onHeat: (p: { path: string; device: LensPageRow['device'] }) => void }) {
  const { d, err } = useLensRead<LensOverview>('lens_overview', { days });
  if (err) return <Notice tone="bad">{err}</Notice>;
  if (!d) return <Busy />;
  const t = d.totals;
  const ai = d.channels.filter((c) => c.group === 'ai').reduce((a, c) => a + c.sessions, 0);
  const top = Math.max(1, ...d.channels.map((c) => c.sessions));
  const tile = (k: string, v: string | number, s?: string) => (
    <View key={k} style={{ flexGrow: 1, width: '45%', backgroundColor: color.field, borderRadius: 12, padding: space.md }}>
      <Text style={type.small}>{k}</Text><Text style={[type.h2, { marginTop: 0, marginBottom: 0 }]}>{v}</Text>{s ? <Text style={type.small}>{s}</Text> : null}
    </View>);
  return (
    <View style={{ gap: space.md }} testID="lens-tiles">
      <Wrap>{tile('Page views', t.views, `${t.sessions} visits`)}{tile('Rage clicks', t.rage)}{tile('Dead clicks', t.dead)}{tile('Read on average', `${t.avg_depth}%`, 'of the page')}</Wrap>
      <Card>
        <H3>Where people get stuck</H3>
        {d.pages.length ? d.pages.map((p) => (
          <View key={`${p.path}|${p.device}`} style={{ paddingVertical: space.xs }}>
            <Text style={[type.body, { color: color.ink }]}>{pageName(p)}</Text>
            <Row style={{ flexWrap: 'wrap' }}><Tag tone="red" label={`${p.rage} rage`} /><Tag label={`${p.dead} dead`} /><Lnk label="Heat map" onPress={() => onHeat({ path: p.path, device: p.device })} /></Row>
          </View>)) : <Small>No rage or dead clicks in this period.</Small>}
      </Card>
      <Card>
        <H3>Where visits came from</H3>
        {ai > 0 ? <Text testID="lens-ai" style={type.body}><Bold>{ai}</Bold> from AI answer engines ({Math.round((ai / Math.max(d.sessions, 1)) * 100)}%)</Text> : null}
        {d.channels.length ? d.channels.map((c) => (
          <View key={c.channel} style={{ paddingVertical: 4 }}>
            <Row><Text style={[type.body, { flex: 1 }]}>{c.label}</Text><Bold>{c.sessions}</Bold></Row>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: color.track }}><View style={{ height: 8, borderRadius: 4, width: `${Math.max(3, (c.sessions / top) * 100)}%`, backgroundColor: c.group === 'ai' ? color.red : color.muted }} /></View>
          </View>)) : <Small>No visits kept yet.</Small>}
      </Card>
    </View>
  );
}

function Recordings({ days }: { days: number }) {
  const [kind, setKind] = useState<'all' | 'any' | 'rage' | 'dead'>('any');
  const { d, err } = useLensRead<{ rows: LensRecRow[] }>('lens_recordings', { days, kind });
  const [open, setOpen] = useState<number | null>(null);
  const pick = useCallback((v: number) => setOpen(v), []);
  return (
    <View style={{ gap: space.md }} testID="lens-recordings">
      <Pick label="Show" value={kind} options={[['any', 'Trouble'], ['rage', 'Rage'], ['dead', 'Dead'], ['all', 'All']]} onChange={(k) => { setKind(k); setOpen(null); }} />
      {open ? <Replay view={open} onOpen={pick} onClose={() => setOpen(null)} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : !d ? <Busy /> : d.rows.length === 0 ? <Small>No recordings in this period.</Small> : newestFirst(d.rows, 'at').map((r) => (
        <Card key={r.view} onPress={() => setOpen(r.view)} testID="lens-rec">
          <Text style={[type.body, { color: color.ink }]}>{pageName(r)}</Text>
          <Small>{r.who}{r.city ? `, ${r.city}` : ''} · {r.channel} · {agoWords(r.at)} · {r.seconds}s · read {r.depth}%</Small>
          <Row>{r.rage > 0 ? <Tag tone="red" label={`${r.rage} rage`} /> : null}{r.dead > 0 ? <Tag label={`${r.dead} dead`} /> : null}</Row>
        </Card>))}
    </View>
  );
}

function HeatTab({ days, focus }: { days: number; focus: { path: string; device: LensPageRow['device'] } | null }) {
  const { d, err } = useLensRead<{ pages: LensPageRow[] }>('lens_pages', { days });
  const first = d?.pages.find((p) => p.path === focus?.path && p.device === focus?.device) ?? d?.pages.find((p) => p.has_copy) ?? d?.pages[0];
  const [key, setKey] = useState('');
  const [layer, setLayer] = useState<'clicks' | 'rage' | 'dead' | 'scroll'>('clicks');
  const cur = key || (first ? `${first.path}|${first.device}` : '');
  const [path, device] = cur.split('|') as [string, LensPageRow['device']];
  const heatR = useLensRead<LensHeat>('lens_heatmap', path ? { path, device, days } : { path: '/', device: 'desktop', days });
  const copyR = useLensRead<LensCopy>('lens_snapshot', path ? { path, device } : { path: '/', device: 'desktop' });
  if (err) return <Notice tone="bad">{err}</Notice>;
  if (!d) return <Busy />;
  if (!d.pages.length) return <Small>No page views kept yet for this period.</Small>;
  const heat = heatR.d, copy = copyR.d;
  return (
    <View style={{ gap: space.md }} testID="lens-heatmaps">
      <Pick label="Page" value={cur} options={d.pages.slice(0, 40).map((p) => [`${p.path}|${p.device}`, `${pageName(p)} (${p.views})`] as [string, string])} onChange={setKey} testID="lens-page-pick" />
      <Pick label="Show" value={layer} options={[['clicks', 'Clicks'], ['rage', 'Rage clicks'], ['dead', 'Dead clicks'], ['scroll', 'How far they read']]} onChange={setLayer} />
      {heatR.err ? <Notice tone="bad">{heatR.err}</Notice> : !heat || !copy ? <Busy /> : (
        <>
          <Small>{heat.views} views · {heat.clicks} clicks · {heat.rage} rage · {heat.dead} dead · {DEVICE_WORDS[heat.device]}</Small>
          {copy.html ? <Stage html={copy.html} vw={copy.vw ?? 1280} vh={copy.vh ?? 800} height={Math.max(heat.doc_h ?? 0, copy.doc_h ?? 0, copy.vh ?? 600)} heat={heat} layer={layer} />
            : <Small testID="lens-no-copy">No copy of this page yet. One is taken the next time a visitor opens it.</Small>}
          {heat.targets.map((t) => <Row key={t.sel} style={{ flexWrap: 'wrap' }}><Text style={[type.small, { flexShrink: 1 }]}>{t.sel}</Text><Bold>{t.n}</Bold>{t.r > 0 ? <Tag tone="red" label={`${t.r} rage`} /> : null}{t.d > 0 ? <Tag label={`${t.d} dead`} /> : null}</Row>)}
        </>)}
    </View>
  );
}

export const LensPanel: ClientComp = () => {
  const [tab, setTab] = useState<Tab>('overview');
  const [days, setDays] = useState(7);
  const [focus, setFocus] = useState<{ path: string; device: LensPageRow['device'] } | null>(null);
  return (
    <View testID="lens" style={{ gap: space.md }}>
      <View testID="lens-tabs"><SegTabs current={tab} onPick={setTab} items={[{ key: 'overview', label: 'Overview' }, { key: 'recordings', label: 'Recordings' }, { key: 'heat', label: 'Heat maps' }]} /></View>
      <Pick label="Last" value={days} options={DAYS} onChange={setDays} />
      {tab === 'overview' ? <Overview days={days} onHeat={(p) => { setFocus(p); setTab('heat'); }} /> : tab === 'recordings' ? <Recordings days={days} /> : <HeatTab days={days} focus={focus} />}
    </View>
  );
};

/** Watch page (REQ-1097): the page a live visitor has open now. Starting it tells their browser to send a frame every 2 seconds;
 *  it stops when this closes or after 10 minutes. */
export function WatchPage({ session, who, onClose }: { session: string; who: string; onClose: () => void }) {
  const { lensRead, lensDo } = useLens();
  const [html, setHtml] = useState<string | null>(null);
  const [pos, setPos] = useState<LensFrame['pos'] | null>(null);
  const [state, setState] = useState<'wait' | 'live' | 'ended'>('wait');
  const [err, setErr] = useState('');
  const since = useRef(-1);
  const go = useRef(false);
  const poll = useCallback(async () => {
    if (!go.current) return;
    try {
      const f = await lensRead<LensFrame>('lens_frame', { session, since: since.current });
      if (!f.watching) { setState('ended'); return; }
      if (f.waiting || f.seq === undefined) { setState('wait'); return; }
      if (f.html) { since.current = f.seq; setHtml(f.html); }
      if (f.pos) setPos(f.pos);
      setState(f.stale ? 'wait' : 'live');
    } catch (e) { setErr(sentence(e, 'Could not load')); }
  }, [lensRead, session]);
  useEffect(() => {
    let alive = true;
    lensDo('lens_watch', { session }).then(() => { if (alive) { go.current = true; void poll(); } }).catch((e: unknown) => { if (alive) setErr(sentence(e, 'That did not work')); });
    const renew = setInterval(() => void lensDo('lens_watch', { session }).catch(() => undefined), 5 * 60_000);
    return () => { alive = false; go.current = false; clearInterval(renew); void lensDo('lens_unwatch', { session }).catch(() => undefined); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  usePoll(() => void poll(), 2000);
  const push = useMemo(() => (pos ? { sy: pos.sy, cx: pos.cx, cy: pos.cy } : null), [pos]);
  return (
    <View testID="lens-watch" style={{ gap: space.sm, backgroundColor: color.field, borderRadius: 12, padding: space.md }}>
      <Row style={{ flexWrap: 'wrap' }}><Bold>{who}</Bold><Tag tone={state === 'live' ? 'red' : 'light'} label={state === 'live' ? 'Live' : state === 'ended' ? 'Stopped' : 'Connecting'} /><Button label="Stop watching" variant="ghost" size="sm" onPress={onClose} /></Row>
      {err ? <Notice tone="bad">{err}</Notice> : html && pos ? <Stage html={html} vw={pos.vw} vh={pos.vh} height={pos.vh} push={push} />
        : <Small testID="lens-watch-wait">{state === 'ended' ? 'The watch ended.' : 'Connecting to the visitor’s page. This takes up to 10 seconds.'}</Small>}
    </View>
  );
}
