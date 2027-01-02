import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as Crypto from 'expo-crypto';
import { color, radius, space, TOUCH, type } from '@/theme';
import { useButtonPlace, useOnDark } from '@/ui/screen/place';
import { textOf } from '@/ui/screen/registry';
import type { SNode } from '@/shared';
import { Button, Field, Notice, Small, Words, Wrap } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import type { ClientComp, ClientCtx } from '../types';
import { placeCall } from '../sphone/voice';
import { callView, checkMyNumber, e164, prettyNumber, QUO_WEB, quoDial, quoMessage, sendProblem, type CallAnswer, type CallView } from './rules';
import { Sheet } from './parts';
import { useBarAct } from '@/ui/head';
import { portalPlan } from '@/logic/bar-map';

// features/phone/QuoButtons.tsx ContactButtons: Call and Text for one person, through the same staff phone handler the
// website's buttons call (/api/staff/phone, here through portal fns common.phoneRead and common.phonePost).
// Text opens the composer that sends from the CarmaCars number through Quo; Call opens Quo's app, rings the staff
// member's own mobile first (Program settings), or uses this phone. A number masked for Sales is called and texted only
// through the platform. The website's in-browser call is the app's own call (sphone/voice.ts placeCall), the same default.
const inBrowser = (c: Cfg | null | undefined): boolean => !c || !!c.browser || !!c.failed;
type Cfg = { quo: boolean; from: string | null; browser?: boolean; twilio?: boolean; twilio_why?: string | null; can_reveal?: boolean; failed?: boolean };
type Act = ReturnType<typeof usePortalAct>;
type Answer = Record<string, unknown> & { ok?: boolean; error?: string };
const isMasked = (s: string | null | undefined): boolean => !!s && s.includes('•');

/** The handler's answer and its status, as the website's fetch reads them. */
async function phone(act: Act, fn: 'common.phoneRead' | 'common.phonePost', p: Record<string, unknown>): Promise<{ status: number; body: Answer }> {
  const r = await act<{ status: number; body: Answer }>('fn', fn, p).catch(() => null);
  return r?.ok ? r.data : { status: 0, body: { error: r && !r.ok ? r.message : undefined } };
}
async function post(act: Act, action: string, p: Record<string, unknown>): Promise<Answer> {
  const r = await phone(act, 'common.phonePost', { action, ...p });
  if (r.status < 200 || r.status >= 300) throw new Error(sendProblem(r.status, r.body.error));
  return r.body;
}

let cfgP: Promise<Cfg> | null = null;
let cfgV: Cfg | null = null;
function useCfg(act: Act): Cfg | null {
  const [c, setC] = useState<Cfg | null>(cfgV);
  useEffect(() => {
    let live = true;
    cfgP ??= phone(act, 'common.phoneRead', { what: 'phone_buttons' })
      .then((r): Cfg => (r.status === 200 ? (r.body as unknown as Cfg) : { quo: false, from: null, failed: true }))
      .then((x) => { cfgV = x; if (x.failed) cfgP = null; return x; });
    void cfgP.then((x) => { if (live) setC(x); });
    return () => { live = false; };
  }, [act]);
  return c;
}
const newKey = () => { try { return Crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; } };
const openUrl = (u: string) => Linking.openURL(u).then(() => true, () => false);

const PhoneIcon = ({ c = color.ink }: { c?: string }) => <Svg width={18} height={18} viewBox="0 0 20 20"><Path fill={c} d="M6.6 2.5 4.4 3.1c-.8.2-1.3 1-1.2 1.8.6 6.1 5.7 11.2 11.8 11.8.8.1 1.6-.4 1.8-1.2l.6-2.2-3.4-1.5-1.5 1.6a9 9 0 0 1-4.6-4.6l1.6-1.5z" /></Svg>;
const BubbleIcon = ({ c = color.ink }: { c?: string }) => <Svg width={18} height={18} viewBox="0 0 20 20"><Path fill={c} d="M3.5 4.5h13v9h-7l-4 3v-3h-2z" /></Svg>;

export interface ContactProps { phone: string | null | undefined; name?: string | null; booking?: string | null; look?: 'buttons' | 'icons' | 'link'; inbox?: string | null;
  only?: 'call' | 'text'; testId?: string; className?: string; btnClass?: string; lead?: string | null; renter?: string | null }

