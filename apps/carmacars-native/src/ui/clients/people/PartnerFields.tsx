// Mirrors features/admin/company-documents/PartnerFields.tsx: the fields to sign, initial, date and fill on a partner's PDF,
// drawn on its pages (react-native-pdf). The fields are found when the PDF opens with the website's own finder
// (partner-agreements/model.ts) on the text pdf.js reads (people.pdfText); a scan's pages go to the vision model.
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Check, Field, Notice, Row, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { useAct } from '../act';
import { Choice, useBusy, usePdfFile, usePeopleFn, type Msg, type PdfText } from './bits';
import { PageBoxes } from './PageBoxes';
import { FIELD_KINDS, SOURCES, fieldName, type Field as PField, type FieldKind, type FieldSource, type PageSize } from './rules';
import { detectFields, toItems, visionFields } from '../../../../../../web/src/features/partner-agreements/model.ts';

interface PartnerState { owner_id: string | null; applies_to: 'all_cars' | 'chosen_bookings'; active: boolean; fields: PField[]; pages: PageSize[]; detected_by: 'text' | 'vision' | 'none'; stale: boolean; bookings: string[]; counts: { open: number; signed: number } }
interface PartnerOption { id: string; name: string; kind: string; cars: number }
const MAX_SCAN_PAGES = 12;
const TINT: Record<FieldKind, string> = { signature: '#1a56db', initials: '#b45309', date: '#047857', name: '#9333ea', text: '#be123c' };
let seq = 0;
const newId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;
const clampF = (f: PField): PField => {
  const w = Math.max(0.01, Math.min(1, f.w)), h = Math.max(0.006, Math.min(1, f.h));
  return { ...f, w, h, x: Math.max(0, Math.min(1 - w, f.x)), y: Math.max(0, Math.min(1 - h, f.y)) };
};

