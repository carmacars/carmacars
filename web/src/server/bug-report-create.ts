import 'server-only';
import { door } from '@/server/door';
import { storage } from '@/integrations/storage';
import { SCHEMA_MARKER } from '@/lib/schema-marker';
import { cleanContext, cleanLogs, imageKind, pagePath, redact } from '@/features/bug-report/logs';

// A staff bug report (release 37, 2340), for the screen's route and the WhatsApp intake (REQ-890): the images go to the private
// documents bucket under bug-reports/<id>/, then the database keeps the report (and alerts the Admins: at once when it blocks
// work, else in the morning digest). Everything from the sender is cleaned again here.
type Shot = { path: string; mime: string; bytes: number; kind: string };
export interface BugReportIn { happened: string; expected?: unknown; steps?: unknown; severity?: unknown; portal?: unknown; page?: unknown; context?: unknown; logs?: unknown; auto_shot?: unknown }

async function build(): Promise<string | null> {
  try { return await (await import('@/lib/platform/runtime')).deploymentId(); } catch { return null; }
}

export async function storeBugReport(userId: string, r: BugReportIn, images: Uint8Array[], o: { site: string; userAgent: string; id?: string }, aal?: 'aal1' | 'aal2' | null): Promise<Record<string, unknown>> {
  const id = o.id ?? crypto.randomUUID();
  const st = await storage();
  const shots: Shot[] = [];
  try {
    for (const [i, bytes] of images.entries()) {
      const kind = imageKind(bytes);
      if (!kind) throw new Error('Pictures must be PNG, JPEG or WebP images.');
      const path = `bug-reports/${id}/${crypto.randomUUID()}.${kind.ext}`;
      await st.put('documents', path, bytes, kind.mime);
      shots.push({ path, mime: kind.mime, bytes: bytes.length, kind: i === 0 && r.auto_shot === true ? 'auto' : 'upload' });
    }
    const context = { ...cleanContext(r.context), schema: SCHEMA_MARKER, build: (await build()) ?? SCHEMA_MARKER, user_agent: redact(o.userAgent, 300),
      reported_at: new Date().toISOString(), user_id: userId };
    return await door<Record<string, unknown>>(userId, 'ops_do', 'bug_report_create', {
      id, happened: r.happened.slice(0, 4000), expected: typeof r.expected === 'string' ? r.expected.slice(0, 2000) : null, steps: typeof r.steps === 'string' ? r.steps.slice(0, 4000) : null,
      severity: r.severity, portal: ['admin', 'staff', 'field'].includes(String(r.portal)) ? r.portal : 'staff', page_path: pagePath(String(r.page ?? '/'), o.site),
      context, client_logs: cleanLogs(r.logs, o.site), screenshots: shots
    }, aal);
  } catch (e) {
    await Promise.all(shots.map((s) => st.remove('documents', s.path).catch(() => undefined)));
    throw e;
  }
}