/** The words of what the page put inside a link: drawn parts lose the link's colour and underline, so they are read out. */
const said = (n: ReactNode) => { const nodes = isValidElement<{ nodes?: SNode[] }>(n) ? n.props.nodes : Array.isArray(n) && (n[0] as SNode | undefined)?.t ? (n as unknown as SNode[]) : undefined; return nodes ? textOf(nodes) : n; };

/** A Call or Text control of the field job's black head (.fd-go) has no Text of its own: the renter's row and the bar do. */
const noText = (cls?: string) => !!cls?.split(' ').includes('fd-go');

/** A Call or Text control in the website's three looks: a pill with its icon, a round icon, or the number as a link. */
function Control({ kind, look, label, onPress, testID, children, quiet }: { kind: 'call' | 'text'; look: 'buttons' | 'icons' | 'link'; label: string; onPress: () => void; testID: string; children?: ReactNode; quiet?: boolean }) {
  const place = useButtonPlace();
  const dark = !!useOnDark();
  const inRow = place === 'row' ? s.inRow : place === 'hero' ? s.inHero : null;
  // on a black card (a driver's job) ink on black could not be read
  const tint = place === 'hero' || dark ? color.white : color.ink;
  const draw = (c: string) => (kind === 'call' ? <PhoneIcon c={c} /> : <BubbleIcon c={c} />);
  const icon = draw(tint);
  if (look === 'icons' || (look === 'link' && kind === 'text')) return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID} hitSlop={2} style={[s.icon, inRow]}>{draw(place === 'hero' ? color.white : color.ink) /* the round button is light even on a black card */}</Pressable>;
  if (look === 'link') return <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} testID={testID} style={s.link}><Words style={[type.body, { color: tint, textDecorationLine: 'underline', textDecorationColor: color.red }]}>{said(children)}</Words></Pressable>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID} style={({ pressed }) => [s.pill, quiet ? null : s.ghost, dark && !quiet ? { borderColor: color.onDarkStrong } : null, pressed && { backgroundColor: dark ? color.glass : color.field }]}>
      {icon}<Words style={[type.button, { color: tint }]}>{said(children)}</Words>
    </Pressable>
  );
}

type CallState = { busy?: boolean; view?: CallView };
type Ref = { lead?: string | null; renter?: string | null };
const refOf = (r: Ref) => ({ ...(r.lead ? { lead: r.lead } : {}), ...(r.renter ? { renter: r.renter } : {}) });
/** A call through the platform (the staff member's own mobile rings first), and the sheet's state; start() again places it once more. */
function usePlatformCall(act: Act, number: string, booking: string | null | undefined, name: string | null | undefined, masked: boolean, ref: Ref = {}) {
  const [st, setSt] = useState<CallState>({});
  const start = () => {
    setSt({ busy: true });
    void post(act, 'phone_call', { number, ...(booking ? { booking_number: booking } : {}), ...(name ? { name } : {}), ...refOf(ref) })
      .then((r) => setSt({ view: callView(r as CallAnswer, masked) }), (e: unknown) => setSt({ view: { kind: 'problem', message: e instanceof Error ? e.message : 'The call did not start. Try again in a moment.' } }));
  };
  return { st, start };
}

export const ContactButtons: ClientComp<ContactProps> = ({ p, kids, ctx }) => {
  const act = usePortalAct();
  const cfg = useCfg(act);
  return isMasked(p.phone) ? <Masked p={p} kids={kids} ctx={ctx} act={act} cfg={cfg} /> : <Plain p={p} kids={kids} ctx={ctx} act={act} cfg={cfg} />;
};
/** On a page about one person their Call and Text are in the screen's bar too, for the first person the page names. */
function useBarContact(ctx: ClientCtx, who: string | null, only: 'call' | 'text' | undefined, onCall: () => void, onText: () => void) {
  const on = !!who && !!portalPlan(ctx.path)?.main.includes('callthem');
  useBarAct('callthem', on && only !== 'text' ? { label: `Call ${who}`, onPress: onCall } : null);
  useBarAct('message', on && only !== 'call' ? { label: `Text ${who}`, onPress: onText } : null);
}
type Inner = { p: ContactProps; kids?: ReactNode; ctx: ClientCtx; act: Act; cfg: Cfg | null };

