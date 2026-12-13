// Mirrors web/src/features/admin/investor-library/LibraryUpload.tsx (LibraryUpload).
import { useState } from 'react';
import { Text } from 'react-native';
import { Appear, Button, Field, Row, Small } from '@/ui/kit';
import { color } from '@/theme';
import type { ClientComp } from '../types';
import { FileField, Pick, Sheet, useAct, type PickedFile } from './lib';

// Admin > Investors > Documents: add a document (a section, a title, a PDF or a deck link), or, with `item`, upload its new version.
export const LibraryUpload: ClientComp<{ kinds?: Array<{ key: string; label: string }>; item?: string; title?: string; testId: string }> = ({ p, ctx }) => {
  const a = useAct<{ item: string; version: number; told: number }>();
  const [open, setOpen] = useState(!p.item);
  const [kind, setKind] = useState(p.kinds?.[0]?.key ?? '');
  const [kindLabel, setKindLabel] = useState('');
  const [title, setTitle] = useState(p.title ?? '');
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<PickedFile | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = () => {
    setMsg(null);
    const fields: Record<string, string> = { title, link_url: link, note };
    if (p.item) fields.item = p.item; else { fields.kind = kind; if (kind === '_new') fields.kind_label = kindLabel; }
    void a.fn('investorLibrarySave', { fields, files: { file } }, (r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      setMsg({ ok: true, text: `Saved as version ${r.data.version}. ${r.data.told === 1 ? 'One investor was' : `${r.data.told} investors were`} told.` });
      if (p.item) setOpen(false);
      setFile(null); ctx.reload();
    });
  };
  if (!open) return <><Button variant="outline" label="Replace" onPress={() => setOpen(true)} testID={p.testId} />{msg ? <Small>{msg.text}</Small> : null}</>;
  return (
    <Appear><Sheet testID={`${p.testId}-form`}>
      {!p.item ? <>
        <Pick label="Section" value={kind} onChange={setKind} options={[...(p.kinds ?? []).map((k) => [k.key, k.label] as [string, string]), ['_new', 'A new section']]} testID={`${p.testId}-kind`} />
        {kind === '_new' ? <Field label="New section name" value={kindLabel} onChangeText={setKindLabel} maxLength={60} placeholder="For example: Market research" testID={`${p.testId}-kind-label`} /> : null}
      </> : null}
      <Field label={`Title${p.item ? ' (leave as is, or change it)' : ''}`} value={title} onChangeText={setTitle} maxLength={120} testID={`${p.testId}-title`} />
      <FileField label="The file (PDF, under 50 MB)" pdf value={file} onChange={setFile} testID={`${p.testId}-file`} />
      <Field label="Or a link to the deck (https)" value={link} onChangeText={setLink} placeholder="https://" maxLength={500} keyboardType="url" autoCapitalize="none" autoCorrect={false} testID={`${p.testId}-link`} />
      <Field label="What changed (Admins only, optional)" value={note} onChangeText={setNote} maxLength={500} />
      <Row><Button label={a.pending ? 'Saving' : p.item ? 'Save the new version' : 'Add the document'} busy={a.pending} onPress={send} testID={`${p.testId}-save`} />
        {p.item ? <Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} /> : null}</Row>
      {msg ? <Text testID={`${p.testId}-msg`} accessibilityLiveRegion="polite" style={{ color: msg.ok ? color.body : color.red }}>{msg.text}</Text> : null}
    </Sheet></Appear>
  );
};
