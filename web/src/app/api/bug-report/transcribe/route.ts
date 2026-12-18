import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { foreignOrigin } from '@/lib/security/same-origin';
import { rpc } from '@/lib/db/repo';
import { maskNumbers } from '@/features/dictation/extract';
import { MAX_VOICE_BYTES, MAX_VOICE_SECONDS, audioKind } from '@/features/bug-report/logs';

// REQ-745 / REQ-1190 (every long text box and the Fill by voice panel use this route): speech to text for the Report a bug form, for browsers with no speech recognition of their own (Safari, iOS,
// Firefox). The clip goes to the site's speech to text (REQ-836: the paid AI API, src/integrations/transcribe). Staff and Admins only. Nothing is stored: the recording is thrown away once its words are returned (Abbas, Dec 4).
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'private, no-store' };

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H });
  const roles = await rolesOf(user.id).catch(() => null);
  if (!roles || !(roles.admin || roles.va || roles.field || (roles.functions?.length ?? 0) > 0)) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  const form = await req.formData().catch(() => null);
  const f = form?.get('audio');
  if (!(f instanceof File) || f.size === 0) return NextResponse.json({ ok: false, message: 'The recording is missing.' }, { status: 400, headers: H });
  if (f.size > MAX_VOICE_BYTES) return NextResponse.json({ ok: false, message: 'The recording must be under 10 MB.' }, { status: 413, headers: H });
  const audio = new Uint8Array(await f.arrayBuffer());
  const kind = audioKind(audio);
  if (!kind) return NextResponse.json({ ok: false, message: 'That is not an audio recording.' }, { status: 400, headers: H });
  // REQ-1190: 60 clips a person a day, so one runaway form cannot cost money
  const allowed = await rpc('server_voice_use', { p_user: user.id, p_cap: 60 }, { role: 'service_role' }).catch(() => true);
  if (allowed === false) return NextResponse.json({ ok: false, message: 'You have used today\'s voice limit. Type it, or try again tomorrow.' }, { status: 429, headers: H });
  const seconds = Math.min(Math.max(Number(form?.get('seconds')) || 30, 1), MAX_VOICE_SECONDS);
  const { env } = await import('@/lib/env');
  let t;
  if (env().LLM_PROVIDER === 'fake') t = await (await import('@/integrations/transcribe/fake')).fakeTranscriber().transcribe({ audio, type: kind.mime, seconds });
  else {
    const tr = await (await import('@/integrations/transcribe')).transcriber('bug_report_transcribe');
    if (tr.name === 'fake') return NextResponse.json({ ok: false, message: 'Speech to text is not ready on the server. Type the report.' }, { status: 503, headers: H });
    t = await tr.transcribe({ audio, type: kind.mime, seconds });
  }
  if (!t.ok) return NextResponse.json({ ok: false, message: t.message }, { status: 503, headers: H });
  return NextResponse.json({ ok: true, text: maskNumbers(t.text) }, { headers: H });
}
