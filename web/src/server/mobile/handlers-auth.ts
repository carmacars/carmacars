import 'server-only';
import type { AUTH_ROUTES } from '@/features/mobile-api/routes-auth';
import { rpc } from '@/lib/db/repo';
import type { Handler } from './routes';
import { fail, ok, SR } from './reply';

// REQ-844 slice 1: handlers for sign-up, passwords, two-step and the other entry pages (routes in src/features/mobile-api/routes-auth.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
const form = (o: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.set(k, v); return fd; };

export const AUTH_HANDLERS: { [I in keyof typeof AUTH_ROUTES]: Handler<I> } = {
  'auth.status': async () => ok(await (await (await import('@/app/api/email-status/route')).GET()).json()),
  'auth.signUp': async ({ body }) => (await import('@/server/actions/auth')).signUp(null,
    form({ name: body.name, email: body.email, password: body.password, ...(body.agree ? { agree: 'on' } : {}), 'cf-turnstile-response': body.turnstile ?? '' })),
  'auth.confirmAgain': async ({ body }) => (await import('@/server/actions/auth')).resendConfirmation(body.email),
  'auth.reset': async ({ body }) => (await import('@/server/actions/auth')).requestReset(null, form({ email: body.email, 'cf-turnstile-response': body.turnstile ?? '' })),
  'auth.link': async ({ body }) => {
    const r = await (await import('./auth')).linkSession(body.token_hash, body.type);
    if (!r.ok) return fail(r.code, r.message, r.code === 'rate_limited' ? 429 : 400);
    // as the website's /auth/callback: the link proved the address (0040)
    await rpc('server_account_email_verified', { p_user: r.session.user.id, p_email: r.session.user.email }, SR).catch(() => undefined);
    return ok({ session: r.session, next: body.type === 'recovery' || body.type === 'invite' ? 'password' as const : 'home' as const });
  },
  'auth.password': async ({ body }) => (await import('@/server/actions/auth')).updatePassword(null, form({ password: body.password, ...(body.token ? { token: body.token } : {}) })),
  'auth.channel': async ({ body }) => (await import('@/server/actions/notify-channel')).saveMyChannel(body.channel),
  'auth.twoStepReady': async ({ token }) => ok({ ready: await (await import('./auth')).twoStepReady(token) }),
  // a second authenticator app is added only from a two-step session: a password alone never sets up the step that guards it
  // (Supabase Auth refuses this too; checked here as well)
  'auth.twoStepEnroll': async ({ token, user }) => {
    const a = await import('./auth');
    if (user?.aal !== 'aal2' && (await a.twoStepReady(token))) return fail('two_step', 'Two-step sign-in is already set up. Sign in with your authenticator app to add another.', 403);
    return a.twoStepEnroll(token);
  },
  'auth.twoStepEnrollVerify': async ({ token, user, body }) => {
    if (user?.aal !== 'aal2' && (await (await import('./auth')).twoStepReady(token))) return fail('two_step', 'Two-step sign-in is already set up. Sign in with your authenticator app to add another.', 403);
    const r = await (await import('./auth')).twoStepSession(token, body.code, body.factor_id);
    return r.ok ? ok(r.session) : fail(r.code, r.message, r.code === 'rate_limited' ? 429 : 400);
  },
  'verify.sha': async ({ body }) => (await import('@/server/actions/agreements')).verifySha(body.sha),
  // ---- a candidate's personal links (the pages' own reads and actions)
  'careers.booking': async ({ params }) => {
    const iv = await (await import('@/server/interviews')).interviewView(params.token!);
    if (iv && iv.ok && (iv.state === 'sent' || iv.state === 'started')) return ok({ interview: true, view: null });
    return ok({ interview: false, view: await (await import('@/server/careers')).bookingView(params.token!) });
  },
  'careers.book': async ({ params, body }) => (await import('@/server/actions/careers')).bookSlot(params.token!, body.slot).then((r) => (r.ok ? ok(r) : fail('refused', r.message))),
  'careers.cancel': async ({ params }) => (await import('@/server/actions/careers')).cancelBooking(params.token!).then((r) => (r.ok ? ok(r) : fail('refused', r.message))),
  'careers.confirm': async ({ params, body }) => (await import('@/server/actions/careers')).confirmCall(params.token!, body.seq ?? null).then((r) => (r.ok ? ok(r) : fail('refused', r.message))),
  'careers.interview': async ({ params }) => {
    const v = await (await import('@/server/interviews')).interviewView(params.token!);
    return ok({ view: v && v.ok ? v : null, closed: !!v && !v.ok && v.error === 'closed' });
  },
  'careers.interviewRenew': async ({ params }) => ok({ renewed: await (await import('@/server/interviews')).renewInterview(params.token!) }),
  'careers.salesOffer': async ({ params }) => ok(await (await import('@/server/sales-yes')).salesOffer(params.token!)),
  'careers.salesYes': async ({ params }) => ok({ interview_url: (await (await import('@/server/sales-yes')).salesYes(params.token!)).interview_url }),
  'careers.call': async ({ params }) => {
    const t = params.token!;
    const peek = /^[0-9a-f]{64}$/.test(t) ? await rpc('server_call_guest_peek', { p_token: t }, SR) : null;
    return ok({ peek: peek as never, media: (await import('@/server/calls')).mediaConfig().provider !== 'off' });
  }
};
