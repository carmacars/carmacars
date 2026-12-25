// Mirrors web/src/features/phone/QuoButtons.tsx (ContactButtons, the Call button): the call rings the staff member's own
// mobile first and then the customer (the website's Twilio way, the same phone_call step), else Quo, else the phone's dialer.
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { color, radius, space, type } from '@/theme';
import { Button, Field } from '@/ui/kit';
import { useAct } from '../act';
import { Small } from './parts';
import { callPlan, callView, checkMyNumber, e164, prettyNumber, telHref, type CallAnswer, type CallView } from './web';

type Cfg = { quo?: boolean; from?: string | null; twilio?: boolean; twilio_why?: string | null };

export function ContactButtons({ phone, name, booking, testId = 'contact' }: { phone: string | null | undefined; name?: string | null; booking?: string | null; testId?: string }) {
  const act = useAct();
  const n = e164(phone);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<CallView | null>(null);
  const [mine, setMine] = useState('');
  const [mineErr, setMineErr] = useState<string | null>(null);
  if (!n) return phone ? <Small>{phone}</Small> : null;
  const who = name?.trim() || prettyNumber(n);
  const post = async (action: string, p: Record<string, unknown>) => {
    const r = await act<Record<string, unknown>>('fn', 'ops.phoneDo', { action, ...p });
    return r.ok ? ({ ok: true, ...(r.data as object) } as CallAnswer) : ({ ok: false, message: r.message, ...((r as { data?: object }).data ?? {}) } as CallAnswer);
  };
  const place = async () => {
    setBusy(true);
    const a = await post('phone_call', { number: n, ...(booking ? { booking_number: booking } : {}), ...(name ? { name } : {}) });
    setBusy(false);
    setView(callView(a, false));
  };
  const onCall = async () => {
    setSheet(true); setBusy(true); setView(null);
    const r = await act<Cfg>('fn', 'ops.phoneRead', { what: 'phone_buttons' });
    const cfg: Cfg = r.ok ? r.data : {};
    if (cfg.twilio) { await place(); return; }
    setBusy(false);
    setSheet(false);
    if (cfg.quo) {
      void post('phone_call_log', { number: n, ...(booking ? { booking_number: booking } : {}) });
      void Linking.openURL(callPlan(n, { quo: true, from: cfg.from, ua: 'iPhone' }).href);
      return;
    }
    void Linking.openURL(telHref(n));
  };
  const saveMine = async () => {
    const c = checkMyNumber(mine);
    if (!c.ok) { setMineErr(c.message); return; }
    setMineErr(null); setBusy(true);
    const r = await post('phone_my_number', { phone: c.e164 });
    if (r.ok === false) { setBusy(false); setMineErr(r.message ?? r.error ?? 'Your number was not saved. Try again.'); return; }
    await place();
  };
  return (
    <>
      <Button label="Call" variant="outline" onPress={() => void onCall()} testID={`${testId}-call`} />
      <Modal visible={sheet} transparent animationType="fade" onRequestClose={() => setSheet(false)}>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.lg, backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <View testID={`${testId}-call-sheet`} style={{ backgroundColor: color.white, borderRadius: radius.md, padding: space.lg, gap: space.sm }}>
            <Text style={type.label}>{`Call ${who}`}</Text>
            {busy || !view ? <Small>Starting the call...</Small>
              : view.kind === 'ringing' ? <Text testID="twilio-ringing" style={type.body}>{`Your phone${view.calling ? ` (${view.calling})` : ''} rings now. Answer it and we connect ${who}. They see the CarmaCars number. The call is noted on their history.`}</Text>
                : view.kind === 'ask_number' ? <View testID="my-number-form" style={{ gap: space.xs }}>
                  <Small>{view.message}</Small>
                  <Field label="Your mobile number" value={mine} onChangeText={(t) => { setMine(t); setMineErr(null); }} keyboardType="phone-pad" placeholder="(647) 555-0123" error={mineErr} testID="my-number"
                    help="Canadian or US mobile. It is saved to your profile, no code needed: each call rings it first, then connects the customer. Customers see the CarmaCars number, never yours." />
                  <Button label={busy ? 'Saving' : 'Save and call'} busy={busy} onPress={() => void saveMine()} testID="my-number-save" />
                </View>
                  : <Text testID="twilio-why" accessibilityRole="alert" style={[type.body, { color: color.red }]}>{view.message}</Text>}
            {view?.kind === 'problem' && !busy ? <Button label="Try again" variant="outline" onPress={() => void place()} testID="twilio-again" /> : null}
            {view?.kind === 'problem' && !busy ? <Button label="Use this phone" variant="outline" onPress={() => void Linking.openURL(telHref(n))} /> : null}
            <Button label="Done" onPress={() => setSheet(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}
