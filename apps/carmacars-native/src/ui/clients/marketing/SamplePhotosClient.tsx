// Mirrors web/src/features/admin/SamplePhotosClient.tsx
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useAct } from '../act';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Field, Notice, Row, Small } from '@/ui/kit';
import { Muted, Pick, confirmThen, fileOf, pickPhoto, usePhotoUrl, type Picked } from './_ui';

// Admin > Settings > Sample photos (migration 0054): add a stock photo for a make and model, a make, or a body type;
// turn one off or delete it. Admin access: the addresses that may hold the Admin role.
const BODY: Array<[string, string]> = [['', 'Any body type'], ['sedan', 'Sedan'], ['suv', 'SUV'], ['truck', 'Pickup truck'], ['van', 'Van'], ['coupe', 'Coupe'], ['hatchback', 'Hatchback'], ['ev', 'Electric car']];

export const SampleUpload: ClientComp = ({ ctx }) => {
  const act = useAct();
  const [v, setV] = useState({ body_type: '', make: '', model: '', alt: '' });
  const [file, setFile] = useState<Picked | null>(null);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const [ok, setOk] = useState(false);
  const pick = async () => { const r = await pickPhoto(); if (r && 'problem' in r) setErr({ file: r.problem }); else if (r) { setFile(r); setErr({}); } };
  const submit = async () => {
    setPending(true);
    const r = await act('fn', 'marketing.uploadSamplePhoto', { ...v, ...(file ? { file: fileOf(file) } : {}) });
    setPending(false);
    if (!r.ok) { setErr({ ...(r.fieldErrors ?? {}), form: r.fieldErrors ? '' : r.message }); setOk(false); return; }
    setErr({}); setOk(true); setV({ body_type: '', make: '', model: '', alt: '' }); setFile(null); ctx.reload();
  };
  return (
    <View testID="sample-upload" accessibilityLabel="Add a sample photo">
      <Pick label="Body type" value={v.body_type} options={BODY} onChange={(x) => setV({ ...v, body_type: x })} testID="sample-body" />
      {err.body_type ? <Small style={{ color: color.red }}>{err.body_type}</Small> : null}
      <Field label="Make (optional)" value={v.make} onChangeText={(x) => setV({ ...v, make: x })} placeholder="Toyota" error={err.make} />
      <Field label="Model (optional)" value={v.model} onChangeText={(x) => setV({ ...v, model: x })} placeholder="RAV4" />
      <Field label="Description for screen readers (optional)" value={v.alt} onChangeText={(x) => setV({ ...v, alt: x })} placeholder="A white Toyota RAV4, front three-quarter view" />
      <Text style={[type.label, { marginBottom: space.xs }]}>Photo (JPEG or WebP, landscape)</Text>
      <Row style={{ marginBottom: space.md }}>
        <Button label={file ? 'Change the photo' : 'Choose the photo'} variant="outline" onPress={() => void pick()} testID="sample-file" />
        {file ? <Image source={{ uri: file.uri }} style={{ width: 60, height: 40, borderRadius: radius.sm }} contentFit="cover" /> : null}
      </Row>
      {err.file ? <Small style={{ color: color.red, marginBottom: space.sm }}>{err.file}</Small> : null}
      <Muted>The most specific photo wins: make and model, then make and body type, then body type. A car with none of these shows the built-in picture of its body type.</Muted>
      <Row>
        <Button label={pending ? 'Uploading' : 'Add the photo'} busy={pending} onPress={() => void submit()} testID="sample-add" />
        {ok ? <Small>Added. Cars that match now show it.</Small> : null}
      </Row>
      {err.form ? <Notice tone="bad">{err.form}</Notice> : null}
    </View>
  );
};

export const SampleRowActions: ClientComp<{ id: string; active: boolean }> = ({ p, ctx }) => {
  const act = useAct();
  const [pending, setPending] = useState(false);
  const run = async (name: string, args: Record<string, unknown>) => { setPending(true); await act('fn', name, args); setPending(false); ctx.reload(); };
  return (
    <Row>
      <Button label={p.active ? 'Turn off' : 'Turn on'} variant="outline" disabled={pending} onPress={() => void run('marketing.setSamplePhotoActive', { id: p.id, active: !p.active })} />
      <Button label="Delete" variant="outline" disabled={pending} onPress={() => confirmThen('Delete this sample photo?', () => void run('marketing.deleteSamplePhoto', { id: p.id }))} />
    </Row>
  );
};

export const SampleThumb: ClientComp<{ path: string; alt: string }> = ({ p }) => {
  const url = usePhotoUrl();
  return <Image source={{ uri: url(p.path) }} accessibilityLabel={p.alt} style={{ width: 120, height: 80, backgroundColor: color.track }} contentFit="cover" />;
};

export const AdminAccessForm: ClientComp<{ allowed: string[] }> = ({ p, ctx }) => {
  const act = useAct();
  const [text, setText] = useState(p.allowed.join('\n'));
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    setPending(true);
    const r = await act('fn', 'marketing.saveAdminAccess', { text });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  return (
    <View testID="admin-access-form" accessibilityLabel="Admin access">
      <Field label="Addresses that may be an Admin (one per line)" multiline numberOfLines={3} value={text} onChangeText={setText} autoCapitalize="none" keyboardType="email-address" testID="admin-access-emails" />
      <Row>
        <Button label={pending ? 'Saving' : 'Save'} variant="outline" busy={pending} onPress={() => void save()} />
        {msg ? <Small style={{ color: msg.ok ? color.body : color.red }}>{msg.text}</Small> : null}
      </Row>
    </View>
  );
};
