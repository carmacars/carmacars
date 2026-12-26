import { useEffect, useState } from 'react';
import { Dimensions, Image, PixelRatio, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { captureScreen } from 'react-native-view-shot';
import { TOUCH, color, font, radius, space, textSize, type } from '@/theme';
import { Icon } from '@/ui/icons';
import { Button, Notice } from '@/ui/kit';
import { Nothing } from '@/ui/look';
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
  const [more, setMore] = useState(false);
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
        <Nothing icon="tick" title={`${sent.number} is sent`} body={`The Admins see it with the page, your phone and its last errors. ${sent.blocks ? 'They are alerted now. ' : ''}You can follow its status in My bug reports.`} />
        <Button label="Close" onPress={() => setOpen(false)} />
        <Button label="My bug reports" variant="ghost" onPress={mine} testID="bug-report-mine" />
      </>) : (<View testID="bug-report-form" style={{ gap: 18 }}>
        <Area label="What happened?" need value={happened} onChange={setHappened} rows={4} max={4000} testID="bug-report-happened" note={left > 0 ? `${left} more characters` : 'Thank you'}
          placeholder="What you did and what you saw" />
        <View>
          <Text style={s.label} accessibilityRole="header">How bad is it? <Text style={{ color: color.red }}>*</Text></Text>
          <View accessibilityRole="radiogroup" style={s.group}>
            {/* list: the four severities as radio buttons, as on the site */}
            {SEVERITIES.map(([k, l], i) => (
              <Pressable key={k} accessibilityRole="radio" accessibilityLabel={l} accessibilityState={{ checked: severity === k }} onPress={() => setSeverity(k)} style={({ pressed }) => [s.radio, i > 0 && s.line, pressed && { opacity: 0.6 }]} testID={`bug-report-sev-${k}`}>
                <Text style={[type.body, { flex: 1, minWidth: 0, color: color.ink }, severity === k && { fontFamily: font.semi }]}>{l}</Text>
                <View style={[s.dot, severity === k && s.dotOn]}>{severity === k ? <Icon name="tick" size={14} tint={color.white} stroke={3} /> : null}</View>
              </Pressable>
            ))}
          </View>
        </View>
        <View>
          <Text style={s.label}>Pictures ({pics.length} of {MAX_SHOTS})</Text>
          <View style={s.pics}>
            {pics.map((x, i) => (
              <View key={x.uri} style={s.pic}>
                <Image source={{ uri: x.uri }} style={StyleSheet.absoluteFill} accessibilityLabel={x.auto ? 'Picture of this page' : `Picture ${i + 1}`} resizeMode="cover" />
                <Pressable accessibilityRole="button" accessibilityLabel="Remove" onPress={() => setPics((cur) => cur.filter((_, j) => j !== i))} style={s.off}><View style={s.offIn}><Icon name="close" size={14} tint={color.white} stroke={2.4} /></View></Pressable>
              </View>
            ))}
            {pics.length < MAX_SHOTS ? (<>
              <Pressable accessibilityRole="button" accessibilityLabel="Add a picture" onPress={() => void choose()} testID="bug-report-file" style={({ pressed }) => [s.pic, s.add, pressed && { opacity: 0.6 }]}><Icon name="image" size={26} /><Text style={s.addT}>Add a picture</Text></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Capture my screen" onPress={() => void grabScreen()} style={({ pressed }) => [s.pic, s.add, pressed && { opacity: 0.6 }]}><Icon name="camera" size={26} /><Text style={s.addT}>Capture my screen</Text></Pressable>
            </>) : null}
          </View>
        </View>
        {more || expected || steps ? (<>
          <Area label="What did you expect?" value={expected} onChange={setExpected} rows={2} max={2000} testID="bug-report-expected" />
          <Area label="Steps to make it happen again (optional)" value={steps} onChange={setSteps} rows={3} max={4000} placeholder={'1. Open ...\n2. Press ...'} testID="bug-report-steps" />
        </>) : <Pressable accessibilityRole="button" onPress={() => setMore(true)} testID="bug-report-more" style={[s.group, s.radio]}><Icon name="plus" size={20} /><Text style={[type.body, { flex: 1, minWidth: 0, color: color.ink }]}>What you expected, and the steps</Text></Pressable>}
        <View>
          {error ? <View testID="bug-report-error"><Notice tone="bad">{error}</Notice></View> : null}
          <Button label={busy === 'send' ? 'Sending…' : 'Send report'} busy={busy === 'send'} onPress={() => void send()} testID="bug-report-send" />
          <Text style={s.fine}>This page, your phone and its recent errors are attached. Passwords are hidden in the picture.</Text>
          <Button label="My bug reports" variant="ghost" onPress={mine} style={{ marginBottom: 0 }} />
        </View>
      </View>)}
    </Sheet>
  </>);
};

function Area({ label, need, value, onChange, rows, max, placeholder, testID, note }: { label: string; need?: boolean; value: string; onChange: (v: string) => void; rows: number; max: number; placeholder?: string; testID?: string; note?: string }) {
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8 }}><Text style={s.label}>{label}{need ? <Text style={{ color: color.red }}> *</Text> : null}</Text>{note ? <Text style={[s.fine, { marginTop: 0 }]}>{note}</Text> : null}</View>
      <TextInput value={value} onChangeText={onChange} multiline maxLength={max} placeholder={placeholder} placeholderTextColor={color.mark} accessibilityLabel={label}
        style={[s.area, { minHeight: Math.max(TOUCH, rows * 22 + space.lg) }]} textAlignVertical="top" testID={testID} />
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontFamily: font.semi, fontSize: textSize.sub, lineHeight: 20, color: color.ink, marginBottom: 8 },
  fine: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: color.groupedText, marginTop: 4, textAlign: 'center' },
  area: { ...type.body, color: color.ink, borderRadius: radius.lg, padding: 14, backgroundColor: color.grouped },
  group: { borderRadius: radius.lg, backgroundColor: color.grouped, overflow: 'hidden' },
  radio: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 8 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.onDarkStrong },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: color.groupedMark, alignItems: 'center', justifyContent: 'center' },
  dotOn: { borderColor: color.red, backgroundColor: color.red },
  pics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pic: { width: 98, height: 128, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: color.hair },
  add: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8, backgroundColor: color.grouped },
  addT: { fontFamily: font.medium, fontSize: textSize.xs, lineHeight: 17, color: color.ink, textAlign: 'center' },
  off: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  offIn: { width: 26, height: 26, borderRadius: 13, backgroundColor: color.scrimDark, alignItems: 'center', justifyContent: 'center' }
});