/** Sales: the masked number; Call and Text through the platform only. */
function Masked({ p, kids, ctx, act, cfg }: Inner) {
  const { phone: m0, name, booking, look = 'buttons', inbox, only, testId = 'contact', lead, renter } = p;
  const m = m0!;
  const [sheet, setSheet] = useState<null | 'text' | 'call'>(null);
  const call = usePlatformCall(act, m, booking, name, true, { lead, renter });
  const [shown, setShown] = useState<string | null>(null);
  const who = name?.trim() || m;
  const shownText = shown ?? (look === 'link' ? m : null);
  const reveal = async () => {
    const r = await phone(act, 'common.phoneRead', { what: 'phone_reveal', masked: m, ...(booking ? { booking } : {}), ...(name ? { name } : {}) });
    setShown(typeof r.body.display === 'string' ? r.body.display : r.body.error ?? 'Not revealed');
  };
  const onCall = () => { if (inBrowser(cfg)) { void placeCall({ number: m, booking, name, lead, renter }); return; } setSheet('call'); call.start(); };
  useBarContact(ctx, who, only, onCall, () => setSheet('text'));
  return (
    <Wrap style={{ alignItems: 'center' }}>
      {shownText ? <Text testID={`${testId}-masked`} style={[type.body, { color: color.ink }]} accessibilityHint="Hidden for Sales: call or text from here">{shownText}</Text> : null}
      {only !== 'text' ? <Control kind="call" look={look === 'link' ? 'icons' : look} label={`Call ${who}`} onPress={onCall} testID={`${testId}-call`}>{kids ?? 'Call'}</Control> : null}
      {only !== 'call' && !noText(p.btnClass) ? <Control kind="text" look={look} quiet label={`Text ${who}`} onPress={() => setSheet('text')} testID={`${testId}-text`}>Text</Control> : null}
      {cfg?.can_reveal && !shown ? <Button label="Reveal" variant="outline" onPress={() => void reveal()} testID={`${testId}-reveal`} /> : null}
      <Composer open={sheet === 'text'} act={act} ctx={ctx} n={m} who={who} booking={booking} from={cfg?.from ?? null} inbox={inbox} onClose={() => setSheet(null)} testId={testId} ref_={{ lead, renter }} name={name} />
      <TwilioSheet open={sheet === 'call'} act={act} who={who} state={call.st} again={call.start} onClose={() => setSheet(null)} testId={testId} />
    </Wrap>
  );
}

function Plain({ p, kids, ctx, act, cfg }: Inner) {
  const { phone: raw, name, booking, look = 'buttons', inbox, only, testId = 'contact' } = p;
  const n = e164(raw);
  const [sheet, setSheet] = useState<null | 'text' | 'call' | 'twilio'>(null);
  const tw = usePlatformCall(act, n ?? '', booking, name, false);
  const who = name?.trim() || (n ? prettyNumber(n) : '');
  const log = () => void post(act, 'phone_call_log', { number: n!, ...(booking ? { booking_number: booking } : {}) }).catch(() => undefined);
  const onCall = async () => {
    // r44: in the app itself when calls from the site are set up (the default), as the website's browser call
    if (inBrowser(cfg)) { void placeCall({ number: n!, booking, name }); return; }
    // through Twilio, the staff member's own mobile first (only when Program settings turn that way on)
    if (cfg?.twilio) { setSheet('twilio'); tw.start(); return; }
    // the Quo app; a phone without it gets the sheet: the Quo web app or this phone
    if (cfg?.quo) { log(); if (!(await openUrl(quoDial(n!, cfg.from)))) setSheet('call'); return; }
    void openUrl(`tel:${n}`);
  };
  const onText = () => { if (cfg?.quo) setSheet('text'); else void openUrl(`sms:${n}`); };
  useBarContact(ctx, n ? who : null, only, () => void onCall(), onText);
  if (!n) return raw ? <Text style={type.body}>{raw}</Text> : null;
  return (
    <Wrap style={{ alignItems: 'center' }}>
      {only !== 'text' ? <Control kind="call" look={look} label={`Call ${who}`} onPress={() => void onCall()} testID={look === 'link' ? testId : `${testId}-call`}>{kids ?? (look === 'link' ? prettyNumber(n) : 'Call')}</Control> : null}
      {only !== 'call' && !noText(p.btnClass) ? <Control kind="text" look={look} quiet label={`Text ${who}`} onPress={onText} testID={`${testId}-text`}>Text</Control> : null}
      <Composer open={sheet === 'text'} act={act} ctx={ctx} n={n} who={who} booking={booking} from={cfg?.from ?? null} inbox={inbox} onClose={() => setSheet(null)} testId={testId} />
      <CallSheet open={sheet === 'call'} n={n} who={who} why={cfg?.twilio_why ?? null} onClose={() => setSheet(null)} testId={testId} />
      <TwilioSheet open={sheet === 'twilio'} act={act} n={n} who={who} state={tw.st} again={tw.start} onClose={() => setSheet(null)} testId={testId} />
    </Wrap>
  );
}

