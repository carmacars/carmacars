// Mirrors features/admin/company-documents/PdfLayoutEditor.tsx: the places to sign on a PDF to sign, as boxes on its pages.
// The pages are the PDF itself (react-native-pdf); "Find the places to sign" runs the website's own finder
// (company-documents/pdf-detect.ts) on the text pdf.js reads from each page (people.pdfText, the same library on the server).
// REQ-1339: `sign` and `source`: the same editor for Send to sign, with text boxes the signer types in.
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Field, Row, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, MsgLine, useBusy, usePdfFile, usePeopleFn, type Msg, type PdfText } from './bits';
import { PageBoxes } from './PageBoxes';
import { BOX_LABEL, boxName, fitBox, layoutProblems, parseLayout, serializeLayout, type Box, type BoxKind } from './rules';
import { detectBoxes, type PageText } from '../../../../../../web/src/features/company-documents/pdf-detect.ts';

const COLORS = ['#1a56db', '#b45309', '#047857', '#9333ea', '#be123c'];
const COMPANY_KINDS: BoxKind[] = ['signature', 'initials', 'name', 'date'];
const SIGN_KINDS: BoxKind[] = [...COMPANY_KINDS, 'text'];
const SIZE: Record<BoxKind, [number, number]> = { signature: [0.3, 0.05], initials: [0.1, 0.03], name: [0.25, 0.022], date: [0.17, 0.022], text: [0.25, 0.022] };

