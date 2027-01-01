import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Button, Field, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientCtx } from '../types';
import { Pick } from '../ssales/parts';
import { CAR_UPDATES, type Addon, type Card } from './model';
import { Msg, PhotoPick, Seg, Step, Tick, useField, useRun, useWork, type Picked } from './parts';

// web/src/features/field-portal/Steps.tsx: the steps opened on a card. The clean check (tick and photo), the add-ons ticked
// as in the car, an update on a car needing service, the prep items with their uploads, and the listing photos in spare time.
// The database decides each again.
const why = (t: string | null) => (t ? <Small style={{ marginTop: -space.xs, marginBottom: space.sm }}>{t}</Small> : null);

export function CleanCheck({ c, ctx, onDone }: { c: Card; ctx: ClientCtx; onDone?: () => void }) {
  const [file, setFile] = useState<Picked | null>(null);
  const [clean, setClean] = useState(true);
  const [note, setNote] = useState('');
  const { pending, msg, run } = useRun(ctx);
  const send = useWork();
  const job = c.type === 'job' ? c.id : undefined;
  return (
    <Step testID="clean-check" title={c.clean?.moment === 'after_return' ? 'Post-trip cleaning: clean check' : c.type === 'clean' ? 'Is this car clean?' : 'Clean check before the pickup'}>
      <Seg label="Clean or not" value={clean ? 'y' : 'n'} set={(v) => setClean(v === 'y')} items={[['y', 'Clean'], ['n', 'Needs cleaning']]} />
      {!clean ? <Field label="What is not clean" value={note} maxLength={500} onChangeText={setNote} /> : null}
      <PhotoPick file={file} set={setFile} label="Take a photo of the car" testId="clean-photo" />
      <Button label={pending ? 'Saving' : 'Save the clean check'} busy={pending} disabled={!file} testID="clean-save"
        onPress={() => void run(() => send('clean_check', job ? { job, clean, note } : { vehicle: c.vehicle.id, clean, note }, file), 'Clean check saved.', onDone)} />
      {why(!file ? 'Choose the file first' : null)}
      <Msg m={msg} />
    </Step>
  );
}

export function AddonTicks({ addons, ctx }: { addons: Addon[]; ctx: ClientCtx }) {
  const { pending, msg, run } = useRun(ctx);
  const { act } = useField();
  return (
    <Step testID="addon-ticks" title={`Prepare: put each in the car, then tick (${addons.filter((a) => a.ticked).length} of ${addons.length})`}>
      {addons.map((a) => (
        <Tick key={a.id} on={a.ticked} disabled={pending} testID={`addon-${a.id}`} label={`${a.quantity} x ${a.name}`}
          onPress={() => void run(() => act('addon_tick', { id: a.id, ticked: !a.ticked }), !a.ticked ? `${a.name}: in the car.` : `${a.name}: not ticked.`)}>
          <Text style={type.body}><Text style={{ fontFamily: font.semi, color: color.ink }}>{a.quantity} x</Text> {a.name}</Text>
          {a.note ? <Small>{a.note}</Small> : null}
          {a.ticked && a.ticked_by ? <Small>Ticked by {a.ticked_by}</Small> : null}
        </Tick>))}
      <Small>The pickup waits until every add-on is ticked. If the trip must go without one, ask an Admin to override on the job.</Small>
      <Msg m={msg} />
    </Step>
  );
}

export function CarUpdate({ c, ctx }: { c: Card; ctx: ClientCtx }) {
  const [status, setStatus] = useState('taken_in');
  const [note, setNote] = useState('');
  const { pending, msg, run } = useRun(ctx);
  const { act } = useField();
  return (
    <Step testID="car-update" title="What happened with the car">
      <Pick label="Update" value={status} options={CAR_UPDATES} onChange={setStatus} />
      <Field label={`Note ${status === 'note' || status === 'waiting_parts' ? '' : '(optional)'}`} value={note} maxLength={500} onChangeText={setNote} placeholder="Which shop, what they said" />
      <Button label={pending ? 'Saving' : 'Send the update to Fleet'} busy={pending} onPress={() => void run(() => act('car_update', { vehicle: c.vehicle.id, status, note }), 'Fleet has your update.')} />
      <Small>Done the service? Use Add, then Service record, so the car and the money are right.</Small>
      <Msg m={msg} />
    </Step>
  );
}

export function PhotoStart({ c, ctx }: { c: Card; ctx: ClientCtx }) {
  const { pending, msg, run } = useRun(ctx);
  const { act } = useField();
  return (
    <Step>
      {c.missing && c.missing.length > 0 ? <Small>Missing: {c.missing.slice(0, 4).join('; ')}{c.missing.length > 4 ? ' and more' : ''}.</Small> : null}
      <Button label={pending ? 'Opening' : 'Take the listing photos'} busy={pending} testID="photo-start"
        onPress={() => void run(async () => { const r = await act<{ job: string }>('photo_start', { vehicle: c.vehicle.id }); if (r.ok) ctx.open(`/staff/field/jobs/${r.data.job}`); return r; }, 'Opening the photo shoot.')} />
      <Msg m={msg} />
    </Step>
  );
}

export function PrepItems({ c, ctx }: { c: Card; ctx: ClientCtx }) {
  const [open, setOpen] = useState<string | null>(null);
  const [file, setFile] = useState<Picked | null>(null);
  const [note, setNote] = useState('');
  const [exp, setExp] = useState('');
  const { pending, msg, run } = useRun(ctx);
  const send = useWork();
  return (
    <Step testID="prep-items">
      {c.note ? <Text style={[type.small, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi }}>From Fleet:</Text> {c.note}</Text> : null}
      {(c.items ?? []).map((i) => (
        <View key={i.code}>
          <Tick on={i.done} label={i.done ? `${i.label}, done` : i.label} testID={`prep-${i.code}`} onPress={() => { setOpen(open === i.code ? null : i.code); setFile(null); setNote(''); setExp(''); }}>
            <Text style={type.body}>{i.label}</Text>{i.done ? <Small>Done</Small> : null}
          </Tick>
          {open === i.code && !i.done ? (
            <View style={{ marginBottom: space.md }}>
              <PhotoPick file={file} set={setFile} pdf label={i.code === 'safety_certificate' ? 'Upload the safety certificate' : 'Add a photo or PDF (optional)'} />
              {i.code === 'safety_certificate' ? <WhenField label="Valid until" mode="date" value={exp} onChange={setExp} /> : null}
              <Field label="Note (optional)" value={note} maxLength={300} onChangeText={setNote} />
              <Button label={pending ? 'Saving' : 'Mark it done'} busy={pending} disabled={i.code === 'safety_certificate' && !file}
                onPress={() => void run(() => send('prep_item', { id: c.id, code: i.code, note, expires_on: exp || null }, file), `${i.label}: done.`, () => setOpen(null))} />
              {why(i.code === 'safety_certificate' && !file ? 'Choose the safety certificate file first' : null)}
              <Small>Spent money on it? Use Add: Money spent or Service record.</Small>
            </View>) : null}
        </View>))}
      <Msg m={msg} />
    </Step>
  );
}
