// Mirrors features/admin/company-documents/PdfLayoutEditor.tsx: the places to sign on a PDF to sign, as boxes on its pages.
// Finding the places from the PDF's text and drawing its pages need a PDF package the app does not have: boxes sit on blank
// pages and are added by hand.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Notice, Row, Small } from '@/ui/kit';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, MsgLine, useBusy, usePeopleFn, type Msg } from './bits';
import { PageBoxes } from './PageBoxes';
import { BOX_LABEL, fitBox, layoutProblems, parseLayout, serializeLayout, type Box, type BoxKind } from './rules';

const COLORS = ['#1a56db', '#b45309', '#047857', '#9333ea', '#be123c'];
const KINDS: BoxKind[] = ['signature', 'initials', 'name', 'date'];
const SIZE: Record<BoxKind, [number, number]> = { signature: [0.3, 0.05], initials: [0.1, 0.03], name: [0.25, 0.022], date: [0.17, 0.022] };

export const PdfLayoutEditor: ClientComp<{ document: string; version: string; signers: Array<{ name: string; role_label: string }>; initial: string; readOnly?: boolean; mine?: number; pages?: number }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [boxes, setBoxes] = useState<Box[]>(() => parseLayout(p.initial));
  const [sel, setSel] = useState<number | null>(null);
  const [who, setWho] = useState(0);
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<Msg>(null);
  const readOnly = !!p.readOnly;
  const pages = Math.max(p.pages ?? 1, ...boxes.map((b) => b.page));
  const problems = layoutProblems(boxes, p.signers.length);
  const add = (kind: BoxKind) => { const [w, h] = SIZE[kind]; setBoxes((b) => { setSel(b.length); return [...b, fitBox({ kind, page, x: 0.1, y: 0.1, w, h, signer: who })]; }); };
  const patch = (i: number, x: Partial<Box>) => setBoxes((b) => b.map((y, n) => (n === i ? fitBox({ ...y, ...x }) : y)));
  const save = (send: boolean) => void run(async () => {
    setMsg(null);
    const r = await fn<{ sent: boolean }>('companyDocumentLayout', { document: p.document, version: p.version, layout: serializeLayout(boxes), send });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.sent ? 'Saved and sent: each signer is asked to sign.' : 'Boxes saved.' });
    ctx.reload();
  });
  const cur = sel !== null ? boxes[sel] : undefined;
  const signerOptions = p.signers.map((s, i) => ({ v: i, l: s.name }));
  return (
    <View testID="pdf-layout">
      {!readOnly ? (
        <>
          <Notice tone="info">Finding the places to sign from the PDF needs the website. Add the boxes by hand here, then move and resize them.</Notice>
          <Choice label="Add for" value={who} options={signerOptions} onChange={setWho} testID="pdf-who" />
          {pages > 1 ? <Choice label="On page" value={page} options={Array.from({ length: pages }, (_, i) => ({ v: i + 1, l: String(i + 1) }))} onChange={setPage} /> : null}
          <Row style={{ flexWrap: 'wrap' }}>{KINDS.map((k) => <Button key={k} label={BOX_LABEL[k]} variant="outline" onPress={() => add(k)} />)}</Row>
          {cur && sel !== null ? (
            <View testID="pdf-selected" style={{ marginTop: space.md }}>
              <Choice label="Box type" value={cur.kind} options={KINDS.map((k) => ({ v: k, l: BOX_LABEL[k] }))} onChange={(k) => patch(sel, { kind: k })} />
              <Choice label="Signer" value={cur.signer} options={signerOptions} onChange={(s) => patch(sel, { signer: s })} />
              <Button label="Remove this box" variant="ghost" testID="pdf-remove" onPress={() => { setBoxes((b) => b.filter((_, n) => n !== sel)); setSel(null); }} />
            </View>) : null}
        </>) : null}
      <PageBoxes pages={pages} sel={sel === null ? null : String(sel)} readOnly={readOnly} onSelect={(id) => setSel(id === null ? null : Number(id))} onChange={(id, x) => patch(Number(id), x)}
        dimmed={(b) => p.mine !== undefined && Number(b.id) >= 0 && boxes[Number(b.id)]?.signer !== p.mine}
        boxes={boxes.map((b, i) => ({ id: String(i), page: b.page, x: b.x, y: b.y, w: b.w, h: b.h, tint: COLORS[b.signer % COLORS.length]!, label: `${BOX_LABEL[b.kind]}, ${p.signers[b.signer]?.name ?? ''}` }))} />
      {!readOnly ? (
        <>
          {problems.length > 0 ? <View testID="pdf-problems"><Small>{problems.join(' ')}</Small></View> : null}
          <Button label="Save the boxes" variant="outline" busy={busy} onPress={() => save(false)} testID="pdf-save" />
          <Button label={busy ? 'Working' : 'Save and send for signing'} busy={busy} disabled={problems.length > 0} hint={problems.length > 0 ? 'Fix what the layout check lists first' : undefined} onPress={() => save(true)} testID="pdf-send" />
          <MsgLine m={msg} testID="pdf-msg" />
        </>) : null}
    </View>
  );
};
