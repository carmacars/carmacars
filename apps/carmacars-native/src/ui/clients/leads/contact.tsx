import { useRef, useState } from 'react';
import { Linking } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Button, Field, Notice, Small } from '@/ui/kit';
import { callView, checkMyNumber, phoneMasked, type CallAnswer, type CallView } from './model';
import { useRoute } from 'expo-router';
import { headOf, useBarAct } from '@/ui/head';
import { RowButton } from '../common/parts';
import { Sheet, useLeads } from './parts';

// The Call and Text buttons of a lead (web/src/features/phone/QuoButtons.tsx ContactButtons, the lead's own use). A masked
// number (Sales, REQ-613) is called and texted through the platform only: the app sends the masked digits and the lead,
// the server finds the real number. A full number (an Admin) calls with the phone's own dialer; Text sends from the
// CarmaCars number. onUsed runs when the button itself is pressed (the lead logs the contact).
export function ContactButtons({ phone, name, lead, only, onUsed, label = 'Call', before }: { /** REQ-1299: Claim and call: the claim first; false stops the call */ label?: string; before?: () => Promise<boolean>; phone: string; name?: string | null; lead: string; only: 'call' | 'text'; onUsed?: () => void }) {
  const { phone: post } = useLeads();
  const masked = phoneMasked(phone);
  const who = name?.trim() || phone;
  const [sheet, setSheet] = useState<null | 'call' | 'text'>(null);
  const [call, setCall] = useState<{ busy?: boolean; view?: CallView }>({});
  const start = async () => {
    setCall({ busy: true });
    const r = await post<CallAnswer>('phone_call', { number: phone, ...(name ? { name } : {}), lead });
    setCall({ view: r.ok ? callView(r.data, masked) : { kind: 'problem', message: r.message } });
  };
  const onCall = async () => {
    if (before && !(await before())) return;
    onUsed?.();
    if (!masked) { void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => undefined); return; }
    setSheet('call'); void start();
  };
  // the page of one lead has both in its bar, so not again on the page; Claim and call stays there too, because its words say it claims
  const one = /\/sales-leads\/[^/?]+/.test(headOf(useRoute().key).path ?? '');
  useBarAct(only === 'call' ? 'callthem' : 'message', one ? { label: `${only === 'call' ? label : 'Text'} ${who}`, onPress: only === 'call' ? () => void onCall() : () => { onUsed?.(); setSheet('text'); } } : null);
  if (only === 'call') return (<>
    {one && !before ? null : <RowButton label={label} variant={before ? undefined : 'outline'} onPress={() => void onCall()} hint={`Call ${who}`} testID="lead-call" />}
    <Sheet title={`Call ${who}`} open={sheet === 'call'} onClose={() => setSheet(null)} testID="lead-call-sheet">
      {call.busy || !call.view ? <Small>Starting the call...</Small>
        : call.view.kind === 'ringing' ? <Notice tone="ok">{`Your phone${call.view.calling ? ` (${call.view.calling})` : ''} rings now. Answer it and we connect ${who}. They see the CarmaCars number. The call is noted on their history.`}</Notice>
          : call.view.kind === 'ask_number' ? <MyNumber why={call.view.message} onSaved={() => void start()} />
            : <Notice tone="warn">{call.view.message}</Notice>}
      {call.view?.kind === 'problem' && !call.busy ? <Button label="Try again" variant="outline" onPress={() => void start()} testID="twilio-again" /> : null}
      {call.view?.kind !== 'ask_number' || call.busy ? <Button label="Done" onPress={() => setSheet(null)} /> : null}
    </Sheet>
  </>);
  return (<>
    {one ? null : <RowButton label="Text" variant="outline" onPress={() => { onUsed?.(); setSheet('text'); }} hint={`Text ${who}`} testID="lead-text" />}
    <Sheet title={`Text ${who}`} open={sheet === 'text'} onClose={() => setSheet(null)} testID="lead-composer">
      <Composer n={phone} who={who} lead={lead} name={name} onClose={() => setSheet(null)} />
    </Sheet>
  </>);
}

function Composer({ n, who, lead, name, onClose }: { n: string; who: string; lead: string; name?: string | null; onClose: () => void }) {
  const { phone: post } = useLeads();
  const [body, setBody] = useState('');
  const [st, setSt] = useState<{ busy?: boolean; err?: string; sent?: boolean; note?: string }>({});
  // one key for this text, sent with every try: the database sends it once however often Send is pressed
  const key = useRef(Crypto.randomUUID());
  const send = async () => {
    if (!body.trim() || st.busy) return;
    setSt({ busy: true });
    const r = await post<{ ok?: boolean; error?: string; note?: string }>('phone_compose', { number: n, body, key: key.current, ...(name ? { name } : {}), lead });
    if (!r.ok || r.data.ok === false) { setSt({ err: r.ok ? (r.data.error ?? 'Not sent') : r.message }); return; }
    setSt({ sent: true, note: typeof r.data.note === 'string' ? r.data.note : undefined });
  };
  if (st.sent) return (<>
    <Notice tone="ok">{`Sent from the CarmaCars number. It is in ${who}'s conversation.${st.note ? ` ${st.note}` : ''}`}</Notice>
    <Button label="Done" onPress={onClose} />
  </>);
  const left = 1600 - body.length;
  return (<>
    <Small>To {n}, from the CarmaCars number.</Small>
    <Field label="The text" value={body} onChangeText={setBody} multiline maxLength={1600} autoFocus placeholder="Write the text. Sign it CarmaCars." testID="quo-body" error={st.err} />
    {left < 200 ? <Small>{left} characters left</Small> : null}
    <Button label={st.busy ? 'Sending' : 'Send'} onPress={() => void send()} busy={st.busy} disabled={!body.trim()} testID="quo-send" />
    {!body.trim() ? <Small>Type the message first</Small> : null}
  </>);
}

/** No mobile of the caller's own on file: saved to their profile without a texted code, then the call is placed. */
function MyNumber({ why, onSaved }: { why: string; onSaved: () => void }) {
  const { phone: post } = useLeads();
  const [val, setVal] = useState('');
  const [st, setSt] = useState<{ busy?: boolean; err?: string }>({});
  const save = async () => {
    if (st.busy) return;
    const c = checkMyNumber(val);
    if (!c.ok) { setSt({ err: c.message }); return; }
    setSt({ busy: true });
    const r = await post<{ ok?: boolean; error?: string }>('phone_my_number', { phone: c.e164 });
    if (!r.ok || r.data.ok === false) { setSt({ err: r.ok ? (r.data.error ?? 'Your number was not saved. Try again.') : r.message }); return; }
    setSt({}); onSaved();
  };
  return (<>
    <Small>{why}</Small>
    <Field label="Your mobile number" value={val} onChangeText={(v) => { setVal(v); if (st.err) setSt({}); }} keyboardType="phone-pad" autoComplete="tel" maxLength={25} autoFocus placeholder="(647) 555-0123"
      help="Canadian or US mobile. It is saved to your profile, no code needed: each call rings it first, then connects the customer. Customers see the CarmaCars number, never yours." error={st.err} testID="my-number" />
    <Button label={st.busy ? 'Saving' : 'Save and call'} onPress={() => void save()} busy={st.busy} testID="my-number-save" />
  </>);
}