export const PartnerFields: ClientComp<{ document: string; version: string; saved: PartnerState | null; partners: PartnerOption[] }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const act = useAct();
  const { busy, run } = useBusy();
  const saved = p.saved;
  const path = `/admin/partner-agreements/pdf/${p.version}`;
  const { uri, err: openErr } = usePdfFile(path);
  const [pages, setPages] = useState<PageSize[]>(saved?.pages ?? []);
  const [fields, setFields] = useState<PField[]>(saved && !saved.stale ? saved.fields : []);
  const [by, setBy] = useState<PartnerState['detected_by']>(saved?.detected_by ?? 'none');
  const [status, setStatus] = useState('Opening the PDF');
  const [err, setErr] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [owner, setOwner] = useState(saved?.owner_id ?? '');
  const [applies, setApplies] = useState<'all_cars' | 'chosen_bookings'>(saved?.applies_to ?? 'all_cars');
  const [active, setActive] = useState(saved?.active ?? false);
  const [bookings, setBookings] = useState((saved?.bookings ?? []).join(', '));
  const [sel, setSel] = useState<string | null>(null);
  const [addPage, setAddPage] = useState(1);
  const [msg, setMsg] = useState<Msg>(null);
  const pageCount = pages.length || 1;
  const detect = async () => {
    setErr(null); setFinding(true);
    setStatus('Finding the fields');
    try {
      const r = await fn<PdfText>('pdfText', { path, scans: true });
      if (!r.ok) { setErr(r.message); setStatus(''); return; }
      const read = r.data.pages.map((pg) => ({ items: toItems(pg.items), size: { w: pg.width, h: pg.height } }));
      const chars = read.reduce((k, pg) => k + pg.items.reduce((c, i) => c + i.str.trim().length, 0), 0);
      setPages(read.map((x) => x.size));
      if (chars > 20) {
        const found = detectFields(read) as PField[];
        setFields(found); setBy('text');
        setStatus(found.length ? `Found ${found.length} field${found.length > 1 ? 's' : ''} in the text. Check each one, move it if needed, then save.` : 'No field found in the text. Add the fields below.');
        return;
      }
      // a scan: the vision model reads each page (the server checks the Admin and today's allowance)
      const out: PField[] = [];
      const last = Math.min(r.data.numPages, MAX_SCAN_PAGES);
      for (let n = 1; n <= last; n++) {
        setStatus(`A scanned PDF: reading page ${n} of ${last} with the vision model`);
        const jpeg = r.data.scans?.[n - 1];
        const v = jpeg ? await act<unknown>('fn', 'claims.vision', { purpose: 'agreement_fields', image: `data:image/jpeg;base64,${jpeg}` }) : null;
        if (!v || !v.ok) { setErr(`${v?.message ?? 'The page could not be read.'} Add the fields by hand.`); break; }
        out.push(...(visionFields(v.data, n) as PField[]));
      }
      const ids = out.map((f, i) => ({ ...f, id: `f${i + 1}` }));
      setFields(ids); setBy(ids.length ? 'vision' : 'none');
      setStatus(ids.length ? `Found ${ids.length} field${ids.length > 1 ? 's' : ''} on the scan. Check each one, move it if needed, then save.` : 'No field found on the scan. Add the fields below.');
    } finally { setFinding(false); }
  };
  useEffect(() => {
    if (openErr) { setErr(openErr); setStatus(''); return; }
    if (!uri) return;
    if (!saved || saved.stale || !saved.pages.length) void detect();
    else setStatus(`${saved.fields.length} field${saved.fields.length === 1 ? '' : 's'} saved. Drag a field to move it; select one to change it.`);
  }, [uri, openErr]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id: string, x: Partial<PField>) => setFields((xs) => xs.map((f) => (f.id === id ? clampF({ ...f, ...x }) : f)));
  const add = (kind: FieldKind) => {
    const f = clampF({ id: newId(), kind, page: Math.min(Math.max(1, addPage), pageCount), x: 0.3, y: 0.45, w: kind === 'initials' ? 0.1 : 0.3, h: kind === 'signature' ? 0.04 : 0.025, ...(kind === 'text' ? { source: 'fixed' as FieldSource } : {}) });
    setFields((xs) => [...xs, f]); setSel(f.id);
  };
  const cur = fields.find((f) => f.id === sel) ?? null;
  const noSig = !fields.some((f) => f.kind === 'signature');
  const why = !uri ? 'The PDF is still opening' : active && !owner ? 'Choose the partner first' : active && noSig ? 'Place a signature field first' : null;
  const save = () => void run(async () => {
    setMsg(null);
    const r = await fn<{ active: boolean; fields: number }>('partnerAgreementSave', { document: p.document, owner: owner || null, applies_to: applies, active, fields, detected_by: by, bookings: bookings.split(/[\s,;]+/).filter(Boolean) });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.active ? `Saved: ${r.data.fields} fields. Bookings it applies to now sign it with our agreement.` : `Saved: ${r.data.fields} fields. Turn on "Use for bookings" when it is ready.` });
    ctx.reload();
  });
  return (
    <View testID="pa-editor">
      {saved?.stale ? <Notice tone="warn">A new version of the PDF is uploaded: the fields were found again on it. Check them and save.</Notice> : null}
      <View testID="pa-status" accessibilityLiveRegion="polite"><Small style={{ marginBottom: space.sm }}>{status}</Small></View>
      {err ? <View testID="pa-error"><Notice tone="bad">{err}</Notice></View> : null}
      <Choice label="Partner" value={owner} testID="pa-owner" onChange={setOwner} options={[{ v: '', l: 'Choose the partner' }, ...p.partners.map((o) => ({ v: o.id, l: `${o.name}${o.kind === 'partner' ? ' (partner company)' : ''}, ${o.cars} car${o.cars === 1 ? '' : 's'}` }))]} />
      <Text style={[type.label, { marginBottom: space.xs }]}>Applies to</Text>
      <Check label="Every booking of this partner's cars" on={applies === 'all_cars'} onChange={() => setApplies('all_cars')} testID="pa-applies-all" />
      <Check label="Only the bookings I choose" on={applies === 'chosen_bookings'} onChange={() => setApplies('chosen_bookings')} testID="pa-applies-chosen" />
      <Field label={applies === 'chosen_bookings' ? 'Bookings (numbers, separated by commas)' : 'Also these bookings (optional; numbers, separated by commas)'} value={bookings} onChangeText={setBookings} placeholder="CC-10001, CC-10002" testID="pa-bookings" />
      <Choice label="Add on page" value={addPage} testID="pa-add-page" onChange={setAddPage} options={Array.from({ length: pageCount }, (_, i) => ({ v: i + 1, l: String(i + 1) }))} />
      <Row style={{ flexWrap: 'wrap' }}>
        {FIELD_KINDS.map((k) => <Button key={k.kind} label={`Add ${k.label.toLowerCase()}`} variant="outline" disabled={!pages.length} hint={!pages.length ? 'The PDF is still opening' : undefined} onPress={() => add(k.kind)} testID={`pa-add-${k.kind}`} />)}
        <Button label="Find the fields again" variant="outline" disabled={!uri || busy || finding} hint={!uri ? 'The PDF is still opening' : busy ? 'Saving' : undefined} onPress={() => void detect()} testID="pa-detect" />
      </Row>
      {cur ? (
        <View testID="pa-selected" accessibilityLabel={`Selected: ${fieldName(cur)}`} style={{ marginVertical: space.md }}>
          <Choice label="Kind" value={cur.kind} testID="pa-kind" options={FIELD_KINDS.map((k) => ({ v: k.kind, l: k.label }))}
            onChange={(k) => patch(cur.id, { kind: k, ...(k === 'text' ? { source: cur.source ?? 'fixed' } : { source: undefined, value: undefined }) })} />
          <Field label="Label" maxLength={80} value={cur.label ?? ''} onChangeText={(x) => patch(cur.id, { label: x })} testID="pa-label" />
          {cur.kind === 'text' ? <Choice label="Filled with" value={cur.source ?? 'fixed'} testID="pa-source" options={SOURCES.map((s) => ({ v: s.source, l: s.label }))} onChange={(s) => patch(cur.id, { source: s })} /> : null}
          {cur.kind === 'text' && (cur.source ?? 'fixed') === 'fixed' ? <Field label="The text" maxLength={200} value={cur.value ?? ''} onChangeText={(x) => patch(cur.id, { value: x })} testID="pa-value" /> : null}
          <Row><Button label="Remove this field" variant="outline" onPress={() => { setFields((xs) => xs.filter((x) => x.id !== cur.id)); setSel(null); }} testID="pa-remove" /><Button label="Done" variant="outline" onPress={() => setSel(null)} /></Row>
        </View>) : null}
      {uri ? <PageBoxes uri={uri} pages={pages.length} aspects={pages.map((s) => s.w / s.h)} sel={sel} onSelect={setSel} onChange={(id, x) => patch(id, x)}
        boxes={fields.map((f) => ({ id: f.id, page: f.page, x: f.x, y: f.y, w: f.w, h: f.h, tint: TINT[f.kind], label: f.label || FIELD_KINDS.find((k) => k.kind === f.kind)?.label || f.kind }))} /> : null}
      <Check sw label={`Use for bookings: the renter signs it with our rental agreement${saved ? ` (${saved.counts.open} waiting, ${saved.counts.signed} signed so far)` : ''}`} on={active} onChange={setActive} testID="pa-active" />
      <Button label={busy ? 'Saving' : 'Save the fields'} onPress={save} busy={busy} disabled={!!why} hint={why ?? undefined} testID="pa-save" />
      {msg ? <Text testID="pa-msg" accessibilityRole={msg.ok ? undefined : 'alert'} style={[type.small, { color: msg.ok ? color.ink : color.red }]}>{msg.text}</Text> : null}
    </View>
  );
};
