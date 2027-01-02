// Mirrors web/src/features/booking-files/BookingFiles.tsx (REQ-987, the co-owner edit 17): the files on a booking. Add photos from
// the camera or the library and PDFs, with an amount and a note; open one; tie it to a toll, claim or cost line; remove it.
// The website's own route and actions do the work (booking.file* in web/src/server/mobile/portal/fns-booking.ts); the
// database decides who may do what.
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { NOT_KEPT, queueFile, removePhoto, useGroup } from '@/photo-queue';
import type { UploadFile } from '@/api/client';
import { openSite, photoProblem, takePhoto } from '@/native';
import { color, radius, space, type } from '@/theme';
import { Appear, Badge, Button, Field, H3 } from '@/ui/kit';
import { pickMedia } from '@/ui/account/media';
import { FILE_KINDS, type BookingFileRow } from '../../../../../../web/src/features/booking-files/types.ts';
import type { ClientComp } from '../types';
import { at, cents$, Said, Select, Small, useCall, useRun, type Msg } from './parts';

const MAX = 10 * 1024 * 1024;
const ATTACH: Record<string, string> = { toll_tickets: 'Toll', claims: 'Claim', expense_entries: 'Cost line' };
type Targets = Record<string, Array<{ id: string; label: string }>>;
const keyOf = (f: BookingFileRow) => `${f.source}:${f.id}`;

