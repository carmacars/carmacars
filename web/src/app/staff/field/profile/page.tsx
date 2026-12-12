import { Tabs } from '@/features/admin/ui';
import { MyLine } from '@/features/phone/MyLine';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { door, requireStaff } from '@/server/door';
import { auth } from '@/lib/auth';
import { signOut } from '@/server/actions/auth';
import { FieldButton } from '@/features/field/FieldButton';
import { HomeAddressSection, homeAddressOf } from '@/features/staff/HomeAddress';
import { SignInSettings } from '@/features/portal/SignInSettings';
import { notifyReach, signInState } from '@/server/sign-in-settings';
import { selfProfile } from '@/server/self-profile';
import { SelfProfile } from '@/features/portal/SelfProfile';
import { NotifyChannelCard } from '@/features/portal/NotifyChannel';
import { PushAlerts } from '@/features/push/PushAlerts';
import { NotifyPanel } from '@/features/notifications/NotifyPanel';
import { AppProfile } from '@/features/app-shell/AppProfile';
import { LocationSettings } from '@/features/location/LocationSettings';
import { Act } from '@/features/admin/Act';
import { BirthdaySection } from '@/features/staff/Birthday';
import { ResignSection } from '@/features/staff/Resign';
import { AvailabilityGrid } from '@/features/field-portal/AvailabilityGrid';
import { ShiftFeedCard } from '@/features/shift-feed/ShiftFeedCard';
import type { Availability } from '@/features/field-portal/shift-picker';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Profile', path: '/staff/field/profile', noindex: true, description: 'Your details and sign-in.' });

type P = { name: string; email: string; phone: string | null; field_function: string; started_on: string | null; referral_code: string | null };