function TwilioSheet({ open, act, who, state, again, onClose, testId, n }: { open: boolean; act: Act; who: string; state: CallState; again: () => void; onClose: () => void; testId: string; n?: string }) {
  const v = state.view;
  const asking = !state.busy && v?.kind === 'ask_number';
  return (
    <Sheet open={open} title={`Call ${who}`} onClose={onClose} testID={`${testId}-call-sheet`}>
      {state.busy || !v ? <Small>Starting the call...</Small>
        : v.kind === 'ringing' ? <Text accessibilityLiveRegion="polite" style={[type.body, { marginBottom: space.md }]} testID="twilio-ringing"><Text style={{ fontWeight: '700' }}>Your phone{v.calling ? ` (${v.calling})` : ''} rings now.</Text> Answer it and we connect {who}. They see the CarmaCars number. The call is noted on their history.</Text>
          : v.kind === 'ask_number' ? <MyNumberForm act={act} why={v.message} onSaved={again} />
            : <Notice tone="warn">{v.message}</Notice>}
      {!asking ? <View>
        {n && v?.kind === 'problem' && !state.busy ? <Button label="Open the Quo web app" variant="outline" onPress={() => void openUrl(QUO_WEB)} /> : null}
        {v?.kind === 'problem' && !state.busy ? <Button label="Try again" variant="outline" onPress={again} testID="twilio-again" /> : null}
        <Button label="Done" onPress={onClose} />
      </View> : null}
    </Sheet>
  );
}

/** No mobile of the caller's own on file: saved to their profile without a texted code, then the call is placed. */
function MyNumberForm({ act, why, onSaved }: { act: Act; why: string; onSaved: () => void }) {
  const [val, setVal] = useState('');
  const [st, setSt] = useState<{ busy?: boolean; err?: string }>({});
  const save = async () => {
    if (st.busy) return;
    const c = checkMyNumber(val);
    if (!c.ok) { setSt({ err: c.message }); return; }
    setSt({ busy: true });
    try {
      const r = await post(act, 'phone_my_number', { phone: c.e164 });
      if (r.ok === false) throw new Error(r.error ?? 'Your number was not saved. Try again.');
      onSaved();
    } catch (x) { setSt({ err: x instanceof Error ? x.message : 'Your number was not saved. Try again.' }); }
  };
  return (
    <View testID="my-number-form">
      <Text style={[type.body, { marginBottom: space.md }]} testID="my-number-why">{why}</Text>
      <Field label="Your mobile number" value={val} autoFocus keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" maxLength={25} placeholder="(647) 555-0123"
        help="Canadian or US mobile. It is saved to your profile, no code needed: each call rings it first, then connects the customer. Customers see the CarmaCars number, never yours."
        error={st.err} onChangeText={(t) => { setVal(t); if (st.err) setSt({}); }} testID="my-number" />
      <Button label={st.busy ? 'Saving' : 'Save and call'} busy={st.busy} onPress={() => void save()} testID="my-number-save" />
    </View>
  );
}

