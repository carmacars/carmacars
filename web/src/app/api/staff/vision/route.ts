import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal } from '@/server/door';
import { ocrRead } from '@/integrations/ocr';
import { receiptAccepted, receiptFromOcr } from '@/features/ocr/read';
import { visionModel } from '@/integrations/vision';
import { PLATE_SCHEMA, PLATE_SYSTEM, TOLL_PROMPT, TOLL_SCHEMA, TOLL_SYSTEM, platePrompt } from '@/features/tolls/vision-schema';
import { RECEIPT_PROMPT, RECEIPT_SCHEMA, RECEIPT_SYSTEM } from '@/features/expenses/receipt-read';
import { QUOTE_PROMPT, QUOTE_SCHEMA, QUOTE_SYSTEM, quoteAccepted, readQuote } from '@/features/sourcing/quote';
import { foreignOrigin } from '@/lib/security/same-origin';
import { VISION_PROMPT as AGREEMENT_PROMPT, VISION_SCHEMA as AGREEMENT_SCHEMA, VISION_SYSTEM as AGREEMENT_SYSTEM } from '@/features/partner-agreements/model';

// One image to the vision model (migration 0042): a page of a scanned toll notice (Finance, Admins) or a listing
// photo for the plate box (Fleet, customer service, Admins), or (5143) a receipt photo for an expense (Admins, Finance, Fleet), or (5280) a page of a scanned partner agreement (Admins; never Gemini). The browser made the image small; the database
// says whether this person may ask, which model, and whether today's allowance has room; the call is recorded
// with its neurons. The answer goes back as JSON for the browser to check and show; nothing is stored from it
// except a plate suggestion on its photo.
export const dynamic = 'force-dynamic';
const MAX = 4_500_000;

export async function POST(req: Request) {
  try { return await handle(req); } catch (e) {
    // an unexpected failure is answered in words (the reader then lets staff type the lines)
    const message = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : 'The vision request failed.';
    console.error('vision route', message);
    return NextResponse.json({ ok: false, reason: 'unavailable', message }, { status: 500 });
  }
}

async function handle(req: Request): Promise<Response> {
  const origin = req.headers.get('origin');
  if (foreignOrigin(origin, req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const aal = await sessionAal();
  const body = (await req.json().catch(() => null)) as { purpose?: string; image?: string; photo?: string; vehicle?: string; width?: number; height?: number } | null;
  const purpose = body?.purpose === 'plate_detect' ? 'plate_detect' : body?.purpose === 'toll_read' ? 'toll_read' : body?.purpose === 'receipt_read' || body?.purpose === 'quote_read' ? 'receipt_read' : body?.purpose === 'agreement_fields' ? 'agreement_fields' : null;
  const image = typeof body?.image === 'string' ? body.image : '';
  if (!purpose) return NextResponse.json({ ok: false, message: 'Unknown request.' }, { status: 400 });
  if (!/^data:image\/(jpeg|png);base64,/.test(image) || image.length > MAX) {
    return NextResponse.json({ ok: false, message: 'Send a JPEG or PNG image under 3 MB.' }, { status: 400 });
  }
  // REQ-1340: a supplier's quote is a seller's paper like a receipt: the same people, daily allowance and record, another question
  const quote = body?.purpose === 'quote_read';
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date());
  if (quote) {
    const o = await ocrRead(image, { psm: 6 });
    if (o && quoteAccepted(readQuote(o.text, { today }))) {
      // OCR text is an answer of its own: only for the people the gate lets ask
      const may = await door<{ allowed: boolean }>(user.id, 'ops_read', 'ai_vision_gate', { purpose }, aal).then(() => true, () => false);
      if (!may) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403 });
      return NextResponse.json({ ok: true, model: 'ocr', neurons: 0, data: { ocr_text: o.text } });
    }
  }
  // REQ-835: a receipt is read by the server's OCR first; it counts only when its amounts add up and a date and vendor were read
  if (purpose === 'receipt_read' && !quote) {
    const o = await ocrRead(image, { psm: 6 });
    const raw = o ? receiptFromOcr(o.text) : null;
    if (raw && receiptAccepted(raw, { cars: [], categories: [], today })) return NextResponse.json({ ok: true, model: 'ocr', neurons: 0, data: raw });
  }
  let gate: { allowed: boolean; reason?: string; model: string; fallback_model: string | null };
  try { gate = await door(user.id, 'ops_read', 'ai_vision_gate', { purpose }, aal); }
  catch (e) { return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not permitted.' }, { status: 403 }); }
  if (!gate.allowed) return NextResponse.json({ ok: false, reason: 'off', message: gate.reason ?? 'The vision model is not available.' });
  const t0 = Date.now();
  const r = await (await visionModel()).read({
    purpose, imageDataUrl: image,
    system: quote ? QUOTE_SYSTEM : purpose === 'toll_read' ? TOLL_SYSTEM : purpose === 'receipt_read' ? RECEIPT_SYSTEM : purpose === 'agreement_fields' ? AGREEMENT_SYSTEM : PLATE_SYSTEM,
    prompt: quote ? QUOTE_PROMPT : purpose === 'toll_read' ? TOLL_PROMPT : purpose === 'receipt_read' ? RECEIPT_PROMPT : purpose === 'agreement_fields' ? AGREEMENT_PROMPT : platePrompt(Number.isFinite(body?.width) && Number.isFinite(body?.height) ? { width: Number(body!.width), height: Number(body!.height) } : null),
    schema: (quote ? QUOTE_SCHEMA : purpose === 'toll_read' ? TOLL_SCHEMA : purpose === 'receipt_read' ? RECEIPT_SCHEMA : purpose === 'agreement_fields' ? AGREEMENT_SCHEMA : PLATE_SCHEMA) as unknown as Record<string, unknown>, maxOutputTokens: purpose === 'toll_read' || purpose === 'agreement_fields' ? 2000 : purpose === 'receipt_read' ? 400 : 300
  }, [gate.model, gate.fallback_model ?? ''].filter(Boolean));
  const model = r.model ?? r.tried[r.tried.length - 1] ?? gate.model;
  await door(user.id, 'ops_do', 'ai_call_record', { purpose, model, ok: r.ok, error: r.ok ? null : `${r.reason}: ${r.message}`, neurons: r.usage?.neurons ?? 0, duration_ms: Date.now() - t0,
    vehicle: typeof body?.vehicle === 'string' && /^[0-9a-f-]{36}$/.test(body.vehicle) ? body.vehicle : null }, aal).catch(() => undefined);
  if (!r.ok) return NextResponse.json({ ok: false, reason: r.reason, message: r.message, model, tried: r.tried });
  if (purpose === 'plate_detect' && typeof body?.photo === 'string' && /^[0-9a-f-]{36}$/.test(body.photo)) {
    await door(user.id, 'ops_do', 'photo_plate_suggestion', { photo: body.photo, suggestion: { answer: r.data, model, at: new Date().toISOString(), ...(Number.isFinite(body?.width) && Number.isFinite(body?.height) ? { width: Number(body!.width), height: Number(body!.height) } : {}) } }, aal).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, model, neurons: r.usage.neurons, data: r.data });
}
