import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Appear, Button, Card, Field, Row, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { t, TRANSFER_METHODS, type OwnerSteps } from './model';
import { Choice, useLeads, type Msg } from './parts';
import { stop } from '@/logic/stop';

// web/src/features/sales-leads/OwnerLeadSteps.tsx (REQ-692). An owner lead's three steps. Sales asks the owner by text, or
// enters what the owner said on the call.
type Step = 'meeting' | 'dropoff' | 'transfer';
const STEPS: Array<[Step, string, string]> = [
  ['meeting', 'Book a meeting', 'Ask for a day and time, or enter the time you agreed.'],
  ['dropoff', 'Set the car drop-off', 'Ask when and where, or enter the time and place.'],
  ['transfer', 'Pick the transfer method', 'Ask the owner to choose, or enter the method they chose.']
];
const stateOf = (k: Step, s: OwnerSteps): string | null => {
  const e = s[k];
  if (!e) return null;
  if (k === 'transfer' && e.method) return TRANSFER_METHODS.find(([v]) => v === e.method)?.[1] ?? e.method;
  // REQ-787: a meeting booked in Meetings (by Sales, or by the owner on their booking page), or cancelled there
  if (k === 'meeting' && e.cancelled_at) return `Cancelled ${stop(t(e.cancelled_at))}`;
  if (k === 'meeting' && e.at && e.meeting_id) return `${t(e.at)}, ${e.mode === 'phone' ? 'phone call' : 'video call'}. Everyone has the calendar invite.`;
  if (k === 'meeting' && e.link_sent_at && !e.at) return `Booking page emailed ${stop(t(e.link_sent_at))} Waiting for the owner to pick a time.`;
  if (e.at) return `${t(e.at)}${e.place ? `, ${e.place}` : ''}`;
  return e.asked_at ? `Asked by text ${stop(t(e.asked_at))} Waiting for the answer.` : null;
};

export const OwnerLeadSteps: ClientComp<{ lead: string; steps: OwnerSteps; portal?: '/admin' | '/staff' }> = ({ p: { lead, steps, portal = '/staff' }, ctx }) => {
  const leads = useLeads();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [open, setOpen] = useState<Step | null>(null);
  const [f, setF] = useState({ day: '', time: '', place: '', method: 'transfer' });
  const [page, setPage] = useState<string | null>(null);
  // REQ-787: the owner's own booking page, by a branded email; the address also comes back to paste in a text
  const sendPage = async () => {
    setPending(true);
    const r = await leads.meeting<{ url: string }>('meeting_lead_link', { lead });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: 'Booking page emailed to the owner.' } : { ok: false, text: r.message });
    if (r.ok) { setPage(r.data.url); ctx.reload(); }
  };
  const run = async (step: Step, mode: 'ask' | 'enter') => {
    const p: Record<string, unknown> = { lead, step, mode };
    if (mode === 'enter') {
      // the phone's own clock, as the website reads its datetime box in the browser
      if (step !== 'transfer') p.at = f.day ? new Date(`${f.day}T${f.time || '00:00'}`).toISOString() : '';
      if (step === 'dropoff') p.place = f.place;
      if (step === 'transfer') p.method = f.method;
    }
    setPending(true);
    const r = await leads.lead('lead_owner_step', p);
    setPending(false);
    setMsg(r.ok ? { ok: true, text: mode === 'ask' ? 'Text sent to the owner.' : 'Saved.' } : { ok: false, text: r.message });
    if (r.ok) { setOpen(null); ctx.reload(); }
  };
  return (
    <Card testID="owner-lead-steps">
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Owner steps</Text>
      {STEPS.map(([k, title, help], i) => {
        const st = stateOf(k, steps);
        return (
          <View key={k} testID={`owner-step-${k}`} style={{ marginBottom: space.md }}>
            <Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>{i + 1}. {title}.</Text> {help}</Text>
            {st ? <Text style={[type.small, { color: color.body, marginTop: space.xs }]} testID={`owner-step-${k}-state`}>{st}</Text> : null}
            <Wrap style={{ marginTop: space.sm }}>
              {k === 'meeting' ? <Button label="Book in Meetings" onPress={() => ctx.open(`${portal}/meetings?lead=${lead}`)} testID="owner-step-meeting-book" /> : null}
              {k === 'meeting' ? <Button label="Email the booking page" variant="outline" disabled={pending} onPress={() => void sendPage()} testID="owner-step-meeting-page" /> : null}
              <Button label="Ask by text" variant="outline" disabled={pending} onPress={() => void run(k, 'ask')} testID={`owner-step-${k}-ask`} />
              <Button label="Enter it myself" variant="outline" disabled={pending} onPress={() => setOpen(open === k ? null : k)} testID={`owner-step-${k}-enter`} />
            </Wrap>
            {k === 'meeting' && page ? <Text selectable style={[type.small, { color: color.body }]} testID="owner-step-meeting-url">The owner&apos;s page: {page}</Text> : null}
            {open === k ? (
              <Appear style={{ marginTop: space.sm }}>
                {k !== 'transfer' ? <Row style={{ alignItems: 'flex-start' }}>
                  <WhenField label="Day" mode="date" value={f.day} onChange={(v) => setF({ ...f, day: v })} />
                  <WhenField label="Time" mode="time" value={f.time} onChange={(v) => setF({ ...f, time: v })} />
                </Row> : null}
                {k === 'dropoff' ? <Field label="Place" value={f.place} onChangeText={(v) => setF({ ...f, place: v })} maxLength={200} /> : null}
                {k === 'transfer' ? <Choice label="Method" value={f.method} onChange={(v) => setF({ ...f, method: v })} options={TRANSFER_METHODS} /> : null}
                <Button label="Save" busy={pending} onPress={() => void run(k, 'enter')} testID={`owner-step-${k}-save`} />
              </Appear>
            ) : null}
          </View>
        );
      })}
      {msg ? <Text accessibilityLiveRegion="polite" style={[type.small, !msg.ok && { color: color.red }]}>{msg.text}</Text> : null}
    </Card>
  );
};