function Composer({ open, act, ctx, n, who, booking, from, inbox, onClose, testId, ref_ = {}, name }: { open: boolean; act: Act; ctx: ClientCtx; n: string; who: string; booking?: string | null; from: string | null; inbox?: string | null; onClose: () => void; testId: string; ref_?: Ref; name?: string | null }) {
  const [body, setBody] = useState('');
  const [state, setState] = useState<{ busy?: boolean; err?: string; sent?: string | null; note?: string }>({});
  // one key for this text, sent with every try: the database sends it once however often Send is pressed
  const key = useRef<string>(newKey());
  const send = async () => {
    if (!body.trim() || state.busy) return;
    setState({ busy: true });
    try {
      const r = await post(act, 'phone_compose', { number: n, body, key: key.current, ...(booking ? { booking_number: booking } : {}), ...(name ? { name } : {}), ...refOf(ref_) });
      if (r.ok === false) throw new Error(r.error ?? 'Not sent');
      setState({ sent: typeof r.thread_id === 'string' ? r.thread_id : null, note: typeof r.note === 'string' ? r.note : undefined });
    } catch (x) { setState({ err: x instanceof Error ? x.message : 'Not sent' }); }
  };
  const left = 1600 - body.length;
  return (
    <Sheet open={open} title={`Text ${who}`} onClose={onClose} testID={`${testId}-composer`}>
      {state.sent !== undefined ? (
        <View accessibilityLiveRegion="polite" testID="quo-sent">
          <Text style={[type.body, { marginBottom: space.md }]}><Text style={{ fontWeight: '700' }}>Sent</Text> from the CarmaCars number{from ? ` (${prettyNumber(from)})` : ''}. It is in {who}&apos;s conversation.{state.note ? ` ${state.note}` : ''}</Text>
          {inbox && state.sent ? <Button label="Open the conversation" variant="outline" onPress={() => { onClose(); ctx.open(`${inbox}${inbox.includes('?') ? '&' : '?'}inbox=phone&id=${state.sent}`); }} /> : null}
          <Button label="Done" onPress={onClose} />
        </View>
      ) : (
        <View>
          <Small style={{ marginBottom: space.sm }}>To {prettyNumber(n)}, from the CarmaCars number{from ? ` ${prettyNumber(from)}` : ''}{booking ? `, about ${booking}` : ''}.</Small>
          <Field label="The text" value={body} onChangeText={setBody} multiline maxLength={1600} autoFocus placeholder="Write the text. Sign it CarmaCars." testID="quo-body" />
          {left < 200 ? <Small style={{ marginBottom: space.sm }}>{`${left} characters left`}</Small> : null}
          {state.err ? <Notice tone="bad">{state.err}</Notice> : null}
          <Button label={state.busy ? 'Sending' : 'Send'} busy={state.busy} disabled={!body.trim()} hint={!body.trim() ? 'Type the message first' : undefined} onPress={() => void send()} testID="quo-send" />
          {!isMasked(n) ? <Button label="Open in the Quo app" variant="outline" onPress={() => void openUrl(quoMessage(n, from, body || undefined))} /> : null}
        </View>
      )}
    </Sheet>
  );
}

/** The Quo app did not open on this phone: the Quo web app, or this phone's own dialer. */
function CallSheet({ open, n, who, why, onClose, testId }: { open: boolean; n: string; who: string; why?: string | null; onClose: () => void; testId: string }) {
  return (
    <Sheet open={open} title={`Call ${who}`} onClose={onClose} testID={`${testId}-call-sheet`}>
      <Text style={[type.h2, { marginBottom: space.sm }]} testID="quo-call-number">{prettyNumber(n)}</Text>
      {why ? <Small style={{ marginBottom: space.sm }}>Calling through Quo: {why}</Small> : null}
      <Text style={[type.body, { marginBottom: space.md }]}>The Quo app did not open. Call from the Quo web app, or from this phone.</Text>
      <Button label="Open the Quo web app" onPress={() => void openUrl(QUO_WEB)} />
      <Button label="Use this phone" variant="outline" onPress={() => void openUrl(`tel:${n}`)} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  pill: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.pill, flexShrink: 1 },
  ghost: { borderWidth: 1.5, borderColor: color.ink },
  icon: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center', backgroundColor: color.white },
  link: { minHeight: TOUCH, justifyContent: 'center', flexShrink: 1 },
  // among a row's own buttons (screen/place.ts): the same quiet chip as they are
  inRow: { width: 40, height: 40, borderWidth: 0, backgroundColor: color.fill }, inHero: { width: 40, height: 40, borderWidth: 0, backgroundColor: color.glass }
});
