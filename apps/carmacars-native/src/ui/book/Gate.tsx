import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useApp } from '@/app-state';
import { getFlag, setFlag } from '@/native';
import { cleanCode, formatAsTyped, GATE_WHY, gateNumber, PASS_DAYS, type GateKind } from '@/logic/book/web';
import { color, font, radius, space, type } from '@/theme';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/book/parts';
import { BrandLoader } from '@/ui/loader';

// The phone number box (migration 0280; web/src/features/phone-gate): the car page's "See full availability" opens it.
// Signed in: no box (phoneGateStatus). Otherwise this phone keeps its own visitor id and, once a number was given, a
// pass for 90 days, like the website's cc_pg cookie. The server checks and saves the number (book.gate).
export interface GateRulesView { gallery: boolean; free_photos: number; dates: boolean; verify: boolean; allow_unverified: boolean }
const PASS = 'gate.pass'; const VID = 'gate.vid';
let passCache: boolean | null = null;
const subs = new Set<(v: boolean) => void>();

async function visitor(): Promise<string> {
  const v = await getFlag(VID);
  if (v) return v;
  const id = Crypto.randomUUID(); await setFlag(VID, id); return id;
}
async function readPass(): Promise<boolean> {
  if (passCache === null) passCache = Number(await getFlag(PASS)) > Date.now();
  return passCache;
}
async function remember() {
  passCache = true; subs.forEach((f) => f(true));
  await setFlag(PASS, String(Date.now() + PASS_DAYS * 86400_000));
}

export function usePhoneGate(rules: GateRulesView | null | undefined) {
  const { session } = useApp();
  const [pass, setPass] = useState(!!passCache);
  const [open, setOpen] = useState<{ kind: GateKind; go: () => void; cancel?: () => void } | null>(null);
  useEffect(() => { void readPass().then(setPass); subs.add(setPass); return () => { subs.delete(setPass); }; }, []);
  const passed = !!session || pass;
  const on = (kind: GateKind) => !!rules && !!rules[kind as 'gallery' | 'dates'];
  const ask = useCallback((kind: GateKind, go: () => void, cancel?: () => void) => { if (!on(kind) || passed) go(); else setOpen({ kind, go, cancel }); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rules, passed]);
  const sheet = open && rules ? <GateSheet kind={open.kind} rules={rules} onClose={() => { const c = open.cancel; setOpen(null); c?.(); }} onDone={() => { const go = open.go; void remember(); setOpen(null); go(); }} /> : null;
  return { passed, gated: (kind: GateKind) => on(kind) && !passed, ask, sheet };
}

/** The box (PhoneGateDialog.tsx): "What's your number?", one line, the number sent by itself at ten digits; with the code
 *  setting on, a 6-digit code by text first, also sent by itself. */
