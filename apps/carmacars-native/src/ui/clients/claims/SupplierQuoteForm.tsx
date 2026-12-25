// Mirrors web/src/features/sourcing/SupplierQuoteForm.tsx (REQ-1340, 7555): one supplier quote, typed or read from a PDF, a photo or
// pasted text. The fields, the reading and what is sent are the website's own (features/sourcing/quote.ts).
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Check, Field, H2, Small } from '@/ui/kit';
import { ActField, convert, type Field as FormFieldT } from '../common/act';
import type { ClientProps } from '../types';
import { Status, Why, askVision, pickDoc, pickPics, useCall, type Pic, type Say } from './_ui';
import { fillRead, missing, quoteAccepted, quoteFields, quotePayload, readAnswer, readQuote, startVals, torontoToday, withSupplier, type FormCtx, type Quote, type QuoteRead, type QuoteVal, type QuoteVals } from './web';

type P = { ctx: FormCtx; quote?: Quote | null; item?: string | null; email?: { id: string; body: string; from: string; supplier_id: string | null } | null };

export function SupplierQuoteForm({ p, ctx: screen }: ClientProps<P>) {
  const { ctx, quote = null, item = null, email = null } = p;
  const { busy, fn } = useCall();
  const rctx = { today: torontoToday(), suppliers: ctx.suppliers };
  const first = email ? readQuote(email.body, rctx) : null;
  const [text, setText] = useState(email?.body ?? '');
  const [vals, setVals] = useState<QuoteVals>(() => {
    const v = startVals(quote, item);
    return first ? fillRead(email?.supplier_id ? withSupplier(v, email.supplier_id, ctx) : v, first, ctx, new Set(email?.supplier_id ? ['supplier_id'] : [])) : v;
  });
  const [asked, setAsked] = useState<string[]>(quote?.asked ?? []);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[]>(first?.problems ?? []);
  const [file, setFile] = useState<Pic | null>(null);
  const [source, setSource] = useState(email ? 'email' : 'manual');
  const [reading, setReading] = useState(false);
  const [msg, setMsg] = useState<Say>(null);
  const touched = useRef(new Set<string>());

  const set = (k: string, v: QuoteVal) => { touched.current.add(k); setVals((x) => (k === 'supplier_id' ? withSupplier(x, String(v), ctx) : { ...x, [k]: v })); };
  const take = (r: QuoteRead, from: string) => { setVals((x) => fillRead(x, r, ctx, touched.current)); setProblems(r.problems); setSource((s) => (s === 'email' ? s : from)); };
  const vision = async (b64: string, mime: string) => {
    const a = await askVision(fn, 'quote_read', b64, mime);
    if (a.ok) take(readAnswer(a.data, rctx), 'file'); else { setSource('file'); setProblems([`Not read: ${a.message} Type the details.`]); }
  };
  async function add(f: Pic | null | string | undefined) {
    if (!f) return;
    if (typeof f === 'string') { setMsg({ ok: false, text: f }); return; }
    setMsg(null); setProblems([]); setReading(true); setFile(f);
    try {
      if (f.type !== 'application/pdf') { await vision(f.b64, f.type === 'image/png' ? 'image/png' : 'image/jpeg'); return; }
      // the text of the PDF is read on the server with pdf.js, the library the website runs in the browser
      const rd = await fn<{ lines: Array<{ text: string }>; chars: number; scans: Array<string | null> }>('claims.pdfRead', { file: f, maxPages: 10 });
      if (!rd.ok) { setMsg({ ok: false, text: rd.message }); return; }
      const words = rd.data.lines.map((l) => l.text).join('\n');
      if (rd.data.chars >= 80) setText(words.slice(0, 20000));
      const r = readQuote(words, rctx);
      if (quoteAccepted(r) || rd.data.chars >= 80 || !rd.data.scans[0]) take(r, 'file'); else await vision(rd.data.scans[0], 'image/jpeg');
    } finally { setReading(false); }
  }

  const fields = quoteFields(vals, ctx);
  const empty = missing(vals);
  async function save() {
    const out: Record<string, unknown> = {}; const e: Record<string, string> = {};
    for (const f of fields) { const r = convert(f as FormFieldT, vals[f.name] ?? ''); if (r.err) e[f.name] = r.err; else out[f.name] = r.v; }
    setErrs(e); setMsg(null);
    if (Object.keys(e).length) { setMsg({ ok: false, text: 'Check the fields marked above.' }); return; }
    const r = await fn('claims.supplierQuote', { source, ...(file ? { file } : {}),
      quote: { ...quotePayload(out, asked, vals), ...(quote ? { id: quote.id } : { source_text: text || null, ...(email ? { inbound_email_id: email.id } : {}) }) } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    screen.open('/admin/supplier-quotes' + (vals.item_id === 'new' && !vals.requested ? '?tab=other' : ''));
  }
  const off = busy || reading;
  return (
    <Appear><View testID="quote-form">
      {!quote ? <Card>
        <H2>Read it from</H2>
        <Button variant="outline" label={reading ? 'Reading' : 'PDF'} disabled={off} testID="quote-file" onPress={async () => void add(await pickDoc(['application/pdf']))} />
        <Button variant="outline" label="Take a photo" disabled={off} onPress={async () => void add((await pickPics({ camera: true }))[0])} />
        <Button variant="outline" label="Choose a photo" disabled={off} onPress={async () => void add((await pickPics())[0])} />
        {file ? <Small>{file.name}</Small> : null}
        <Field label="Or the text of the email or chat" value={text} onChangeText={setText} multiline maxLength={20000} testID="quote-text" />
        <Button variant="outline" label="Read the text" disabled={!text.trim() || off} testID="quote-read" onPress={() => take(readQuote(text, rctx), 'text')} />
        <Why why={text.trim() ? null : 'Paste the text first'} />
      </Card> : null}
      <Card>
        <H2>{quote ? 'Change the quote' : 'Check it, then save'}</H2>
        {problems.length > 0 ? <View testID="quote-problems" accessibilityLiveRegion="polite">{problems.map((x) => <Small key={x} style={{ color: color.warn }}>{x}</Small>)}</View> : null}
        {fields.map((f) => <ActField key={f.name} f={f as FormFieldT} value={vals[f.name] ?? ''} set={(v) => set(f.name, v)} err={errs[f.name]} />)}
        {empty.length > 0 ? <View style={{ marginBottom: space.md }}><Text style={[type.label, { marginBottom: space.xs }]}>Asked, no answer yet</Text>
          {empty.map(([k, l]) => <Check key={k} label={l} on={asked.includes(k)} onChange={(on) => setAsked((a) => (on ? [...a, k] : a.filter((x) => x !== k)))} testID={`quote-asked-${k}`} />)}</View> : null}
        <Status s={msg} />
        <Button label={busy && !reading ? 'Saving' : 'Save the quote'} disabled={off} busy={busy && !reading} onPress={() => void save()} testID="quote-save" />
      </Card>
    </View></Appear>
  );
}
