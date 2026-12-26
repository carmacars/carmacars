// Mirrors web/src/features/owner-stages/OwnerStageForms.tsx (AppointmentForm, VisitedForm).
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Appear, Button, Check, Field, Row } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { color, space } from '@/theme';
import type { ClientComp } from '../types';
import { useAct } from './lib';

// The owner pipeline: the owner's two records on the Ownership transfer stage. "I booked it" and "Transfer done".
const Err = ({ text }: { text: string }) => (text ? <Text accessibilityRole="alert" style={{ color: color.red }}>{text}</Text> : null);

export const AppointmentForm: ClientComp<{ vehicleId: string; finderUrl: string }> = ({ p, ctx }) => {
  const a = useAct<null>();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const [error, setError] = useState('');
  const save = () => {
    setError('');
    if (!day || !time) { setError('Enter the date and time of the appointment.'); return; }
    if (!place.trim()) { setError('Which ServiceOntario centre? Its name or address.'); return; }
    void a.fn('ownerStage', { vehicleId: p.vehicleId, op: 'appointment', at: `${day}T${time}`, place: place.trim() }, (r) => { if (!r.ok) { setError(r.message); return; } setOpen(false); ctx.reload(); });
  };
  return (
    <View testID="os-appointment" style={{ gap: space.sm }}>
      <Button label="Find a ServiceOntario centre" onPress={() => void Linking.openURL(p.finderUrl)} testID="os-finder" />
      <Button variant="outline" label="I booked it" onPress={() => setOpen(!open)} testID="os-booked-open" />
      {open ? <Appear><View style={{ gap: space.sm }}>
        <Row><WhenField label="Date" mode="date" value={day} onChange={setDay} testID="os-at" /><WhenField label="Time" mode="time" value={time} onChange={setTime} /></Row>
        <Field label="ServiceOntario centre" value={place} onChangeText={setPlace} maxLength={200} placeholder="Its name or address" testID="os-place" />
        <Button label={a.pending ? 'Saving' : 'Save my appointment'} busy={a.pending} onPress={save} testID="os-save" />
      </View></Appear> : null}
      <Err text={error} />
    </View>
  );
};

export const VisitedForm: ClientComp<{ vehicleId: string; payer: string }> = ({ p, ctx }) => {
  const a = useAct<null>();
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState('');
  const save = () => {
    setError('');
    if (!paid) { setError('Tick that the registry fees are paid.'); return; }
    void a.fn('ownerStage', { vehicleId: p.vehicleId, op: 'visited' }, (r) => { if (!r.ok) { setError(r.message); return; } ctx.reload(); });
  };
  return (
    <View testID="os-visited" style={{ gap: space.sm }}>
      <Check sw label={`The fees are paid. ${p.payer}.`} on={paid} onChange={setPaid} testID="os-fees" />
      <Button label={a.pending ? 'Saving' : 'Transfer done'} busy={a.pending} onPress={save} testID="os-visited-save" />
      <Err text={error} />
    </View>
  );
};