// /field/profile (06-field.md section 10): name, phone, home address (0059), password, two-step sign-in, sign out.
export default async function Profile({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const q = await searchParams;
  const tab = q.tab === 'alerts' || q.tab === 'account' ? q.tab : 'me';
  const { user } = await requireStaff('field', '/staff/field/profile');
  const [p, factors, home, si, sales] = await Promise.all([door<P>(user.id, 'field_read', 'profile'), (await auth()).mfaFactors().catch(() => []), homeAddressOf(user.id, 'field'), signInState(user.id),
    door<{ opted_in: boolean; ready: boolean } | null>(user.id, 'field_read', 'sales_state').catch(() => null)]);
  const avail = await door<Availability>(user.id, 'field_read', 'my_availability').catch(() => null);
  const [nc, sp] = await Promise.all([notifyReach(user.id), selfProfile(user.id)]);
  const lic = await door<{ set: boolean; last4: string | null }>(user.id, 'field_read', 'staff_licence_number').catch(() => null);
  const twoStep = factors.some((f) => f.verified);
  return (
    <div className="stack">
      <h1 className="d3">Profile</h1>
      <Tabs label="Profile" current={`/staff/field/profile?tab=${tab}`} items={[['/staff/field/profile?tab=me', 'Me'], ['/staff/field/profile?tab=alerts', 'Alerts and line'], ['/staff/field/profile?tab=account', 'Sign-in and account']]} />
      {tab === 'me' && <>
      <section className="fd-card" aria-labelledby="me-t"><h2 className="d4" id="me-t">{p.name}</h2>
        <dl className="pt-dl"><div><dt>Email</dt><dd>{p.email}</dd></div><div><dt>Phone</dt><dd data-testid="profile-phone">{p.phone ?? 'not given'}</dd></div>
          <div><dt>Work</dt><dd>{p.field_function.replace(/_/g, ' ')}</dd></div>{p.started_on && <div><dt>Since</dt><dd>{p.started_on}</dd></div>}</dl>
        <FieldButton action="profile_save" payload={{}} label="Save my phone" testId="profile-save" fields={[{ name: 'phone', label: 'Mobile phone', required: true }]} />
      </section>
      {home.missing ? <p className="small" data-testid="home-address-above">Fill in your home address at the top of the page.</p> : <HomeAddressSection portal="field" state={home} />}
      {/* 2373: the driver's licence number, for the Field Staff Agreement */}
      <section className="fd-card stack" aria-labelledby="lic-t" id="licence"><h2 className="d4" id="lic-t">Driver&apos;s licence</h2>
        <p className="small" data-testid="profile-licence">{lic?.set ? `On file, ending ${lic.last4}.` : 'Not given yet. Your Field Staff Agreement is made from it.'}</p>
        <div><Act ops action="staff_licence_number_save" label={lic?.set ? 'Change my licence number' : 'Add my driver\'s licence number'} variant={lic?.set ? 'ghost' : 'primary'} title="Your driver's licence number" submitLabel="Save"
          testId="profile-licence-save" refresh={['/staff/field/profile', '/staff/welcome']} done="Saved." fields={[{ name: 'licence_number', label: 'Driver\'s licence number', type: 'text', required: true, placeholder: 'A1234-12345-12345', hint: 'As it is on your licence card.' }]} /></div></section>
      {/* r35 SP (1770): when you can usually work; Fleet plans the shifts from it */}
      <section className="fd-card stack" aria-labelledby="avail-t" id="availability"><h2 className="d4" id="avail-t">When you can work</h2>
        <p className="small">Tick the times you can usually work. Fleet sees it when they publish shifts and asks the people who are free.</p>
        <AvailabilityGrid value={avail} testId="profile-availability" /></section>
      <section className="fd-card" aria-labelledby="pay-t"><h2 className="d4" id="pay-t">Pay details</h2>
        <p className="small">Your legal name, SIN, void cheque and how you are paid are on <Link prefetch={false} className="link" href="/staff/field/pay#pay-details">My pay</Link>.</p></section>
      <section className="fd-card stack" aria-labelledby="sales-t" data-testid="sales-optin"><h2 className="d4" id="sales-t">Sales</h2>
        {sales?.opted_in
          ? <><p className="small">{sales.ready ? 'You do sales too: the Sales tab has your pages.' : 'You asked to do sales too. Pass the Sales path in Training and the Sales pages open.'}</p>
              <FieldButton action="sales_optin" payload={{ on: false }} label="Stop doing sales" sheet={{ confirm: 'Stop doing sales', title: 'The Sales tab and pages close' }} testId="sales-off" /></>
          : <><p className="small">Sell rentals too and earn commission on the rentals you bring in, as the sales terms say. The Sales path in Training comes first.</p>
              <FieldButton action="sales_optin" payload={{ on: true }} label="I want to do sales too" primary testId="sales-on" /></>}
        <p className="small"><Link prefetch={false} className="link" href="/staff/field/referrals">My referral link</Link> · <Link prefetch={false} className="link" href="/staff/field/rentals/new">Add a rental</Link></p>
      </section>
      {sp && <SelfProfile data={sp} className="fd-card stack" password={false} />}
      <BirthdaySection userId={user.id} portal="field" className="fd-card stack" refresh={['/staff/field/profile']} />
      </>}
      {tab === 'alerts' && <>
      <ShiftFeedCard userId={user.id} call="field_read" className="fd-card stack" primary />
      <MyLine userId={user.id} call="field_read" className="fd-card stack" />
      {nc && <NotifyChannelCard reach={nc} className="fd-card stack" />}
      <PushAlerts userId={user.id} portal="field" className="fd-card stack" />
      {/* r48 (3260): each kind of notification by channel, quiet hours, instant or a summary */}
      <NotifyPanel userId={user.id} portal="staff" idp="np-field" />
      <LocationSettings userId={user.id} className="fd-card stack" />
      </>}
      {tab === 'account' && <>
      {si && <SignInSettings state={si} className="fd-card stack" />}
      <AppProfile userId={user.id} lock className="fd-card stack" />
      <section className="fd-card" aria-labelledby="sec-t"><h2 className="d4" id="sec-t">Sign-in</h2>
        <p className="small">Two-step sign-in: {twoStep ? 'on, with your authenticator app.' : 'not set up.'}</p>
        {!twoStep && <Link prefetch={false} className="btn btn--ghost fd-wide" href="/two-step/setup?next=/staff/field/profile">Set up two-step sign-in</Link>}
        <Link prefetch={false} className="btn btn--ghost fd-wide" href="/reset-password">Change my password</Link>
        <form action={signOut}><button className="btn btn--ghost fd-wide" type="submit">Sign out</button></form>
      </section>
      {/* r50 (5020): Resign, last, away from the daily buttons */}
      <ResignSection userId={user.id} portal="field" className="fd-card stack" refresh={['/staff/field/profile']} />
      </>}
    </div>
  );
}
