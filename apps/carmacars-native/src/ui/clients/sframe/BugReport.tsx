import { useEffect, useState } from 'react';
import { Dimensions, Image, PixelRatio, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { captureScreen } from 'react-native-view-shot';
import { color, radius, space, TOUCH, type } from '@/theme';
import { Button, Notice, Small } from '@/ui/kit';
import { useApp } from '@/app-state';
import { APP_VERSION } from '@/native';
import type { ActResult } from '@/api/portal';
import type { ClientComp } from '../types';
import { Sheet } from '../common/parts';
import { pickPhotos } from '../common/pick';
import { HeadButton } from './parts';
import { MAX_SHOTS, MAX_SHOT_BYTES, MIN_HAPPENED, SEVERITIES, type Severity } from './web';

// features/bug-report/BugReport.tsx#BugReportButton: "Report a bug" in the frame of the Admin and every staff portal.
// Pressing it takes a picture of the screen first (react-native-view-shot), then opens the form with the same fields,
// rules and words. It goes to the website's own /api/bug-report (sframe.bugReport through portal.upload, the pictures as
// files), so the Admins see it in Admin > Bug reports. What goes with it: the page, the phone (screen, app version,
// system, language, time zone, connection) and the last 50 errors and warnings the app wrote. What the app cannot send:
// failed calls (the website's ring also records them), and masked fields in the picture (it is the screen as shown).
type Pic = { uri: string; name: string; type: string; auto: boolean };
type LogEntry = { at: string; kind: 'error' | 'warn'; msg: string };

// the app's last 50 errors and warnings, in memory only, installed with the first button (the server redacts them again)
const ring: LogEntry[] = [];
let installed = false;
function installRing() {
  if (installed) return;
  installed = true;
  for (const kind of ['error', 'warn'] as const) {
    const orig = console[kind].bind(console); // eslint-disable-line no-console
    console[kind] = (...args: unknown[]) => { // eslint-disable-line no-console
      try {
        const msg = args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ').slice(0, 300);
        ring.push({ at: new Date().toISOString(), kind, msg });
        if (ring.length > 50) ring.splice(0, ring.length - 50);
      } catch { /* never stop the app's own logging */ }
      orig(...args);
    };
  }
}

async function shotOfScreen(): Promise<Pic | null> {
  try { return { uri: await captureScreen({ format: 'jpg', quality: 0.8, result: 'tmpfile' }), name: 'shot.jpg', type: 'image/jpeg', auto: true }; } catch { return null; }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const BugReportButton: ClientComp<{ portal: 'admin' | 'staff' | 'field'; mineHref: string }> = ({ p, ctx }) => {
  const { api, online } = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'capture' | 'send' | null>(null);
  const [pics, setPics] = useState<Pic[]>([]);
  const [happened, setHappened] = useState('');
  const [expected, setExpected] = useState('');
  const [steps, setSteps] = useState('');
  const [severity, setSeverity] = useState<Severity | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ number: string; blocks: boolean } | null>(null);
  useEffect(() => { installRing(); }, []);
  const fieldPortal = p.portal === 'field' || ctx.path.startsWith('/staff/field');
  const add = (x: Pic[]) => setPics((cur) => [...cur, ...x].slice(0, MAX_SHOTS));

  const start = async () => {
    setError(null); setSent(null);
    setBusy('capture');
    const shot = await shotOfScreen();
    setBusy(null);
    setPics(shot ? [shot] : []);
    setOpen(true);
  };
  const grabScreen = async () => {
    setOpen(false);
    await wait(450);
    const shot = await shotOfScreen();
    setOpen(true);
    if (shot) add([{ ...shot, auto: false }]); else setError('The screen was not captured. Choose a picture instead.');
  };
  const choose = async () => {
    const r = await pickPhotos({ many: true, limit: MAX_SHOTS - pics.length, name: 'picture' });
    if (!r.ok) { if (r.text) setError(r.text); return; }
    if (r.files.some((f) => Math.floor((f.b64.length * 3) / 4) > MAX_SHOT_BYTES)) { setError('Each picture must be under 5 MB.'); return; }
    add(r.files.map((f) => ({ uri: f.uri, name: f.name, type: f.type, auto: false })));
  };

  const send = async () => {
    if (happened.trim().length < MIN_HAPPENED) { setError(`Describe what happened in at least ${MIN_HAPPENED} characters.`); return; }
    if (!severity) { setError('Choose how bad it is.'); return; }
    setBusy('send'); setError(null);
    const win = Dimensions.get('window'); const scr = Dimensions.get('screen');
    const opts = Intl.DateTimeFormat().resolvedOptions();
    const report = JSON.stringify({
      happened, expected, steps, severity, portal: fieldPortal ? 'field' : p.portal, page: ctx.path, auto_shot: pics[0]?.auto === true, logs: ring.slice(),
      context: { viewport: `${Math.round(win.width)}x${Math.round(win.height)}`, screen: `${Math.round(scr.width)}x${Math.round(scr.height)}`, dpr: PixelRatio.get(), device: 'phone or tablet',
        browser: `CarmaCars app ${APP_VERSION}`, platform: `${Platform.OS} ${String(Platform.Version)}`, language: opts.locale, timezone: opts.timeZone, online, title: '',
        tab: new URLSearchParams(ctx.path.split('?')[1] ?? '').get('tab') ?? '', capture: pics[0]?.auto ? 'page' : pics.length ? 'upload' : 'none', popup: '' }
    });
    const r = (await api.form('portal.upload', () => {
      const f = new FormData();
      f.append('action', 'sframe.bugReport');
      f.append('p', JSON.stringify({ report }));
      // React Native's FormData takes a file as { uri, name, type }
      pics.forEach((x, i) => f.append(`shot${i}`, { uri: x.uri, name: `shot-${i + 1}.jpg`, type: x.type } as unknown as Blob));
      return f;
    })) as unknown as ActResult<{ number?: string }>;
    setBusy(null);
    if (!r.ok) { setError(r.message || 'The report was not sent. Try again.'); return; }
    setSent({ number: r.data?.number ?? 'your report', blocks: severity === 'blocks_work' });
    setHappened(''); setExpected(''); setSteps(''); setSeverity(''); setPics([]);
  };

  const left = MIN_HAPPENED - happened.trim().length;
  const mine = () => { setOpen(false); ctx.open(p.mineHref); };
  return (<>
    <HeadButton g="bug" label={busy === 'capture' ? 'Capturing…' : 'Report a bug'} onPress={() => void start()} disabled={busy === 'capture'} testID="bug-report-open" />
    <Sheet open={open} title={sent ? `Thank you: ${sent.number} is sent` : 'Report a bug'} onClose={() => setOpen(false)} testID="bug-report-dialog">
      {sent ? (<>
        <Text style={[type.body, { marginBottom: space.md }]}>The Admins see it with the page, your phone and its last errors. {sent.blocks ? 'They are alerted now.' : ''} You can follow its status in My bug reports.</Text>
        <View style={s.acts}>
          <Button label="My bug reports" variant="outline" onPress={mine} testID="bug-report-mine" style={s.btn} />
          <Button label="Close" onPress={() => setOpen(false)} style={s.btn} />
        </View>
      </>) : (<View testID="bug-report-form">
        <Small style={{ marginBottom: space.md }}>This page, your phone and its recent errors are attached. Passwords are hidden in the picture.</Small>
        <Area label="What happened?" need value={happened} onChange={setHappened} rows={4} max={4000} testID="bug-report-happened"
          placeholder="What you did, what you saw (an error message, a wrong number, a button that does nothing)" />
        <Small style={{ marginTop: -space.sm, marginBottom: space.md }}>{left > 0 ? `${left} more characters` : 'Thank you'}</Small>
        <Area label="What did you expect?" value={expected} onChange={setExpected} rows={2} max={2000} testID="bug-report-expected" />
        <Area label="Steps to make it happen again (optional)" value={steps} onChange={setSteps} rows={3} max={4000} placeholder={'1. Open ...\n2. Press ...'} testID="bug-report-steps" />
        <Text style={[type.label, { marginBottom: space.xs }]} accessibilityRole="header">How bad is it? <Text style={{ color: color.red }}>*</Text></Text>
        <View accessibilityRole="radiogroup" style={{ marginBottom: space.md }}>
          {SEVERITIES.map(([k, l]) => (
            <Pressable key={k} accessibilityRole="radio" accessibilityLabel={l} accessibilityState={{ checked: severity === k }} onPress={() => setSeverity(k)} style={s.radio} testID={`bug-report-sev-${k}`}>
              <View style={[s.dot, severity === k && s.dotOn]}>{severity === k ? <View style={s.dotIn} /> : null}</View>
              <Text style={type.body}>{l}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={[type.label, { marginBottom: space.xs }]}>Pictures ({pics.length} of {MAX_SHOTS})</Text>
        <View style={s.pics}>
          {pics.map((x, i) => (
            <View key={x.uri} style={s.pic}>
              <Image source={{ uri: x.uri }} style={s.thumb} accessibilityLabel={x.auto ? 'Picture of this page' : `Picture ${i + 1}`} resizeMode="cover" />
              <Button label="Remove" variant="outline" onPress={() => setPics((cur) => cur.filter((_, j) => j !== i))} style={{ marginBottom: 0 }} />
            </View>
          ))}
        </View>
        <View style={s.acts}>
          <Button label="Add a picture" variant="outline" disabled={pics.length >= MAX_SHOTS} onPress={() => void choose()} testID="bug-report-file" style={s.btn} />
          <Button label="Capture my screen" variant="outline" disabled={pics.length >= MAX_SHOTS} onPress={() => void grabScreen()} style={s.btn} />
        </View>
        {error ? <View style={{ marginTop: space.sm }} testID="bug-report-error"><Notice tone="bad">{error}</Notice></View> : null}
        <View style={[s.acts, { marginTop: space.md }]}>
          <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} style={s.btn} />
          <Button label="My bug reports" variant="outline" onPress={mine} style={s.btn} />
        </View>
        <Button label={busy === 'send' ? 'Sending…' : 'Send report'} busy={busy === 'send'} onPress={() => void send()} testID="bug-report-send" />
      </View>)}
    </Sheet>
  </>);
};

function Area({ label, need, value, onChange, rows, max, placeholder, testID }: { label: string; need?: boolean; value: string; onChange: (v: string) => void; rows: number; max: number; placeholder?: string; testID?: string }) {
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}{need ? <Text style={{ color: color.red }}> *</Text> : null}</Text>
      <TextInput value={value} onChangeText={onChange} multiline maxLength={max} placeholder={placeholder} placeholderTextColor={color.muted} accessibilityLabel={label}
        style={[s.area, { minHeight: Math.max(TOUCH, rows * 22 + space.md) }]} textAlignVertical="top" testID={testID} />
    </View>
  );
}

const s = StyleSheet.create({
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  btn: { flexGrow: 1, marginBottom: 0 },
  area: { ...type.body, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.sm, backgroundColor: color.field },
  radio: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  dotOn: { borderColor: color.red },
  dotIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  pics: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm },
  pic: { width: 104, alignItems: 'center', gap: 2 },
  thumb: { width: 104, height: 140, borderRadius: radius.sm, borderWidth: 1, borderColor: color.line, backgroundColor: color.track }
});