export const BookingFiles: ClientComp<{ booking: string; files: BookingFileRow[]; staff: boolean }> = ({ p, ctx }) => {
  const { booking, files, staff } = p;
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [kind, setKind] = useState(FILE_KINDS[0]!.kind);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const group = `booking-files:${booking}`;
  const q = useGroup(group);
  // the list is read again as they arrive
  const onWay = q.waiting.length;
  const was = useRef(onWay);
  useEffect(() => { if (onWay < was.current) ctx.reload(); was.current = onWay; }, [onWay]); // eslint-disable-line react-hooks/exhaustive-deps
  const [msg, setMsg] = useState<Msg>(null);
  const [links, setLinks] = useState<Record<string, string | null>>({});
  const [targets, setTargets] = useState<Targets | null>(null);
  const [tying, setTying] = useState('');
  const priced = FILE_KINDS.find((k) => k.kind === kind)?.money ?? false;
  const photos = files.filter((f) => f.mime_type !== 'application/pdf');

  // each photo needs its own short-lived private link: eight at a time, the ones already shown kept
  const list = photos.map(keyOf).join(',');
  useEffect(() => {
    let live = true;
    void (async () => {
      const want = photos.filter((f) => links[keyOf(f)] === undefined);
      for (let i = 0; live && i < want.length; i += 8) {
        const part = want.slice(i, i + 8);
        const r = await fn<Array<string | null>>('booking.fileLinks', { booking, files: part.map((f) => ({ source: f.source, id: f.id })) });
        if (!live) return;
        if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
        setLinks((x) => ({ ...x, ...Object.fromEntries(part.map((f, j) => [keyOf(f), r.data[j] ?? null])) }));
      }
    })();
    return () => { live = false; };
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (picked: UploadFile[]) => {
    if (!picked.length) return;
    const batch = randomUUID();
    // REQ-1370: kept at once and sent in the background (src/photo-queue.ts)
    for (const file of picked) {
      const values = { booking, kind, batch, note, ...(priced && amount.trim() ? { amount } : {}) };
      const kept = await queueFile({ job: group, seq: 0, shot: kind, fields: { via: 'portal', tag: 'file', action: 'booking.fileAdd', p: JSON.stringify(values) } }, file);
      if (!kept) { setMsg({ ok: false, text: NOT_KEPT }); return; }
    }
    setNote(''); setAmount(''); setMsg({ ok: true, text: picked.length === 1 ? 'Added. It sends in the background.' : `${picked.length} files added. They send in the background.` });
  };
  const camera = () => run(async () => {
    setMsg(null);
    const r = await takePhoto();
    if (r.ok) await send([r.shot]); else { const why = photoProblem(r); if (why) setMsg({ ok: false, text: why }); }
  });
  const library = () => run(async () => {
    setMsg(null);
    const r = await pickMedia(20, false);
    if (r.ok) await send(r.files); else if (r.message) setMsg({ ok: false, text: r.message });
  });
  const pdfs = () => run(async () => {
    setMsg(null);
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'], copyToCacheDirectory: true, multiple: true });
    if (r.canceled) return;
    if (r.assets.some((a) => (a.size ?? 0) > MAX)) { setMsg({ ok: false, text: 'Each file must be under 10 MB.' }); return; }
    await send(r.assets.map((a) => ({ uri: a.uri, name: a.name, type: 'application/pdf' })));
  });
  // a link lasts two minutes, so opening always asks for a new one
  const open = (f: BookingFileRow) => run(async () => {
    setMsg(null);
    const r = await fn<Array<string | null>>('booking.fileLinks', { booking, files: [{ source: f.source, id: f.id }] });
    const url = r.ok ? r.data[0] : null;
    if (url) await openSite(url); else setMsg({ ok: false, text: r.ok ? 'File not found.' : r.message });
  });
  const remove = (f: BookingFileRow) => Alert.alert('Remove this file?', `${f.label}. It cannot be brought back.`, [{ text: 'Keep it', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => run(async () => {
    setMsg(null);
    const r = await fn('booking.fileRemove', { booking, id: f.id });
    if (!r.ok) setMsg({ ok: false, text: r.message }); else ctx.reload();
  }) }]);
  const tie = (f: BookingFileRow) => run(async () => {
    setMsg(null);
    if (!targets) {
      const r = await fn<Targets>('booking.fileTargets', { booking });
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      setTargets(r.data);
    }
    setTying(keyOf(f));
  });
  const attach = (f: BookingFileRow, value: string) => run(async () => {
    const [table, target] = value.split(':');
    if (!table || !target) return;
    const r = await fn('booking.fileAttach', { booking, id: f.id, table, target });
    if (!r.ok) setMsg({ ok: false, text: r.message }); else { setTying(''); ctx.reload(); }
  });
  const choices = Object.keys(ATTACH).flatMap((t) => (targets?.[t] ?? []).map((x) => [`${t}:${x.id}`, `${ATTACH[t]}: ${x.label}`] as [string, string]));

  return (
    <View testID="booking-files">
      <Select label="What is it" value={kind} options={FILE_KINDS.map((k) => [k.kind, k.label] as [string, string])} onChange={setKind} testID="bf-kind" />
      {priced ? <Field label="Amount (optional)" placeholder="24.50" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} testID="bf-amount" /> : null}
      <Field label={`Note${kind === 'other' ? '' : ' (optional)'}`} maxLength={500} value={note} onChangeText={setNote} testID="bf-note" />
      <Button label="Take a photo" disabled={pending} onPress={camera} testID="bf-camera" />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button label="Choose photos" variant="outline" disabled={pending} onPress={library} style={{ flex: 1 }} testID="bf-library" />
        <Button label="Choose PDFs" variant="outline" disabled={pending} onPress={pdfs} style={{ flex: 1 }} testID="bf-pdf" />
      </View>
      <Small style={{ marginBottom: space.sm }}>Up to 10 MB each. Do not upload a credit card: we never ask for one here.</Small>
      <Said m={msg} />
      {onWay > 0 ? <Small testID="bf-sending">Sending {onWay}: carry on.</Small> : null}
      {q.refused.map((x) => <View key={x.id}><Said m={{ ok: false, text: x.error ?? 'A file was not accepted.' }} /><Button label="Remove it" variant="ghost" onPress={() => removePhoto(x.id)} /></View>)}
      {files.length === 0 ? <Small testID="bf-empty">Nothing added yet.</Small> : null}
      {[...new Set(files.map((f) => f.stage))].map((st) => (
        <View key={st} accessibilityLabel={st} style={{ marginTop: space.md }}>
          <H3 style={{ marginBottom: space.sm }}>{st}</H3>
          {files.filter((f) => f.stage === st).map((f) => {
            const k = keyOf(f); const pdf = f.mime_type === 'application/pdf'; const url = links[k];
            return (
              <View key={k} style={s.item} testID="bf-item">
                <View style={{ flexDirection: 'row', gap: space.md }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Open ${f.label}`} onPress={() => open(f)} style={s.thumb}>
                    {!pdf && url ? <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Text style={type.label}>{pdf ? 'PDF' : url === null ? 'Open' : ''}</Text>}
                  </Pressable>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={[type.label, { color: color.ink }]}>{f.label}{f.amount_cents != null ? `, ${cents$(f.amount_cents)}` : ''}</Text>
                    <Small>{at(f.created_at)}{f.uploaded_by_name ? `, ${f.uploaded_by_name}` : ''}</Small>
                    {f.note ? <Small>{f.note}</Small> : null}
                    {f.attached_table ? <Badge label={ATTACH[f.attached_table] ?? 'Attached'} tone="muted" /> : null}
                  </View>
                </View>
                {staff && tying === k ? <Appear>{choices.length ? <Select label="Attach to" value="" options={[['', 'Choose'], ...choices]} onChange={(v) => attach(f, v)} testID="bf-attach-to" />
                  : <Small>This booking has no toll, claim or cost line to attach it to.</Small>}</Appear> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {staff && f.source === 'upload' && !f.attached_table && tying !== k ? <Button label="Attach to..." variant="outline" size="sm" disabled={pending} onPress={() => tie(f)} testID="bf-attach" /> : null}
                  {f.can_delete ? <Button label="Remove" variant="outline" size="sm" disabled={pending} onPress={() => remove(f)} testID="bf-remove" /> : null}
                </View>
              </View>);
          })}
        </View>))}
    </View>
  );
};
const s = StyleSheet.create({
  item: { borderTopWidth: 1, borderTopColor: color.line, paddingVertical: space.sm, gap: space.sm },
  thumb: { width: 96, height: 72, borderRadius: radius.sm, backgroundColor: color.field, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }
});