export const PdfLayoutEditor: ClientComp<{ document?: string; version?: string; source?: string; sign?: { portal: string; id: string }; signers: Array<{ name: string; role_label: string }>; initial: string; readOnly?: boolean; mine?: number }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const path = p.source ?? `/admin/company-documents/source/${p.version}`;
  const KINDS = p.sign ? SIGN_KINDS : COMPANY_KINDS;
  const [label, setLabel] = useState('');
  const select = (i: number | null) => { setSel(i); setLabel(i === null ? '' : boxes[i]?.label ?? ''); };
  const { uri, err } = usePdfFile(path);
  const [numPages, setNumPages] = useState(0);
  const [aspects, setAspects] = useState<number[] | undefined>(undefined);
  const [boxes, setBoxes] = useState<Box[]>(() => parseLayout(p.initial));
  const [sel, setSel] = useState<number | null>(null);
  const [who, setWho] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  const readOnly = !!p.readOnly;
  const problems = layoutProblems(boxes, p.signers.length);
  const detect = () => void run(async () => {
    setMsg(null);
    const r = await fn<PdfText>('pdfText', { path });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    const pages: PageText[] = r.data.pages.map((pg) => ({ page: pg.page, width: pg.width, height: pg.height,
      items: pg.items.filter((i) => i.str && i.transform).map((i) => ({ str: i.str!, x: i.transform![4]!, y: i.transform![5]!, w: i.width ?? 0, h: Math.abs(i.height ?? i.transform![3] ?? 10) || 10 })) }));
    setNumPages(r.data.numPages); setAspects(r.data.pages.map((pg) => pg.width / Math.max(1, pg.height)));
    const found = detectBoxes(pages, p.signers.length, !!p.sign) as Box[];
    setBoxes(found); setSel(null);
    setMsg({ ok: found.length > 0, text: found.length ? `Found ${found.length} places. Move, resize, add or remove any of them, then save.` : 'No labels such as Signature or Date were found (a scanned PDF has no text). Add the boxes by hand.' });
  });
  // a PDF with no boxes yet: look for the places to sign as soon as it opens, so upload is one step
  const auto = useRef(false);
  useEffect(() => { if (uri && !readOnly && !boxes.length && !auto.current) { auto.current = true; detect(); } }, [uri]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = (page: number, kind: BoxKind) => { const [w, h] = SIZE[kind]; setLabel(''); setBoxes((b) => { setSel(b.length); return [...b, fitBox({ kind, page, x: 0.1, y: 0.1, w, h, signer: who })]; }); };
  const patch = (i: number, x: Partial<Box>) => setBoxes((b) => b.map((y, n) => (n === i ? fitBox({ ...y, ...x }) : y)));
  const save = (send: boolean) => void run(async () => {
    setMsg(null);
    const r = p.sign ? await fn<{ sent: boolean }>('pdfSignLayout', { ...p.sign, layout: serializeLayout(boxes), send }) : await fn<{ sent: boolean }>('companyDocumentLayout', { document: p.document, version: p.version, layout: serializeLayout(boxes), send });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.sent ? 'Saved and sent: each signer is asked to sign.' : 'Boxes saved.' });
    ctx.reload();
  });
  if (err) return <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text>;
  if (!uri) return <Small>Opening the PDF…</Small>;
  const cur = sel !== null ? boxes[sel] : undefined;
  const signerOptions = p.signers.map((s, i) => ({ v: i, l: s.name }));
  return (
    <View testID="pdf-layout">
      {!readOnly ? (
        <>
          <Row style={{ flexWrap: 'wrap' }}><Button label="Find the places to sign" onPress={detect} busy={busy} testID="pdf-detect" /></Row>
          <Choice label="Add for" value={who} options={signerOptions} onChange={setWho} testID="pdf-who" />
          {cur && sel !== null ? (
            <View testID="pdf-selected" style={{ marginTop: space.sm }}>
              <Choice label="Box type" value={cur.kind} options={KINDS.map((k) => ({ v: k, l: BOX_LABEL[k] }))} onChange={(k) => patch(sel, { kind: k })} />
              <Choice label="Signer" value={cur.signer} options={signerOptions} onChange={(s) => patch(sel, { signer: s })} />
              {cur.kind === 'text' ? <Field label="What the signer types here" placeholder="For example: Title" maxLength={40} value={label} onChangeText={(t) => { setLabel(t); patch(sel, { label: t }); }} testID="pdf-label" /> : null}
              <Button label="Remove this box" variant="outline" testID="pdf-remove" onPress={() => { setBoxes((b) => b.filter((_, n) => n !== sel)); setSel(null); }} />
            </View>) : null}
        </>) : null}
      <PageBoxes uri={uri} pages={numPages} aspects={aspects} sel={sel === null ? null : String(sel)} readOnly={readOnly} onSelect={(id) => select(id === null ? null : Number(id))} onChange={(id, x) => patch(Number(id), x)}
        onPages={(n) => setNumPages((m) => m || n)}
        dimmed={(b) => p.mine !== undefined && boxes[Number(b.id)]?.signer !== p.mine}
        footer={readOnly ? undefined : (n) => <Row style={{ flexWrap: 'wrap' }}><Small>Page {n}: add</Small>{KINDS.map((k) => <Button key={k} label={BOX_LABEL[k]} variant="outline" onPress={() => add(n, k)} />)}</Row>}
        boxes={boxes.map((b, i) => ({ id: String(i), page: b.page, x: b.x, y: b.y, w: b.w, h: b.h, tint: COLORS[b.signer % COLORS.length]!, label: `${boxName(b)}, ${p.signers[b.signer]?.name ?? ''}` }))} />
      {!readOnly ? (
        <>
          {problems.length > 0 ? <View testID="pdf-problems"><Small>{problems.join(' ')}</Small></View> : null}
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Save the boxes" variant="outline" disabled={busy} onPress={() => save(false)} testID="pdf-save" />
            <Button label={busy ? 'Working' : 'Save and send for signing'} busy={busy} disabled={problems.length > 0} hint={problems.length > 0 ? 'Fix what the layout check lists first' : undefined} onPress={() => save(true)} testID="pdf-send" />
          </Row>
          <MsgLine m={msg} testID="pdf-msg" />
        </>) : null}
    </View>
  );
};
