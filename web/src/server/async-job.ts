import 'server-only';
import { after, NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';

// REQ-732: the server's own model is slow (minutes for one answer), and a job started from GitHub reaches the site through
// Cloudflare, which gives up on a request after about 100 seconds. A job route wrapped here accepts POST ?async=1, answers
// {job} at once, runs in the background (after the response), and answers GET ?job=<id> with 202 while it runs and with the
// route's own answer when it is done. In memory, one process (how the website runs on the server): a restart loses the job
// and the caller starts it again.
interface Job { done: boolean; status: number; body: string; type: string; at: number }
const jobs = new Map<string, Job>();
const KEEP_MS = 3 * 3600_000;

export async function asyncJob(req: Request, run: (req: Request) => Promise<Response>): Promise<Response> {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const url = new URL(req.url);
  for (const [k, j] of jobs) if (Date.now() - j.at > KEEP_MS) jobs.delete(k);
  const id = url.searchParams.get('job');
  if (req.method === 'GET' && id) {
    const j = jobs.get(id);
    if (!j) return NextResponse.json({ ok: false, error: 'unknown job (the server restarted?)' }, { status: 404 });
    if (!j.done) return NextResponse.json({ ok: true, running: true }, { status: 202 });
    return new NextResponse(j.body, { status: j.status, headers: { 'content-type': j.type } });
  }
  if (req.method !== 'POST' || url.searchParams.get('async') !== '1') return run(req);
  const key = crypto.randomUUID();
  const job: Job = { done: false, status: 0, body: '', type: 'application/json', at: Date.now() };
  jobs.set(key, job);
  const copy = new Request(req.url, { method: 'POST', headers: req.headers, body: await req.text() });
  after(async () => {
    try {
      const r = await run(copy);
      job.status = r.status; job.type = r.headers.get('content-type') ?? 'application/json'; job.body = await r.text();
    } catch (e) {
      job.status = 500; job.body = JSON.stringify({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'failed' });
    }
    job.done = true; job.at = Date.now();
  });
  return NextResponse.json({ ok: true, job: key }, { status: 202 });
}
