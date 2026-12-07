import 'server-only';
import { rpc } from '@/lib/db/repo';
import { OWNER_ACCOUNT } from '@/features/mobile-api/routes/owner-account';
import type { AreaHandlers } from '../routes';
import { fail, me, ok, SR } from '../util';

// Handlers for the routes in src/features/mobile-api/routes/owner-account.ts (REQ-844 slice 4). Each is a thin call to the server
// action or read the website's page already uses; nothing here decides who may do what.
type Who = { user: { id: string; email: string } | null };
const who = (c: Who) => ({ id: c.user!.id, email: c.user!.email });
const notOwner = () => fail('not_owner', 'This account is not an owner account.', 403);
const homeOf = async (c: Who) => (await import('@/server/owner/data')).ownerHome(who(c));

export const OWNER_ACCOUNT_H: AreaHandlers<keyof typeof OWNER_ACCOUNT> = {
  // app/owner/account/page.tsx with ProfileTab and NotificationsTab (app/account/profile/NotificationsTab.tsx)
  'owner.account': async (c) => {
    const home = await homeOf(c);
    if (!home) return notOwner();
    const u = who(c);
    const [{ signInState, notifyReach }, { selfProfile }, { myProfile }, { consentTexts }] = await Promise.all([
      import('@/server/sign-in-settings'), import('@/server/self-profile'), import('@/server/portal/data'), import('@/server/booking-data')]);
    const [sign_in, reach, self, unread, profile, consent] = await Promise.all([signInState(u.id), notifyReach(u.id), selfProfile(u.id),
      rpc('my_unread_count', {}, { role: 'authenticated', userId: u.id }).then(Number).catch(() => 0), myProfile(u), consentTexts()]);
    return ok({ owner: home.owner, unread: unread || 0, banking: home.vehicles.length > 0 && !home.payout_accounts.length ? 1 : 0,
      sign_in, reach, self, marketing: profile.user?.marketing_on ?? !!profile.user?.marketing_opt_in, marketing_text: consent.marketing.text });
  },
  'owner.profileSave': async ({ body }) => (await import('@/server/actions/owner')).saveOwnerProfile(body),
  // features/portal/SelfProfile.tsx
  'owner.displayName': async ({ body }) => (await import('@/server/actions/ops')).opsAct('display_name_save', { display_name: body.display_name }),
  'owner.nameChange': async ({ body }) => (await import('@/server/actions/ops')).opsAct('name_change_request', { requested_name: body.requested_name, reason: body.reason ?? '' }),
  // features/portal/NotifyChannel.tsx
  'owner.channel': async ({ body }) => (await import('@/server/actions/notify-channel')).saveMyChannel(body.channel),
  // features/portal/SignInSettings.tsx and ChangeEmail.tsx
  'owner.signIn': async ({ body }) => {
    const a = await import('@/server/actions/phone-auth');
    switch (body.action) {
      case 'code': return a.requestPhoneCode({ phone: body.phone ?? '', purpose: 'add' });
      case 'verify': return a.verifyPhoneCode({ phone: body.phone ?? '', code: body.code ?? '', purpose: 'add' });
      case 'contact': return a.saveContactPhone({ phone: body.phone ?? '' });
      case 'method': return a.setSignInMethod(body.method ?? 'email');
      case 'email': return a.saveAccountEmail(body.email ?? '');
      case 'change_email': return a.changeAccountEmail(body.email ?? '');
    }
  },
  // features/portal/Notices.tsx Preferences
  'owner.marketing': async ({ body }) => (await import('@/server/actions/portal')).setMarketing(body.on),
  // app/owner/guide/page.tsx with GuideView (the contact details from Site settings)
  'owner.guide': async (c) => {
    if (!(await homeOf(c))) return notOwner();
    const [{ guideFor }, { getSettings }] = await Promise.all([import('@/server/guides'), import('@/lib/site')]);
    const [g, s] = await Promise.all([guideFor(who(c), 'owner'), getSettings()]);
    return ok({ guide: g, contact: { site_url: s.site_url, email: s.public_email ?? null, phone: s.phone ?? null, phone_display: s.phone_display ?? null } });
  },
  // the guide's Download PDF: the site's own /guide-pdf/owner route answers with a 5-minute signed link
  'owner.guidePdf': async (c) => {
    const { GET } = await import('@/app/guide-pdf/[portal]/route');
    const r = await GET(c.req, { params: Promise.resolve({ portal: 'owner' }) });
    const url = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    return url && !url.startsWith('/sign-in') ? ok({ url }) : fail('not_found', 'No PDF is stored yet.', 404);
  },
  // app/owner/review/page.tsx with OwnerReview
  'owner.review': async (c) => {
    const home = await homeOf(c);
    if (!home) return notOwner();
    return ok({ data: await rpc('server_owner_review', { p_by: me(c).id }, SR), trackers: home.trackers_available });
  },
  'owner.reviewSave': async ({ body }) => (await import('@/server/actions/owner-billing')).ownerCorrect({ owner: body.owner, cars: body.cars })
};