function GateSheet({ kind, rules, onDone, onClose }: { kind: GateKind; rules: GateRulesView; onDone: () => void; onClose: () => void }) {
  const { api, open } = useApp();
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [sent, setSent] = useState<{ phone: string; display: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'ok'>('idle');
  const [left, setLeft] = useState(0);
  const tried = useRef('');
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((n) => n - 1), 1000); return () => clearTimeout(t); }, [left]);
  const call = async (body: { action: 'code' | 'save'; phone: string; code?: string }) => {
    setState('busy');
    const r = await api.call('book.gate', { body: { action: body.action, phone: body.phone, code: body.code, gate: kind, vid: await visitor(), page: undefined } });
    return r;
  };
  const done = () => { setState('ok'); setTimeout(onDone, 450); };
  const save = async (p: string, c?: string) => {
    const r = await call({ action: 'save', phone: p, code: c });
    if (!r.ok) { tried.current = ''; setState('idle'); setErr(r.message); return; }
    done();
  };
  const sendCode = async (p: string) => {
    const r = await call({ action: 'code', phone: p });
    if (!r.ok) { tried.current = ''; setState('idle'); setErr(r.message); return; }
    if (r.data.noTexts) { await save(r.data.phone); return; }
    setState('idle'); setSent({ phone: r.data.phone, display: r.data.display ?? r.data.phone }); setCode(''); setStep('code'); setLeft(60);
  };
  const typed = (v: string) => {
    const f = formatAsTyped(v); setPhone(f); setErr('');
    if (f.replace(/\D/g, '').length < 10) { tried.current = ''; return; }
    const n = gateNumber(f);
    if (!n.ok) { setErr(n.message); return; }
    if (tried.current === n.phone || state === 'busy') return;
    tried.current = n.phone;
    if (rules.verify) void sendCode(n.phone); else void save(n.phone);
  };
  const mark = state === 'busy' ? <BrandLoader size="sm" /> : state === 'ok' ? <Text style={[type.label, { color: color.ok }]}>Thanks</Text> : null;
  return (
    <Sheet open onClose={onClose} label={step === 'code' ? 'Check your texts' : 'What’s your number?'}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} style={s.x} testID="phone-gate-close"><Icon name="close" size={24} /></Pressable>
      <Text accessibilityRole="header" style={s.title}>{step === 'code' ? 'Check your texts 📱' : 'What’s your number? 😉'}</Text>
      <Text style={[type.body, { textAlign: 'center', marginBottom: space.lg }]}>
        {step === 'code' && sent ? <>We texted a code to <Text style={{ fontFamily: font.semi, color: color.ink }}>{sent.display}</Text>.</> : GATE_WHY[kind]}</Text>
      <View style={[s.field, !!err && { borderColor: color.red }]}>
        {step === 'phone'
          ? <TextInput style={s.input} value={phone} onChangeText={typed} keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" autoFocus placeholder="(647) 555-1234"
              placeholderTextColor={color.quiet} editable={state !== 'ok'} accessibilityLabel="Mobile number" testID="phone-gate-number" />
          : <TextInput style={s.input} value={code} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" autoFocus placeholder="123456" maxLength={7}
              placeholderTextColor={color.quiet} editable={state !== 'ok'} accessibilityLabel="6-digit code" testID="phone-gate-code"
              onChangeText={(v) => { const x = v.replace(/[^\d\s-]/g, '').slice(0, 7); setCode(x); setErr(''); if (cleanCode(x) && sent && state !== 'busy') void save(sent.phone, x); }} />}
        <View style={s.state}>{mark}</View>
      </View>
      <Text accessibilityLiveRegion="polite" style={s.err} testID="phone-gate-error">{err}</Text>
      {step === 'code' && sent ? (
        <View style={s.links}>
          <Text style={[s.link, left > 0 && { color: color.muted, textDecorationLine: 'none' }]} accessibilityRole="button" disabled={left > 0} onPress={() => void sendCode(sent.phone)}>{left > 0 ? `New code in ${left} s` : 'Send a new code'}</Text>
          <Text style={s.link} accessibilityRole="button" onPress={() => { setStep('phone'); setErr(''); tried.current = ''; setState('idle'); }}>Another number</Text>
          {rules.allow_unverified ? <Text style={s.link} accessibilityRole="button" onPress={() => void (async () => { const r = await api.call('book.gate', { body: { action: 'save', phone: sent.phone, gate: kind, vid: await visitor(), code: undefined, page: undefined } }); if (r.ok) done(); else setErr(r.message); })()}>Skip the code</Text> : null}
        </View>) : null}
      <Text style={[s.link, { textAlign: 'center', marginTop: space.md, fontSize: 13 }]} accessibilityRole="link" onPress={() => open('/privacy')}>Privacy policy</Text>
    </Sheet>
  );
}

const s = StyleSheet.create({
  x: { position: 'absolute', right: 0, top: -space.sm, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  title: { fontFamily: font.displayHeavy, fontSize: 24, lineHeight: 29, color: color.black, textAlign: 'center', marginTop: space.lg, marginBottom: space.sm },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: color.black, borderRadius: radius.md, paddingHorizontal: space.lg },
  input: { flex: 1, minHeight: 60, fontFamily: font.semi, fontSize: 24, color: color.black, letterSpacing: 0.5, fontVariant: ['tabular-nums'] },
  state: { minWidth: 44, alignItems: 'flex-end' },
  err: { ...type.small, color: color.red, fontFamily: font.semi, minHeight: 20, marginTop: space.xs },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.lg },
  link: { ...type.small, color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red }
});
