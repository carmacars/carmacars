import { NextResponse } from 'next/server';
import { waRelayAuthorized } from '@/server/job-auth';
import { handleWaIntake } from '@/server/whatsapp-intake';

// REQ-890 (6579): a staff member's WhatsApp message to the CarmaCars number, from the poster on the server (infra/vps/wa-relay).
// multipart: from (the sender's number), message_id, text, check=1 (only ask whether the sender is staff), file (photos).
// Answer: { staff, owner, reply }. The poster sends `reply` back to the sender; a sender who is neither staff nor an owner on the
// Agent desk's WhatsApp list (REQ-1218) gets staff:false and nothing is kept.
export const dynamic = 'force-dynamic';
const MAX_FILES = 20, MAX_FILE_BYTES = 8 * 1024 * 1024;

export async function POST(req: Request): Promise<Response> {
  if (!(await waRelayAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const form = await req.formData().catch(() => null);
  const from = String(form?.get('from') ?? '');
  const messageId = String(form?.get('message_id') ?? '').slice(0, 200);
  if (!form || !/^\+?\d{10,15}$/.test(from) || !messageId) return NextResponse.json({ ok: false, error: 'bad request' }, { status: 400 });
  const files = form.getAll('file').filter((f): f is File => f instanceof File && f.size > 0 && f.size <= MAX_FILE_BYTES).slice(0, MAX_FILES);
  try {
    const r = await handleWaIntake({ from, messageId, text: String(form.get('text') ?? '').slice(0, 4000), files, check: form.get('check') === '1' });
    return NextResponse.json({ ok: true, ...r }, { headers: { 'cache-control': 'no-store' } });
  } catch {
    return NextResponse.json({ ok: false, staff: true, reply: 'That did not work on the site. Try again, or use the screen.' }, { status: 500 });
  }
}
