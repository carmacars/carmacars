import { Suspense } from 'react';
import { PhotoPages, type PhotoPagesData } from '@/features/vehicles/PhotoPages';
import type { Person } from '@/features/va/FieldJobs';
import { Disclosure } from '@/components/portal-ui';
import { GuidedStepsEditor } from '@/features/handover/GuidedStepsEditor';
import type { GuidedStep } from '@/features/handover/steps';
import { AutoReplies } from '@/features/auto-reply/AutoReplies';
import { isTestStaffEmail } from '@/features/staff/test-accounts';
import { dayWords, resignBadge, type StaffResignation } from '@/features/staff/resign';
import { VoiceSelfCheck } from '@/features/phone/VoiceSelfCheck';
import { ChannelPolicyCard } from '@/features/channel-policy/ChannelPolicy';
import type { PolicyList } from '@/features/channel-policy/model';
import { SceneReferences } from '@/features/listing/Marketing';
import { ShowroomPlates } from '@/features/listing/ShowroomPlates';
import type { ApprovalRow } from '@/features/staff-onboarding/model';
import { OnboardingApprovals } from '@/features/staff-onboarding/Approvals';
import { DataIssuesCard } from '@/features/data-checks/DataIssuesCard';
import { NameChangeCard } from '@/features/admin/NameChangeCard';
import { PayCheckCard, type PayCheck } from '@/features/admin/PayCheckCard';
import { nameChangesFor } from '@/server/self-profile';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Act, SaveForm, type Field } from '@/features/admin/Act';
import { fieldsFrom } from '@/features/admin/fields';
import { LogoUpload } from '@/features/admin/SettingsClient';
import { InviteForm, PasswordLinkButton } from '@/features/admin/AccountTools';
import { ViewAsButton } from '@/features/admin/ViewAs';
import { $, Badge, Card, Kv, PageHead, Table, Tabs, d, t, label } from '@/features/admin/ui';
import { AGE_BAND, audienceWord, sentence } from '@/features/admin/words';
import { SampleCarsToggle } from '@/features/supply/SampleCarsToggle';
import { SECTIONS } from '../sections';
import { rpc } from '@/lib/db/repo';
import { ApiAccessPage } from '@/features/api-access/ApiAccessPage';
import { ChannelPartners, type ChannelState } from '@/features/channel/ChannelPartners';
import { door } from '@/server/door';
import { OfficialForms, type FormsData } from '@/features/official-forms/OfficialForms';
import { RentalForms, type RentalForm } from '@/features/blindspot/RentalForms';
import { AgreementGate, type AgreementGateRow } from '@/features/manual/AgreementGate';
import { StaffAgreements, type StaffAgreementRow } from '@/features/manual/StaffAgreements';
import { AiAnswerCheck } from '@/features/admin/AiAnswerCheck';
import { AI_ENGINES } from '@/features/accident-help/prompts';
import { AdminAccessForm, SampleRowActions, SampleThumb, SampleUpload } from '@/features/admin/SamplePhotosClient';
import { StaffDefaults, type StaffDefaultsValue } from '@/features/admin/StaffDefaults';
import { GameSettings, type CostBasis, type Prize } from '@/features/games/GameSettings';
import type { GameReport } from '@/features/games/GameLeads';
import { GateReport, GateSwitches, type GateReportData } from '@/features/phone-gate/GateReport';
import { ArticleEditor, PageEditor, type ArticleRow, type PageRow } from '@/features/seo/SeoAdmin';
import { AddonsAdmin, type AddonsData } from '@/features/addons/AddonsAdmin';
import { VehiclePagesAdmin, type VpData } from '@/features/vehicles/VehiclePagesAdmin';
import { StockPhotosAdmin, type StockData } from '@/features/vehicles/StockPhotosAdmin';
import { ClassRules, type ClassRulesData } from '@/features/vehicles/ClassRules';
import { MaintenanceSettings, type MaintSettings } from '@/features/maintenance/Settings';
import { TextAlertsSettings, type SmsSettings } from '@/features/admin/TextAlerts';
import { SalesSettings } from '@/features/sales-leads/SalesSettings';
import type { LeadSettings } from '@/features/sales-leads/model';
import { PlaceRegions, PlaceSettings, PlaceTerms, type PlacesOverview } from '@/features/places/PlacesAdmin';
import { COVERAGE_LABEL, NETWORK_LABEL, VEHICLE_TYPE_LABEL, YES_NO_LABEL, cardName, type CardList, type CardRow, type CoverageKind } from '@/features/coverage/cards';
import { ReviewSettings, type ReviewSettingsData } from '@/features/reviews/ReviewSettings';
import { googleKeys } from '@/server/reviews/google';
import { SalesModesCard, type SalesModes } from '@/features/sales/SalesModesAdmin';
import { StaffFunctions } from '@/features/staff/StaffFunctions';
import { filterApprovals, filterStaff, hiddenCount } from '@/features/staff/team-filter';
import { GetForm } from '@/components/GetForm';
import { StaffLine, type LineRow } from '@/features/phone/StaffLine';
import { StaffVoicemails, type VoicemailData } from '@/features/phone/StaffVoicemails';
type Teams = { managers: Array<{ id: string; name: string }>; people: Record<string, { is_manager: boolean; manager_id: string | null; manager: string | null; team: number }> };
import { LeadTimeSettings } from '@/features/rates/LeadTimeEditor';
import { StuckReport, type StuckReportData } from '@/features/help/StuckReport';
import type { Tier } from '@/features/rates/lead-time';
import { profileFunctions as staffFns, STAFF_FN_LABEL } from '@/features/staff/nav';
import { cardPayments } from '@/server/card-provider';
import { cardPausedWhy } from '@/features/money/card-pay';
import { accountRoleWords, type StaffKindFacts } from '@/features/access/roles';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';
const googleKeysSet = () => googleKeys() !== null;

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Settings', path: '/admin/settings', noindex: true, description: 'Settings.' });

type R = Record<string, unknown>;
type S = { site: R; program: R; program_rows: R[]; content: R[]; fee_types: R[]; fee_defaults: R[]; deposit_tiers: R[]; km_choices: R[]; classes: R[]; airports: R[]; coverage: R[];
  email_aliases: R[]; reply_to: R[]; insurers: R[]; promo_codes: R[]; promo_personal: R[]; promo_personal_count: number; quick_replies: R[]; staff: R[]; problems: Array<{ field: string; message: string }> };

const SITE_GROUPS: Array<[string, string[]]> = [
  ['Brand and tagline', ['brand_name', 'tagline', 'wordmark_text', 'logo_alt', 'logo_width', 'logo_height', 'site_url']],
  ['Contact', ['phone', 'phone_display', 'whatsapp', 'whatsapp_display', 'roadside_phone', 'roadside_phone_display', 'public_email', 'owners_email', 'mailing_address', 'street_address', 'show_street_address']],
  ['Hours and handover', ['opening_hours_text', 'handover_any_time', 'handover_slots', 'city', 'region', 'service_area', 'delivery_area_text', 'delivery_areas', 'airport_delivery']],
  ['Social, reviews and search', ['social_links', 'google_place_id', 'review_source', 'reply_wording', 'seo_default_title', 'seo_title_suffix', 'seo_default_description', 'listing_time_promise', 'featured_mode']],
  ['Search engines', ['google_site_verification', 'google_verification_file', 'bing_site_verification']],
  ['Email limit', ['email_limit_texts', 'email_limit_text_codes']],
  ['Deposit link before pickup', ['deposit_link_auto', 'deposit_link_hours']],
  ['Business name, address and phone', ['business_name', 'business_street', 'business_city', 'business_region', 'business_postal_code', 'business_latitude', 'business_longitude', 'business_categories', 'business_description']]
];
// Settings of providers the site no longer uses (Dec 4 2026): Workers AI budgets (the site's AI runs on the server's own model),
// the Workers AI model of auto-replies. The columns stay for old rows; they are not shown.
const RETIRED_PROGRAM = /^(ai_(assistant_reserve_bps|background_bps|live_bps|release_hour|assistant_cushion|vision_daily_neurons)|chat_ai_(model|daily_neurons|total_daily_neurons)|phone_ai_daily_neurons|auto_reply_model)$/;
const PROGRAM_GROUPS: Array<[string, (k: string) => boolean]> = [
  // hotfix 3650: the one switch for card payments (off, or the processor not taking charges: renters pay by e-Transfer)
  ['Card payments (off: renters pay by e-Transfer and upload the screenshot)', (k) => ['card_payments', 'card_provider', 'e_transfer_email'].includes(k)],
  // REQ-1363 (7581)
  ['API keys', (k) => k.startsWith('api_')],
  ['Company', (k) => k.startsWith('company_') || ['incident_line_phone', 'privacy_officer_name', 'privacy_officer_email', 'signing_officer_name', 'signing_officer_title', 'signing_officer_authorized_on', 'timezone', 'hst_bps'].includes(k)],
  // r48 RW (3260 to 3263): staff rewards, owner rewards, the content calendar and notification preferences
  ['Staff rewards (discounts and free rental days for in-person staff in Canada)', (k) => k.startsWith('staff_perk_')],
  ['Owner rewards (fleet discount, friends and family, referral credit, merch kits, birthday credit)', (k) => k.startsWith('owner_reward_')],
  ['Content calendar (the month of social posts staff approve)', (k) => k.startsWith('social_cal_')],
  ['Notification preferences', (k) => k.startsWith('notify_pref_')],
  ['Owner-use charges and the Late Fee on unpaid insurance', (k) => k.startsWith('owner_use_') || k.startsWith('owner_insurance_late_')],
  ['Booking requests and offers', (k) => /^(booking_|offer_|request_|max_|min_|standard_min|accepted_licence|other_licence|info_request|tentative|turnaround|non_refundable|verification|early_return|chase_|addon_|extension_|late_fee_)/.test(k)],
  ['Driver\'s licence reader', (k) => k.startsWith('licence_')],
  // 1402: the fuel shortfall at each return (update the pump prices weekly); 1400 and 1401: card coverage and OPCF 27
  ['Fuel and charging at the return', (k) => /^(fuel_price|fuel_prices_updated_on|refuel_fee_cents|ev_charge_kwh_cents|fuel_tank_default_litres|ev_battery_default_kwh)/.test(k)],
  ['Coverage checks', (k) => ['card_exotic_makes', 'opcf27_before_payment', 'booking_licence_before_payment'].includes(k)],
  ['Owner debits and statement emails', (k) => /^(owner_debit_|billing_day|retry_day|owner_late_fee|owner_statement_email|company_statement_email)/.test(k)],
  // r48 part 2: the deposit by e-Transfer or cash (3052) and tips (3053)
  ['Deposits by e-Transfer or cash, and tips', (k) => /^(offline_deposit_|tips_on|tip_)/.test(k)],
  // r48 MR (3102): the speeding charges of the rental agreement (10.5)
  ['Speeding charges (rental agreement 10.5)', (k) => /^speeding_/.test(k)],
  // r48 FE (3190): the return charges (10.6 to 10.8, 11.6) and the evidence every fee needs
  ['Return charges and fee evidence (rental agreement 10.6 to 11.6)', (k) => /^(non_return_|improper_return_|theft_recovery_|roadside_admin_|fee_evidence_|clean_evidence_)/.test(k)],
  ['Deposits, refunds and money', (k) => /^(deposit_|refund_|statement_|holdback|insurer_|liability|deductible|kickback|shareholder|install_fee|owner_late|billing_day|retry_day|payout_day|fleet_report_day|investor_|buyout|take_deposit)/.test(k)],
  ['Delivery', (k) => k.startsWith('delivery_') || ['company_latitude', 'company_longitude'].includes(k)],
  ['Maintenance', (k) => k.startsWith('maint_')],
  ['Close returned bookings (the nightly job)', (k) => k.startsWith('close_returned_')],
  ['Owners and fleet', (k) => /^(notice_period|free_retransfer|owner_|retransfer|total_loss|min_fleet|fleet_warning|safety_|fee_change|trackers_available|tracker_|plate_renewal|turo_|provisional_)/.test(k)],
  ['Field jobs and handovers', (k) => k.startsWith('field_') || k.startsWith('old_photos_')],
  ['Tolls and damage', (k) => /^(toll_|damage_|incident_)/.test(k)],
  ['Listings', (k) => k.startsWith('listing_') || k.startsWith('photo_') || k.startsWith('plate_')],
  ['Vision model', (k) => k.startsWith('ai_vision')],
  ['Email and notifications', (k) => k.startsWith('notify_') || k.startsWith('cf_email_') || k.startsWith('email_ses_') || k === 'email_cloudflare_enabled'],
  ['E-signing (every signature on the site)', (k) => k.startsWith('esign_')],
  ['Partners, rentals added by hand and agreements', (k) => /^(partner_|manual_rental_|staff_agreement_)/.test(k)],
  ['Staff commissions and prices typed by hand', (k) => /^(staff_commission_|sales_tier_|sales_remote_|custom_price_)/.test(k)],
  ['Referral partners (body shops, tow trucks)', (k) => k.startsWith('referral_partner_')],
  ['Advertising and owner recruitment', (k) => /^(ads_|recruit_)/.test(k)],
  ['AI auto-replies (FAQ answers by text, email, chat, WhatsApp, Messenger, Instagram)', (k) => k.startsWith('auto_reply_')],
  ['Live visitors and live chat', (k) => /^(visitor_|chat_)/.test(k)],
  ['The CarmaCars app (App Store and Google Play)', (k) => ['app_store_url', 'play_store_url'].includes(k)],
  ['Review requests', (k) => k.startsWith('review_')],
  ['Search copy, landing pages and reviews', (k) => /^(seo_|google_review_|indexnow_)/.test(k)],
  ['Vehicle pages', (k) => k.startsWith('vpage_')],
  ['Forms left unfinished (contact capture)', (k) => k.startsWith('capture_')],
  ['Promo codes', (k) => k.startsWith('promo_')],
  ['Discount games', (k) => k.startsWith('game_')],
  ['Phone number box', (k) => k.startsWith('phone_gate_')],
  ['Text alerts', (k) => k.startsWith('sms_')],
  ['Phone and texts (Quo)', (k) => k.startsWith('phone_')],
  ['Sign-in by phone', (k) => k.startsWith('signin_')],
  ['Google Maps daily caps', (k) => k.startsWith('maps_')],
  ['Facebook Marketplace', (k) => k.startsWith('marketplace_')],
  ['Stuck? help', (k) => k.startsWith('stuck_')],
  ['Photo import from Google Drive', (k) => k === 'google_drive_api_key'],
  // r35 UX (1108): how to pay on invoices (empty until entered), insurer invoices as Blind Spot Car Rental, add-ons not returned
  ['Invoices: how to pay CarmaCars (direct deposit and e-Transfer; empty sections are left off the PDF)', (k) => k.startsWith('cc_pay_')],
  ['Insurer invoices as Blind Spot Car Rental (name, contact, direct deposit and e-Transfer)', (k) => k.startsWith('bs_')],
  ['Add-ons not returned (the agreement\'s fine print, the FAQ and the deposit review\'s suggestion)', (k) => k.startsWith('unreturned_')],
  ['Staff, privacy and housekeeping', () => true]
];
const yes = (v: unknown) => (v ? 'Yes' : 'No');
type QuoStatus = { enabled: boolean; synced: number; waiting: number; errors: number; no_name: number; total: number; last_run_at: string | null; last_ok_at: string | null;
  last_result: Record<string, unknown> | null; last_error: string | null; last_error_at: string | null; paused_until: string | null; pause_reason: string | null;
  scan: { status: 'pending' | 'done'; seen: number; matched: number; done_at: string | null }; recent_errors: Array<Record<string, unknown>> };
// the reminders sent for a promo code ({"3d": time, "1d": time}), in words
const remindersText = (m: unknown) => {
  const x = (m ?? {}) as Record<string, string>;
  const sent = [x['3d'] ? `first ${d(x['3d'])}` : '', x['1d'] ? `day before ${d(x['1d'])}` : ''].filter(Boolean);
  return sent.length ? sent.join(', ') : 'none sent';
};
// a new promo code starts with an end date this many days ahead (Program settings, Promo codes)
const promoEnd = (program: R) => new Date(Date.now() + Number(program.promo_default_valid_days ?? 30) * 86400000).toISOString();
const PROMO_STATUS: Record<string, string> = { open: 'Open', on_request: 'On a booking request', used: 'Used', expired: 'Expired', off: 'Off' };
const PROMO_SOURCE: Record<string, string> = { discount_game: 'Discount game', followup_7d: 'Come-back, 1 week', followup_30d: 'Come-back, 1 month', live_visitors: 'Live visitors' };
// Settings > Promo codes: the rules, then the codes sent to people with their end dates and reminders
function PromoExtra({ s }: { s: S }) {
  return (<>
    <Card title="End dates and reminders" testId="promo-rules">
      <p className="small">A code for a person always has an end date, with reminders 3 days and 1 day before it ends. A code made for the public may have none.</p>
      <SaveForm table="program_settings" rowKey="current" testId="promo-rules-form" fields={fieldsFrom(s.program, ['promo_default_valid_days', 'promo_reminders_enabled', 'promo_reminder_3d_days', 'promo_reminder_1d_on', 'game_code_valid_days', 'notify_comeback_valid_days'])} />
    </Card>
    <Card title={`Codes sent to people (${s.promo_personal_count}${s.promo_personal_count > s.promo_personal.length ? `, the latest ${s.promo_personal.length}` : ''})`} testId="promo-personal">
      <Table list="promo-personal" rows={s.promo_personal} empty="None yet." cols={[
        { key: 'code', label: 'Code', render: (r) => String(r.code) },
        { key: 'source', label: 'From', render: (r) => PROMO_SOURCE[String(r.source)] ?? label(r.source) },
        { key: 'valid_until', label: 'Ends', render: (r) => d(r.valid_until) },
        { key: 'status', label: 'State', render: (r) => PROMO_STATUS[String(r.status)] ?? label(r.status) },
        { key: 'reminders', label: 'Reminders sent', render: (r) => remindersText(r.reminders) }]} />
    </Card>
  </>);
}

type AcademyRow = { id: string; passed: number; sections: number; done: boolean };
type AcademyRead = Promise<{ staff: AcademyRow[] } | null> | null;
/** One person's academy progress. It is the slowest read of the staff list, so the list shows first and this fills in (REQ-1307). */
async function AcademyCell({ read, id, email }: { read: AcademyRead; id: string; email: string }) {
  const a = (await read)?.staff.find((x) => x.id === id);
  return a && a.sections ? <Link prefetch={false} className="link" href={`/admin/academy/staff/${id}`} data-testid={`academy-${email}`}>{a.done ? 'Passed' : `${a.passed} of ${a.sections}`}</Link> : null;
}

export default async function Section({ params, searchParams }: { params: Promise<{ section: string }>; searchParams?: Promise<Record<string, string | undefined>> }) {
  const { section } = await params;
  const meta = SECTIONS.find(([k]) => k === section);
  if (!meta) notFound();
  const { read, user } = await page(`/admin/settings/${section}`);
  const query = (await searchParams) ?? {};
  // Admin > Staff: each person's academy progress (Release 21b, item 9), asked at the same time as the settings (REQ-806: two reads one after the other)
  const academyRead: AcademyRead = section === 'staff' ? door<{ staff: AcademyRow[] }>(user.id, 'admin_read', 'academy_progress').catch(() => null) : null;
  const s = await read<S>('settings');
  const back = <Link prefetch={false} className="link" href="/admin/settings">Settings</Link>;
  const head = <PageHead kicker={back} title={meta[1]} />;
  // REQ-1035: the long sections show one view per tab (?tab=), the first tab by default
  const tabsOf = <K extends string>(items: ReadonlyArray<readonly [K, string]>) => {
    const raw = query.tab;
    const cur = items.find(([k]) => k === raw)?.[0] ?? items[0]![0];
    return { cur, bar: <Tabs label={meta[1]} current={`/admin/settings/${section}?tab=${cur}`} items={items.map(([k, l]) => [`/admin/settings/${section}?tab=${k}`, l] as [string, string])} /> };
  };
  const classWord = (c: unknown) => String((s.classes as Array<{ code: string; label: string }>).find((x) => x.code === c)?.label ?? sentence(c));
  const classOpts = (s.classes as Array<{ code: string; label: string; is_active?: boolean }>).filter((c) => c.is_active !== false).map((c) => [c.code, c.label] as [string, string]);

  switch (section) {
  // release 28: API access (Claude connector and keys)
  case 'api': return (<>{head}<ApiAccessPage adminId={user.id} /></>);
  // r37 (2304): the channel partners, their keys and calls (Admin only)
  case 'channel-partners': return (<>{head}<ChannelPartners s={await read<ChannelState>('channel_state')} /></>);
  // r35 (0950): Settings > Sales, the lead claim rules
  // r48 CM: Test call, the self-check of calls in the browser
  case 'calls': return (<>{head}<VoiceSelfCheck /></>);
  case 'sales': return (<>{head}<SalesSettings s={await door<LeadSettings>(user.id, 'admin_read', 'sales_lead_settings')} /></>);
  case 'site': {
    const samples = await door<{ public: number; cars: number; catalogue: number; open_enquiries: number }>(user.id, 'ops_read', 'sample_cars_state').catch(() => null);
    const { cur, bar } = tabsOf([['brand', 'Brand and contact'], ['search', 'Search and listings'], ['limits', 'Email and deposits']] as const);
    const group = (names: string[]) => SITE_GROUPS.filter(([title]) => names.includes(title)).map(([title, keys]) => <Card key={title} title={title}><SaveForm table="site_settings" rowKey="singleton" testId={`site-${title.split(' ')[0]!.toLowerCase()}`} fields={fieldsFrom(s.site, keys, { featured_mode: [['random', 'Random'], ['manual', 'Chosen by hand']] })} /></Card>);
    return (<>{head}{bar}
      {cur === 'brand' && <>
      {s.problems.length > 0 && <Card title="Still missing" tone="warn"><ul className="adm-list small">{s.problems.map((p) => <li key={p.field} className="stack">{p.message}</li>)}</ul></Card>}
      {samples && <Card title="Sample cars" testId="site-sample-cars">
        <p className="small muted">The {samples.catalogue} example cars the site started with, marked &quot;Example car&quot;. Now {samples.public} on the site{samples.open_enquiries ? `, ${samples.open_enquiries} enquiries waiting` : ''}.</p>
        <SampleCarsToggle publicCount={samples.public} />
      </Card>}
      {group(['Brand and tagline', 'Contact', 'Hours and handover'])}
      <Card title="Logo"><p className="small muted">Light: {String(s.site.logo_light_file_key ?? 'none, the brand logo (black letters, red bar) is shown')}. Dark: {String(s.site.logo_dark_file_key ?? 'none, the brand logo (white letters, red bar) is shown')}. The logo shows in the site header and footer, every portal, every email (PNG or JPEG only; an SVG upload leaves emails on the brand logo) and on the documents (PNG or JPEG).</p><div className="adm-cols adm-cols--2"><LogoUpload which="light" /><LogoUpload which="dark" /></div></Card>
      <Card title="Browser icon and sharing image"><p className="small muted">Icon: {String(s.site.favicon_file_key ?? 'none, the brand icon (the CA mark) is shown')}. Sharing image: {String(s.site.og_image_file_key ?? 'none, the built-in image is used')}.</p><div className="adm-cols adm-cols--2"><LogoUpload which="favicon" /><LogoUpload which="og" /></div></Card>
      </>}
      {cur === 'search' && <>
      {group(['Social, reviews and search', 'Search engines'])}
      <Card title="Search engines: how to verify" testId="search-verify"><ol className="small">
        <li>Google Search Console: add the property https://carmacars.ca, choose <b>HTML tag</b>, and paste only the content value (the part inside content=&quot;...&quot;) into Google site verification above. Or choose <b>HTML file</b> and type the file name (for example google1234abcd.html) into Google verification file: the site answers it at its root.</li>
        <li>Bing Webmaster Tools: import from Search Console, or choose the meta tag and paste its content into Bing site verification.</li>
        <li>Then submit the sitemap https://carmacars.ca/sitemap.xml in both. IndexNow tells Bing about changes by itself (key file: /{String(s.site.indexnow_key ?? '')}.txt).</li>
      </ol></Card>
      <Card title="Business listings" testId="business-listings-card">
        <p className="small">Every site, its status and the text to paste are in <Link prefetch={false} className="link" href="/admin/marketing/presence" data-testid="to-web-presence">Marketing, Web presence</Link>. The text comes from the fields below.</p>
      </Card>
      {group(['Business name, address and phone'])}
      </>}
      {cur === 'limits' && group(['Email limit', 'Deposit link before pickup'])}
    </>);
  }
  case 'content':
    return (<>{head}
      <p className="small muted">Text may carry tokens such as {'{{phone}}'} that are filled from settings. An unpublished block is not shown.</p>
      {[...new Set(s.content.map((c) => String(c.page)))].map((p) => (
        <Card key={p} title={`Page: ${p}`}>{s.content.filter((c) => c.page === p).map((c) => (
          <details key={String(c.id)}><summary className="link">{sentence(String(c.block_key).replace(/\./g, ' '))} <span className="muted small">({c.kind === 'faq' ? 'FAQ' : label(c.kind)}{c.is_published ? '' : ', not published'})</span></summary>
            <SaveForm table="site_content_blocks" rowKey={String(c.id)} fields={[{ name: 'body', label: 'Text', type: 'textarea', value: c.body, wide: true }, { name: 'data', label: 'Items (headings, FAQs, lists)', type: 'json', value: c.data }, { name: 'sort_order', label: 'Order', type: 'number', value: c.sort_order }, { name: 'is_published', label: 'Published', type: 'bool', value: c.is_published }]} />
          </details>))}</Card>))}
      <Card title="Add a block"><SaveForm table="site_content_blocks" label="Add" fields={[{ name: 'block_key', label: 'Key', required: true }, { name: 'page', label: 'Page', required: true }, { name: 'kind', label: 'Kind', type: 'select', options: [['text', 'Text'], ['rich_text', 'Rich text'], ['faq', 'FAQ'], ['list', 'List']], required: true, value: 'text' }, { name: 'body', label: 'Text', type: 'textarea' }, { name: 'is_published', label: 'Published', type: 'bool', value: true }]} /></Card>
    </>);
  case 'maintenance':
    // the maintenance tracker (0089): items, intervals by class and car, service categories, reminders
    return (<>{head}<MaintenanceSettings s={await door<MaintSettings>(user.id, 'ops_read', 'maint_settings')} program={s.program} /></>);
  case 'addons': {
    // add-ons (0069): the catalogue, its prices and rules; Fleet sets stock from its own screen
    const data = await door<AddonsData>(user.id, 'ops_read', 'addons');
    return (<>{head}<AddonsAdmin data={data} /></>);
  }
  case 'sample-photos': {
    // a car listed without real photos shows sample photos (0054): the library, the built-in pictures, the cars using them
    const sp = await door<{ photos: Array<{ id: string; body_type: string | null; make: string | null; model: string | null; path: string; alt: string; active: boolean }>; builtin: string[];
      using: Array<{ vehicle_id: string; vehicle: string; listing_status: string | null; body_key: string; photos: Array<{ path: string; alt: string }> }> }>(user.id, 'ops_read', 'sample_photos');
    return (<>{head}
      <p className="small muted">A car with no real photos shows sample photos, marked &quot;Sample photo&quot;, until real ones are approved.</p>
      <Card title={`Cars using sample photos (${sp.using.length})`} testId="sample-using">
        <Table order="cars by name" rows={sp.using as unknown as R[]} rowKey={(r) => String(r.vehicle_id)} empty="Every car has real photos." cols={[
          { key: 'photo', label: 'Shows', render: (r) => { const ph = (r.photos as Array<{ path: string; alt: string }>)[0]; return ph ? <SampleThumb path={ph.path} alt={ph.alt} /> : ''; } },
          { key: 'vehicle', label: 'Car', render: (r) => <Link prefetch={false} className="link" href={`/admin/vehicles/${String(r.vehicle_id)}`}>{String(r.vehicle)}</Link> },
          { key: 'listing_status', label: 'Listing', render: (r) => <Badge s={String(r.listing_status ?? 'none')} /> },
          { key: 'body_key', label: 'Body type', render: (r) => label(r.body_key) },
          { key: 'act', label: 'Next', render: (r) => <Link prefetch={false} className="link small" href={`/admin/vehicles/${String(r.vehicle_id)}?tab=listing`}>Add real photos</Link> }]} />
      </Card>
      <Card title="Add a sample photo" testId="sample-add-card"><SampleUpload /></Card>
      <Card title={`Library (${sp.photos.length})`} testId="sample-library">
        <Table order="settings: photo library" rows={sp.photos as unknown as R[]} empty="No library photos yet. Cars show the built-in picture of their body type." cols={[
          { key: 'path', label: 'Photo', render: (r) => <SampleThumb path={String(r.path)} alt={String(r.alt)} /> },
          { key: 'for', label: 'Used for', render: (r) => [r.make, r.model].filter(Boolean).join(' ') || sentence(r.body_type) },
          { key: 'body_type', label: 'Body type', render: (r) => sentence(r.body_type) || 'Any' },
          { key: 'active', label: 'On', render: (r) => (r.active ? 'Yes' : 'No') },
          { key: 'act', label: 'Actions', render: (r) => <SampleRowActions id={String(r.id)} active={!!r.active} /> }]} />
      </Card>
      <Card title="Built-in pictures">
        <div className="adm-chip-row">{sp.builtin.map((b) => <figure key={b} style={{ margin: 0 }}><SampleThumb path={`/sample-photos/${b}.jpg`} alt={`Built-in sample picture: ${label(b)}`} /><figcaption className="small muted">{sentence(b)}</figcaption></figure>)}</div>
      </Card>
    </>);
  }
  case 'vehicle-pages': {
    // 0149: the licensed stock photos (empty until the migration and the first run); REQ-108 (5814): every published page
    // and car without a real or licensed photo
    const [vp, stock, photos] = await Promise.all([
      door<VpData>(user.id, 'admin_read', 'vehicle_pages'),
      door<StockData>(user.id, 'admin_read', 'stock_photos').catch(() => ({ coverage: { models: 0, models_checked: 0, models_with_photo: 0, model_years: 0, model_years_with_photo: 0,
        generations: 0, model_only: 0, hidden: 0, pending: 0, failed: 0, generic: {}, popular: 0, popular_with_photo: 0, popular_missing: [], last_run: null }, photos: [] })),
      door<PhotoPagesData>(user.id, 'admin_read', 'photo_pages').catch(() => null)]);
    return (<>{head}<VehiclePagesAdmin d={vp} program={s.program} /><StockPhotosAdmin d={stock} />{photos && <PhotoPages d={photos} />}</>);
  }
  case 'search': {
    type Ov = { cars: R[]; pages: Array<PageRow & R>; articles: Array<ArticleRow & R>; indexnow: { waiting: number; sent_7d: number; last: { at: string | null; status: number | null };
      answer?: IxAnswer; sweep?: IxAnswer & { next_round: string | null; streak_429: number } };
      neurons: { seo: number; all: number; seo_cap: number; all_cap: number }; min_real_cars: number };
    type Cov = Array<{ day: string; inspected: number; known?: number; indexed: number; crawled: number; discovered: number; unknown?: number; priority_inspected?: number; priority_indexed?: number }>;
    type Kinds = Array<{ kind: string; checked: number; indexed: number; read_not_kept: number; not_read_yet: number; not_known: number; other: number }>;
    type Week = { week_of: string; other_clicks: number; name_clicks: number; other_page_one: number; main_checked: number; main_indexed: number; ai: Record<string, { named: number; asked: number }>; falls: string[]; pages: Kinds };
    const [o, po, cov, kinds, weeks] = await Promise.all([door<Ov>(user.id, 'admin_read', 'seo_overview'), door<PlacesOverview>(user.id, 'admin_read', 'place_overview').catch(() => null),
      rpc('server_gsc_coverage_trend', { p_admin: user.id }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as Cov).catch(() => [] as Cov),
      // REQ-1540 (7966): the sample of the last 28 days by kind of page, with Google's reason; each Monday's is in the week's row
      rpc('server_gsc_page_types', { p_admin: user.id }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as Kinds).catch(() => [] as Kinds),
      // REQ-1512 (7917): one row a week; a fall is an Admin To do
      rpc('server_seo_weeks', { p_admin: user.id }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as Week[]).catch(() => [] as Week[])]);
    const pc = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '');
    const { cur, bar } = tabsOf([['status', 'Status'], ['copy', 'Copy'], ['places', 'Places'], ['ai', 'AI answers']] as const);
    return (<>{head}{bar}
      {cur === 'status' && <>
      <p className="small muted">Car pages, landing pages and guides are written by the site&apos;s own model and published by themselves. A field you change is locked.</p>
      <Card title="Search by week" testId="seo-weeks">
        {weeks.length ? <Table list="seo-weeks" rows={weeks as unknown as R[]} rowKey={(r) => String(r.week_of)} cols={[{ key: 'week_of', label: 'Week' },
          { key: 'other_clicks', label: 'Clicks, other searches', num: true }, { key: 'name_clicks', label: 'Clicks, our name', num: true }, { key: 'other_page_one', label: 'Searches on page one', num: true },
          { key: 'main_indexed', label: 'Main pages indexed', render: (r) => `${String(r.main_indexed)} of ${String(r.main_checked)}` },
          { key: 'ai', label: 'AI answers that name us', render: (r) => { const a = Object.values((r as unknown as Week).ai); return a.length ? `${a.reduce((n, x) => n + x.named, 0)} of ${a.reduce((n, x) => n + x.asked, 0)}` : 'Not asked'; } },
          { key: 'falls', label: 'Fell', render: (r) => (r as unknown as Week).falls.length || '' }]} />
          : <p className="small muted">The first row comes on Monday.</p>}
      </Card>
      <Card title="Today" testId="seo-today"><Kv rows={[
        ['IndexNow', `${o.indexnow.waiting} addresses waiting, ${o.indexnow.sent_7d} sent in 7 days${o.indexnow.last?.at ? `, last ${t(o.indexnow.last.at)} (${String(o.indexnow.last.status ?? '')})` : ''}`],
        // R23 (0220): the changed pages and the sweep each with their last answer and back-off
        ['IndexNow: changed pages', <span key="ixq" data-testid="seo-indexnow-answer">{ixLine(o.indexnow.answer, t)}</span>],
        ['IndexNow: sweep', <span key="ixs" data-testid="seo-indexnow-sweep">{ixLine(o.indexnow.sweep, t)}{o.indexnow.sweep?.next_round ? `; next round ${t(o.indexnow.sweep.next_round)}` : ''}</span>],
        ['Landing pages', 'every page is indexed and filled with its own data']]} /></Card>
      {/* release 28 (0564): the gsc workflow's sample of addresses inspected in Search Console, by day */}
      <Card title="Index coverage (Search Console sample)" testId="seo-coverage">
        {/* 1103: indexed of the addresses Google knows (Search Console's own count), the priority part, and the long tail's unknown ones apart */}
        {cov.length ? <Table list="seo-coverage-days" rows={cov as unknown as R[]} rowKey={(r) => String(r.day)} cols={[{ key: 'day', label: 'Day', render: (r) => String(r.day) }, { key: 'inspected', label: 'Inspected', num: true },
          { key: 'known', label: 'Known to Google', num: true, render: (r) => String(r.known ?? r.inspected) },
          { key: 'indexed', label: 'Indexed (of known)', render: (r) => `${String(r.indexed)} (${pc(Number(r.indexed), Number(r.known ?? r.inspected))})` },
          { key: 'priority_indexed', label: 'Priority pages indexed', render: (r) => (Number(r.priority_inspected ?? 0) ? `${String(r.priority_indexed)} of ${String(r.priority_inspected)} (${pc(Number(r.priority_indexed), Number(r.priority_inspected))})` : '') },
          { key: 'crawled', label: 'Crawled, not indexed', render: (r) => `${String(r.crawled)} (${pc(Number(r.crawled), Number(r.known ?? r.inspected))})` },
          { key: 'discovered', label: 'Discovered, not indexed', render: (r) => `${String(r.discovered)} (${pc(Number(r.discovered), Number(r.known ?? r.inspected))})` },
          { key: 'unknown', label: 'Unknown to Google', num: true, render: (r) => String(r.unknown ?? '') }]} />
          : <p className="small muted">No sample yet: the Search Console check inspects about 150 addresses each run (every three hours).</p>}
      </Card>
      <Card title="In Google by kind of page (last 28 days)" testId="seo-families">
        {kinds.length ? <Table list="seo-page-kinds" rows={kinds as unknown as R[]} rowKey={(r) => String(r.kind)} cols={[{ key: 'kind', label: 'Kind of page' }, { key: 'checked', label: 'Checked', num: true },
          { key: 'indexed', label: 'Indexed', render: (r) => `${String(r.indexed)} (${pc(Number(r.indexed), Number(r.checked))})` },
          { key: 'before', label: 'Indexed, last Monday', render: (r) => { const b = weeks[0]?.pages?.find((x) => x.kind === r.kind); return b ? `${b.indexed} of ${b.checked}` : ''; } },
          { key: 'not_read_yet', label: 'Not read yet', num: true }, { key: 'read_not_kept', label: 'Read, not kept', num: true }, { key: 'not_known', label: 'Not known', num: true }, { key: 'other', label: 'Other reason', num: true }]} />
          : <p className="small muted">No page checked yet.</p>}
      </Card>
      </>}
      {cur === 'copy' && <>
      <Card title={`Car copy (${o.cars.length} real cars)`} testId="seo-cars"><Table order="cars, in the order they need copy" rows={o.cars} rowKey={(r) => String(r.vehicle_id)} empty="No real car yet. Sample cars keep their sample text." cols={[
        { key: 'vehicle', label: 'Car', render: (r) => <Link prefetch={false} className="link" href={`/admin/vehicles/${String(r.vehicle_id)}?tab=listing`}>{String(r.vehicle)}</Link> },
        { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'source', label: 'Written by', render: (r) => (r.source === 'ai' ? 'Workers AI' : r.source === 'claude-batch' ? 'Daily Claude batch' : 'Plain copy (waiting)') },
        { key: 'h1', label: 'Heading', render: (r) => String(r.h1 ?? '') }, { key: 'published_at', label: 'Published', render: (r) => t(r.published_at) },
        { key: 'locked', label: 'Locked', render: (r) => ((r.locked as string[]) ?? []).join(', ') }, { key: 'up', label: 'Facts', render: (r) => (r.up_to_date ? 'Up to date' : 'Changed: rewriting') }]} /></Card>
      <Card title={`Landing pages (${o.pages.length})`} testId="seo-pages">
        <Table order="pages by kind" rows={o.pages as unknown as R[]} rowKey={(r) => String(r.slug)} cols={[
          { key: 'name', label: 'Page', render: (r) => <a className="link" href={String(r.path)} target="_blank" rel="noopener">{String(r.name)}</a> }, { key: 'kind', label: 'Kind', render: (r) => (r.kind === 'location' ? 'Place' : 'Use') },
          { key: 'indexable', label: 'In search', render: (r) => (r.indexable ? 'Yes' : 'No: switched off') }, { key: 'car_count', label: 'Cars', num: true },
          { key: 'source', label: 'Written by', render: (r) => ({ seed: 'Launch copy', ai: 'The server model', staff: 'An Admin' } as Record<string, string>)[String(r.source)] ?? String(r.source) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }]} />
        {o.pages.map((p) => <details key={p.slug}><summary className="link">Edit {p.name}</summary><PageEditor p={p} /></details>)}
      </Card>
      <Card title={`Guides (${o.articles.length})`} testId="seo-articles">
        <Table list="seo-articles" rows={o.articles as unknown as R[]} rowKey={(r) => String(r.slug)} cols={[
          { key: 'title', label: 'Guide', render: (r) => <a className="link" href={String(r.path)} target="_blank" rel="noopener">{String(r.title)}</a> }, { key: 'is_published', label: 'Published', render: (r) => yes(r.is_published) },
          { key: 'source', label: 'Written by', render: (r) => ({ seed: 'Launch copy', ai: 'The server model', staff: 'An Admin' } as Record<string, string>)[String(r.source)] ?? String(r.source) }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
          { key: 'content_updated_at', label: 'Updated', render: (r) => t(r.content_updated_at) }]} />
        {o.articles.map((a) => <details key={a.slug}><summary className="link">Edit {a.title}</summary><ArticleEditor a={a} /></details>)}
      </Card>
      </>}
      {cur === 'ai' && <AiAnswers admin={user.id} />}
      {cur === 'places' && po && <>
        <Card title="Place pages" testId="seo-places"><PlaceSettings o={po} /></Card>
        <Card title="Regions and places" testId="seo-regions"><PlaceRegions o={po} /></Card>
        <Card title={`Terms and services (${po.terms.length} terms)`} testId="seo-terms"><PlaceTerms o={po} /></Card>
      </>}
    </>);
  }
  case 'phone-gate': {
    // the phone number box (0280): light by default (more photos and the full availability on, the request and the code off)
    const g = await door<GateReportData>(user.id, 'admin_read', 'phone_gate_report', { days: 30 });
    const keys = ['phone_gate_gallery', 'phone_gate_free_photos', 'phone_gate_dates', 'phone_gate_request', 'phone_gate_verify', 'phone_gate_allow_unverified',
      'phone_gate_texts_per_number_day', 'phone_gate_texts_per_ip_day', 'phone_gate_texts_per_day'];
    return (<>{head}
      <p className="small muted">A visitor with no mobile number on this device is asked for one before more than the first {String(s.program.phone_gate_free_photos ?? 4)} photos or the full availability. Numbers given are under <Link prefetch={false} className="link" href="/admin/renters?tab=leads">People &gt; Renters &gt; Leads</Link>.</p>
      <Card title="Each box, one press"><GateSwitches r={g.rules} /></Card>
      <GateReport g={g} />
      <Card title="All the settings" testId="gate-settings"><SaveForm table="program_settings" rowKey="current" testId="program-phone-gate" fields={fieldsFrom(s.program, keys)} /></Card>
    </>);
  }
  case 'discount-games': {
    // the giveaway game (0069): on by default with the owner's settings; everything here is optional to change
    const r = await door<GameReport>(user.id, 'admin_read', 'game_report', { days: 30 });
    const keys = ['game_enabled', 'game_max_discount_cents', 'game_code_valid_days', 'game_trigger_car_pages', 'game_trigger_seconds', 'game_exit_intent', 'game_reshow_car_pages', 'game_reshow_seconds',
      'game_visit_gap_minutes', 'game_site_max_per_day', 'game_max_per_day', 'game_booking_offer', 'game_dismiss_days', 'game_replay_after_claim_days', 'game_saved_again_days', 'game_points_max_per_day', 'game_task_min_cars'];
    return (<>{head}
      <p className="small muted">Everyone gets one quick game on their 2nd page view or after 30 seconds, at most one a visit, never on checkout pages. Limits are the settings below. Leads are under <Link prefetch={false} className="link" href="/admin/leads">Bookings &gt; Renter leads</Link>.</p>
      <Card title="See it yourself" testId="game-preview"><p className="small">Open the site with the game on screen at once, signed in or not. A preview plays a game through to a sample prize: no code is made and nothing is recorded or remembered.</p>
        <p><a className="btn btn--primary btn--sm" href="/?preview=game" target="_blank" rel="noopener" data-testid="game-preview-link">Preview the game</a></p></Card>
      <Card title="On or off and the rules" testId="game-rules"><SaveForm table="program_settings" rowKey="current" testId="program-games" fields={fieldsFrom(s.program, keys)} /></Card>
      <Card title="Prizes and games"><GameSettings prizes={(s.program.game_prizes ?? []) as Prize[]} weights={(s.program.game_weights ?? {}) as Record<string, number>}
        cap={s.program.game_max_discount_cents == null || s.program.game_max_discount_cents === '' ? null : Number(s.program.game_max_discount_cents)} basis={(r as GameReport & { cost_basis?: CostBasis }).cost_basis ?? null} /></Card>
      <Card title="Plays, claims and bookings" testId="game-stats-link"><p className="small">Game plays, claims, bookings, revenue and discounts for today, 7, 30 and 90 days and all time, with a chart and every other lead source beside them, are on the <Link prefetch={false} className="link" href="/admin/renters?tab=leads">Leads dashboard</Link>.</p></Card>
    </>);
  }
  case 'reviews': {
    // review requests (0146): the timings and the hold, the Google review link, and the Google Business Profile connection
    const keys = ['review_program_enabled', 'review_checkin_enabled', 'review_preask_enabled', 'review_preask_days_before', 'review_checkin_min_days', 'review_checkin_after_hours', 'review_ask_after_minutes', 'review_reminder_hours',
      'review_final_days', 'review_send_from_hour', 'review_send_until_hour', 'review_hold_incidentals', 'review_ask_max_days', 'review_google_match_days', 'review_google_auto_match'];
    const [r, sp] = await Promise.all([door<ReviewSettingsData>(user.id, 'admin_read', 'review_settings'), searchParams ?? Promise.resolve({} as Record<string, string | undefined>)]);
    return (<>{head}
      <ReviewSettings data={r} message={sp.google ?? null} keysSet={googleKeysSet()}
        timings={<SaveForm table="program_settings" rowKey="current" testId="program-reviews" fields={fieldsFrom(s.program, keys)} />}
        link={<SaveForm table="site_settings" rowKey="singleton" testId="site-reviews" fields={fieldsFrom(s.site, ['google_place_id', 'google_review_link'])} />} /></>);
  }
  case 'quo-contacts': {
    // Quo contacts (0190): every person on the site with a phone number is a contact in Quo, kept in step by the job
    const q = await door<QuoStatus>(user.id, 'admin_read', 'quo_contacts_status');
    const res = (q.last_result ?? {}) as Record<string, unknown>;
    const lastRun = q.last_run_at ? `${t(q.last_run_at)}: ${Number(res.created ?? 0)} created, ${Number(res.updated ?? 0)} updated, ${Number(res.failed ?? 0)} failed` : 'Not run yet';
    return (<>{head}
      <Card title="Contacts in Quo" testId="quo-contacts">
        <p className="small">Everyone with a phone number is a contact in the Quo workspace, added within about five minutes and kept up to date. If Quo is down, bookings go on and contacts follow.</p>
        <div className="adm-tiles">
          <div className="adm-tile"><span className="adm-tile__k">In Quo</span><b className="adm-tile__v" data-testid="quo-synced">{q.synced}</b><span className="adm-tile__s">up to date</span></div>
          <div className="adm-tile"><span className="adm-tile__k">Waiting</span><b className="adm-tile__v" data-testid="quo-waiting">{q.waiting}</b><span className="adm-tile__s">go with the next run</span></div>
          <div className="adm-tile"><span className="adm-tile__k">Errors</span><b className="adm-tile__v" data-testid="quo-errors">{q.errors}</b><span className="adm-tile__s">tried again later</span></div>
          <div className="adm-tile"><span className="adm-tile__k">No name</span><b className="adm-tile__v">{q.no_name}</b><span className="adm-tile__s">numbers without a name are not sent</span></div>
        </div>
        <Kv rows={[
          ['Sync', q.enabled ? 'On' : 'Off (Program settings, Phone and texts)'],
          ['Last run', lastRun],
          ['Last good run', q.last_ok_at ? t(q.last_ok_at) : 'None yet'],
          ['Paused', q.paused_until ? `${q.pause_reason ?? 'Paused'}, until ${t(q.paused_until)}` : null],
          ['Last error', q.last_error ? `${q.last_error}${q.last_error_at ? ` (${t(q.last_error_at)})` : ''}` : 'None'],
          ['Quo\'s own contacts', q.scan.status === 'done' ? `Read ${q.scan.done_at ? t(q.scan.done_at) : ''}: ${q.scan.seen} contacts, ${q.scan.matched} already had a number of ours` : `Being read: ${q.scan.seen} so far`]
        ]} />
        <Act action="quo_contacts_resync" label="Sync everyone again" variant="ghost" testId="quo-resync" done="Everyone is sent again, starting with the next run."
          confirm="Every person with a phone number is sent to Quo again, after Quo's contact list is read again. Nobody is added twice." />
      </Card>
      <Card title="Recent errors">
        <Table list="quo-errors" rows={q.recent_errors as unknown as R[]} empty="No errors." cols={[
          { key: 'number', label: 'Number', render: (r) => String(r.number) },
          { key: 'name', label: 'Name', render: (r) => String(r.name ?? '') },
          { key: 'error', label: 'Error', render: (r) => String(r.error ?? '') },
          { key: 'at', label: 'When', render: (r) => t(r.at) },
          { key: 'retry_at', label: 'Next try', render: (r) => (r.retry_at ? t(r.retry_at) : 'After the next change') }]} />
      </Card>
    </>);
  }
  case 'text-alerts': {
    // text alerts (0096): the defaults and quiet hours, and the text of each notification
    const keys = ['sms_alerts_enabled', 'push_enabled', 'sms_default_with_phone', 'sms_default_phone_only', 'sms_quiet_hours', 'sms_quiet_from_hour', 'sms_quiet_until_hour', 'sms_stop_line', 'sms_generic_text', 'signin_phone_us_allowed'];
    const ch: Array<[string, string]> = [['both', 'Both'], ['text', 'Text'], ['email', 'Email']];
    // the messages of a booking's start and end (0430): one switch per moment, all on
    const moments = ['notify_pickup_soon', 'notify_pickup_soon_hours', 'notify_trip_started', 'notify_return_soon', 'notify_return_soon_hours', 'notify_return_due',
      'notify_late_auto', 'notify_late_first_minutes', 'notify_renter_from_hour', 'notify_renter_until_hour', 'notify_pickup_unrecorded',
      'notify_pickup_unrecorded_minutes', 'notify_pickup_unrecorded_admin_minutes', 'notify_not_back', 'notify_not_back_minutes'];
    // staff alerts for leads and visitors (0460): in the app and on the phone, one switch each, all on
    const leadAlerts = ['notify_lead_new', 'notify_request_unfinished', 'notify_owner_lead_new', 'notify_hot_visitor', 'notify_lead_burst_count', 'notify_lead_burst_minutes',
      'alert_money_threshold_cents', 'alert_escalate_enabled', 'alert_escalate_minutes', 'alert_brief_enabled', 'alert_burst_count', 'alert_burst_minutes', 'alert_complaint_words',
      'app_store_url', 'play_store_url'];
    return (<>{head}<TextAlertsSettings data={await door<SmsSettings>(user.id, 'admin_read', 'sms_settings')}
      form={<SaveForm table="program_settings" rowKey="current" testId="program-sms" fields={fieldsFrom(s.program, keys, { sms_default_with_phone: ch, sms_default_phone_only: ch.slice(0, 2) })} />} />
      <Card title="Booking start and end" testId="sms-moments">
        <p className="small muted">The renter gets reminders before pickup and return, and late alerts at 15 minutes and 2 hours. Each is sent once, and again only when the time changes.</p>
        <SaveForm table="program_settings" rowKey="current" testId="program-moments" fields={fieldsFrom(s.program, moments)} />
      </Card>
      <Card title="Staff alerts" testId="sms-lead-alerts">
        <p className="small muted">App and phone alerts only. More than the number below in the window become one &quot;N new leads&quot; alert. Every other staff alert is on <Link prefetch={false} className="link" href="/admin/alerts?tab=settings#rules">Alerts &gt; Settings</Link>.</p>
        <SaveForm table="program_settings" rowKey="current" testId="program-lead-alerts" fields={fieldsFrom(s.program, leadAlerts)} />
      </Card></>);
  }
  case 'class-rules': return (<>{head}<ClassRules data={await door<ClassRulesData>(user.id, 'ops_read', 'class_rules')} /></>);
  case 'forms': {
    // the registry forms, then the forms filled for every booking (0127: Blind Spot's rental agreement)
    const d = await door<FormsData & { rental_forms?: RentalForm[] }>(user.id, 'ops_read', 'form_templates');
    return (<>{head}<RentalForms forms={d.rental_forms ?? []} /><OfficialForms d={d} /></>);
  }
  case 'program': {
    // turnaround_block_minutes always equals the turnaround (0042): one setting is shown; owner_debit_show_legal_name is no
    // longer used (0122: the payee is always the legal name alone)
    // staff_agreement_defaults has its own form below, by function (0057)
    // 0360: lead-time pricing has its own card (the tiers as a table); 0361: the partner markup is no longer used
    const keys = Object.keys(s.program).filter((k) => !['id', 'effective_from', 'created_by', 'created_at', 'turnaround_block_minutes', 'owner_debit_show_legal_name', 'staff_agreement_defaults',
      'lead_time_enabled', 'lead_time_tiers', 'lead_time_insurer', 'partner_markup_bps', 'licence_auto_approver', 'owner_auto_approve_from', 'owner_step_reminders_from', 'email_production_ready', 'field_default_person', 'guided_photo_steps'].includes(k)
      // 0085's booking texts, replaced by Text alerts (0096: Settings > Text alerts)
      && !k.startsWith('phone_sms_'));
    const used = new Set<string>();
    const cp = await cardPayments();
    const { cur, bar } = tabsOf([['money', 'Booking and money'], ['messages', 'Messages and site'], ['fleet', 'Fleet and staff']] as const);
    const fieldPeople = cur === 'fleet' ? (await door<{ staff: Person[] }>(user.id, 'ops_read', 'field_board')).staff.filter((x) => x.eligible && !x.admin) : [];
    const tabOfGroup = (title: string) => (/^(Card payments|API keys|Company|Booking requests|Owner-use|Fuel|Coverage|Owner debits|Deposits|Speeding|Return charges|Delivery|Close returned|Tolls|Invoices:|Insurer invoices|Add-ons)/.test(title) ? 'money'
      : /^(Notification|Email and|AI auto|Live visitors|Review requests|Search copy|Vehicle pages|Forms left|Phone number box|Text alerts|Phone and texts|Sign-in by phone|The CarmaCars app|Advertising|Promo codes|Discount games|Facebook|Listings)/.test(title) ? 'messages' : 'fleet');
    return (<>{head}{bar}
      {/* hotfix 3650: where card payments stand: the switch below, and the processor's own answer */}
      {cur === 'money' && cp && <Card title="Card payments" testId="card-payments-state">
        <p className={cp.on ? 'small' : 'alert alert--warn'} role="status" data-testid="card-payments-line"><span>{cp.on
          ? `On: renters pay by card, Apple Pay or Google Pay (${processorName(cp.provider)}).`
          : `Paused: ${cardPausedWhy(cp)} Renters see e-Transfer instructions with the exact amounts and upload the screenshot; Finance confirms each one. Collect a card, card links and deposit holds are off.`}</span></p>
        {cp.processor?.checked_at && <p className="small muted" data-testid="card-processor-line">{processorName(cp.configured_provider)} last checked {d(cp.processor.checked_at)}: card payments {cp.processor.charges_enabled ? 'on' : 'off'}, payouts {cp.processor.payouts_enabled ? 'on' : 'off'}{cp.processor.disabled_reason ? ` (${cp.processor.disabled_reason})` : ''}.{cp.processor.paused_since ? ` Paused since ${d(cp.processor.paused_since)}; cards come back by themselves when the processor takes payments again.` : ''}</p>}
      </Card>}
      <p className="small muted">Saving writes a new dated row from today; the rows before it stay as they were. In force since {d(s.program.effective_from)}; {s.program_rows.length} dated row{s.program_rows.length === 1 ? '' : 's'}.</p>
      {cur === 'money' && <>
      <Card title="Lead-time pricing" testId="lead-time-card"><LeadTimeSettings enabled={s.program.lead_time_enabled !== false} insurer={s.program.lead_time_insurer === true}
        tiers={(s.program.lead_time_tiers ?? []) as Tier[]} /></Card>
      <Card title="Turnaround between trips" testId="turnaround-help"><p className="small">One time between trips, {String(s.program.turnaround_buffer_minutes)} minutes now. No trip may start sooner after another one ends. A car can have its own under Vehicles, the car, Calendar.</p></Card>
      </>}
      {/* r48 (2971): fewer texts, more email: the channel of each message type and the switch for production email */}
      {cur === 'messages' && <ChannelPolicyCard l={await door<PolicyList>(user.id, 'admin_read', 'channel_policy').catch(() => null)} ready={s.program.email_production_ready === true} refresh="/admin/settings/program" />}
      {cur === 'fleet' && <>
      {/* REQ-1360 (7578): the one person every field job goes to */}
      <Card title="Who gets field jobs" testId="field-default-card"><SaveForm table="program_settings" rowKey="current" testId="field-default" fields={[{ name: 'field_default_person', label: 'Give every field job to', type: 'select', value: s.program.field_default_person ?? '',
        options: fieldPeople.map((x) => [x.id, x.name] as [string, string]), hint: 'New and moved jobs go to this person, on a shift or not. Someone you choose on a job keeps it until its time changes. None: jobs are shared by shift.' }]} /></Card>
      {/* REQ-955 (7591): the steps of the renter's guided check-in photos */}
      <Card title="Guided check-in photos" testId="guided-steps-card"><Disclosure summary="The steps a renter follows"><GuidedStepsEditor value={(s.program.guided_photo_steps ?? null) as GuidedStep[] | null} /></Disclosure></Card>
      {/* r35 S2 (1053): the marketing photo scenes and the photo of each one's real place */}
      <Card title="Marketing scenes" testId="marketing-scenes-card"><SceneReferences /></Card>
      {/* r47 (2900): the background plates of the generated listing views */}
      <Card title="Showroom background plates" testId="r48-plates-card"><ShowroomPlates /></Card>
      <Card title="Photo import from Google Drive" testId="drive-key-card">
        <p className="small" data-testid="drive-key-state">{s.program.google_drive_api_key_set ? `A Google API key is set (ends ${String(s.program.google_drive_api_key_last4 ?? '')}). It is never shown in full.` : 'No key is set: the import reads the public folder page.'}</p>
        <SaveForm table="program_settings" rowKey="current" testId="program-drive-key" label="Save the key" fields={[{ name: 'google_drive_api_key', label: s.program.google_drive_api_key_set ? 'New key (replaces the one set; empty and Save removes it)' : 'Google API key (optional)', value: '', hint: 'A Google API key with the Drive API on. Set: the import lists and downloads through the Drive API and reads folders of any size.' }]} />
      </Card>
      </>}
      {PROGRAM_GROUPS.map(([title, test]) => { const ks = keys.filter((k) => k !== 'google_drive_api_key' && !RETIRED_PROGRAM.test(k) && !used.has(k) && test(k)); ks.forEach((k) => used.add(k)); if (!ks.length || tabOfGroup(title) !== cur) return null; return (
        <Card key={title} title={title}><details open={title === 'Booking requests and offers' || title.startsWith('Card payments')}><summary className="link">{ks.length} settings</summary>
          <SaveForm table="program_settings" rowKey="current" testId={`program-${title.split(' ')[0]!.toLowerCase()}`} fields={fieldsFrom(s.program, ks)} /></details></Card>); })}
      {/* r36 (2110): what the AI auto-replies did (their settings are the group above) */}
      {cur === 'messages' && <Card title="AI auto-replies: the last answers" testId="auto-replies-card"><AutoReplies /></Card>}
      {cur === 'fleet' && <>
        <Card title="Staff agreement defaults by function" testId="staff-defaults"><StaffDefaults value={(s.program.staff_agreement_defaults ?? {}) as StaffDefaultsValue} /></Card>
        <StuckReport d={await read<StuckReportData>('help_stuck').catch(() => null)} />
      </>}
    </>);
  }
  case 'fees':
    return (<>{head}
      <Card title="Defaults in force"><Table order="rate table of fees" rows={s.fee_defaults} cols={[{ key: 'fee_type_code', label: 'Fee', render: (r) => String((s.fee_types.find((f) => f.code === r.fee_type_code) ?? {}).label ?? r.fee_type_code) }, { key: 'vehicle_class', label: 'Class', render: (r) => r.vehicle_class ? classWord(r.vehicle_class) : 'All' },
        { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'percent_bps', label: '%', num: true, render: (r) => r.percent_bps !== null ? `${Number(r.percent_bps) / 100}%` : '' }, { key: 'cap_cents', label: 'Cap', num: true, render: (r) => $(r.cap_cents) },
        { key: 'min_cents', label: 'Min', num: true, render: (r) => $(r.min_cents) }, { key: 'max_cents', label: 'Max', num: true, render: (r) => $(r.max_cents) }, { key: 'effective_from', label: 'From', render: (r) => d(r.effective_from) }]} /></Card>
      <Card title="Set a new default"><SaveForm table="fee_defaults" label="Save the new default" fields={[{ name: 'fee_type_code', label: 'Fee', type: 'select', required: true, options: s.fee_types.map((f) => [String(f.code), String(f.label)]) }, { name: 'vehicle_class', label: 'Class (empty: all)', type: 'select', options: classOpts },
        { name: 'amount_cents', label: 'Amount', type: 'money' }, { name: 'percent_bps', label: 'Percentage', type: 'percent' }, { name: 'cap_cents', label: 'Cap', type: 'money' }, { name: 'min_cents', label: 'Minimum', type: 'money' }, { name: 'max_cents', label: 'Maximum', type: 'money' }, { name: 'grace_minutes', label: 'Grace minutes', type: 'number' }, { name: 'effective_from', label: 'Effective from', type: 'date', value: new Date().toISOString().slice(0, 10) }, { name: 'note', label: 'Note' }]} /></Card>
    </>);
  case 'deposits': case 'km': case 'classes': case 'airports': case 'insurers': case 'promo-codes': case 'quick-replies': {
    const cfg: Record<string, { table: string; key: string; rows: R[]; fields: (r: R) => Field[]; extra?: React.ReactNode }> = {
      deposits: { table: 'deposit_tiers', key: 'amount_cents', rows: s.deposit_tiers, fields: (r) => [{ name: 'amount_cents', label: 'Amount', type: 'money', required: true, value: r.amount_cents }, { name: 'label', label: 'Label', required: true, value: r.label }, { name: 'sort_order', label: 'Order', type: 'number', value: r.sort_order }, { name: 'is_active', label: 'Offered', type: 'bool', value: r.is_active ?? true }] },
      km: { table: 'km_allowance_choices', key: 'km_per_day', rows: s.km_choices, fields: (r) => [{ name: 'km_per_day', label: 'Kilometres a day', type: 'number', required: true, value: r.km_per_day }, { name: 'sort_order', label: 'Order', type: 'number', value: r.sort_order }, { name: 'is_active', label: 'Offered', type: 'bool', value: r.is_active ?? true }],
        extra: <Card title="Default for new rate cards" testId="km-default"><p className="small">A car&apos;s rate form starts with &quot;Use the defaults&quot;: this many kilometres a day, then the extra rate of <Link prefetch={false} className="link" href="/admin/settings/fees">Fee defaults</Link>. &quot;Custom for this car&quot; changes it for one car.</p>
          <SaveForm table="program_settings" rowKey="current" testId="km-default-form" fields={fieldsFrom(s.program, ['default_km_allowance_per_day'])} /></Card> },
      classes: { table: 'vehicle_classes', key: 'code', rows: s.classes, fields: (r) => [{ name: 'code', label: 'Code', required: true, value: r.code }, { name: 'label', label: 'Label', required: true, value: r.label }, { name: 'sort_order', label: 'Order', type: 'number', value: r.sort_order }, { name: 'is_active', label: 'Shown', type: 'bool', value: r.is_active ?? true }] },
      airports: { table: 'airports', key: 'id', rows: s.airports, fields: (r) => [{ name: 'code', label: 'Code', required: true, value: r.code }, { name: 'name', label: 'Name', required: true, value: r.name }, { name: 'latitude', label: 'Latitude', type: 'number', required: true, value: r.latitude }, { name: 'longitude', label: 'Longitude', type: 'number', required: true, value: r.longitude }, { name: 'distance_km', label: 'Distance (km)', type: 'number', value: r.distance_km }, { name: 'surcharge_cents', label: 'Surcharge', type: 'money', value: r.surcharge_cents }, { name: 'is_active', label: 'Offered', type: 'bool', value: r.is_active ?? true }],
        extra: <Card title="Delivery rate and origin"><SaveForm table="program_settings" rowKey="current" testId="delivery" fields={fieldsFrom(s.program, ['delivery_base_cents', 'delivery_included_km', 'delivery_per_km_cents', 'delivery_road_factor', 'delivery_min_cents', 'delivery_max_cents', 'delivery_round_cents', 'delivery_origin_address', 'company_latitude', 'company_longitude'])} /></Card> },
      insurers: { table: 'insurers', key: 'id', rows: s.insurers, fields: (r) => [{ name: 'name', label: 'Name', required: true, value: r.name }, { name: 'billing_contact_name', label: 'Billing contact (optional: invoices go to each booking\'s adjuster)', value: r.billing_contact_name }, { name: 'billing_email', label: 'Billing email (optional: used when a booking has no adjuster email)', type: 'email', value: r.billing_email }, { name: 'billing_phone', label: 'Billing phone', type: 'tel', value: r.billing_phone }, { name: 'claims_email', label: 'General claims email (a bounced invoice goes again here, once)', type: 'email', value: r.claims_email }, { name: 'claims_phone', label: 'General claims phone', type: 'tel', value: r.claims_phone }, { name: 'billing_address', label: 'Billing address', type: 'address', value: r.billing_address }, { name: 'notes', label: 'Notes', type: 'textarea', value: r.notes }, { name: 'never_email', label: 'Never email this insurer (invoices go another way)', type: 'bool', value: r.never_email ?? false }, { name: 'is_active', label: 'Active', type: 'bool', value: r.is_active ?? true }] },
      'promo-codes': { table: 'promo_codes', key: 'id', rows: s.promo_codes, extra: <PromoExtra s={s} />, fields: (r) => [{ name: 'code', label: 'Code', required: true, value: r.code }, { name: 'description', label: 'Description', value: r.description }, { name: 'percent_bps', label: 'Percent off the rental', type: 'percent', value: r.percent_bps, info: 'discount_scope' }, { name: 'amount_cents', label: 'or amount off', type: 'money', value: r.amount_cents }, { name: 'valid_from', label: 'Valid from', type: 'datetime', value: r.valid_from }, { name: 'valid_until', label: 'Valid until', type: 'datetime', value: 'id' in r ? r.valid_until : promoEnd(s.program), hint: 'Starts 30 days ahead. Empty means no end date: only for a public code. A code for one person always has an end date.' }, { name: 'max_uses', label: 'Maximum uses', type: 'number', value: r.max_uses }, { name: 'once_per_renter', label: 'Once per renter', type: 'bool', value: r.once_per_renter ?? true }, { name: 'is_active', label: 'Active', type: 'bool', value: r.is_active ?? true }] },
      'quick-replies': { table: 'quick_replies', key: 'id', rows: s.quick_replies, fields: (r) => [{ name: 'title', label: 'Title', required: true, value: r.title }, { name: 'body', label: 'Text', type: 'textarea', required: true, value: r.body }, { name: 'category', label: 'Category', value: r.category }, { name: 'is_active', label: 'Active', type: 'bool', value: r.is_active ?? true }] }
    };
    const c = cfg[section]!;
    return (<>{head}
      {c.extra}
      <Card title={`${c.rows.length} on file`}>{c.rows.length ? /* order: settings by name */ c.rows.map((r) => (
        <details key={String(r[c.key])}><summary className="link">{String(r.label ?? r.name ?? r.code ?? r.title ?? (section === 'deposits' ? $(r.amount_cents) : `${String(r.km_per_day)} km`))}{r.is_active === false ? ' (off)' : ''}{r.uses !== undefined ? ` · ${String(r.uses)} uses` : ''}{r.reminders !== undefined ? ` · ${r.valid_until ? `ends ${d(r.valid_until)}` : 'no end date'}${r.personal ? ` · reminders: ${remindersText(r.reminders)}` : ''}` : ''}{r.unpaid_cents !== undefined ? ` · ${String(r.open_bookings)} open bookings, ${$(r.unpaid_cents)} unpaid` : ''}</summary>
          <SaveForm table={c.table} rowKey={String(r[c.key])} compact fields={c.fields(r)} /></details>)) : <p className="small muted">None yet.</p>}</Card>
      <Card title="Add"><SaveForm table={c.table} label="Add" testId={`add-${section}`} fields={c.fields({})} /></Card>
    </>);
  }
  case 'card-coverage': {
    const list = await read<CardList>('card_coverage');
    const fields = (r: R): Field[] => [
      { name: 'country', label: 'Issued in', type: 'select', required: true, options: [['CA', 'Canada'], ['US', 'United States']], value: r.country ?? 'CA' },
      { name: 'issuer', label: 'Issuer', required: true, value: r.issuer }, { name: 'card', label: 'Card', required: true, value: r.card },
      { name: 'coverage', label: 'Pays', type: 'select', required: true, options: (Object.keys(COVERAGE_LABEL) as CoverageKind[]).map((k) => [k, COVERAGE_LABEL[k]] as [string, string]), value: r.coverage ?? 'ask' },
      { name: 'max_msrp_cents', label: 'Car value limit (MSRP)', type: 'money', value: r.max_msrp_cents, hint: 'Empty when the guide gives no MSRP limit: say what it does say below.' },
      { name: 'value_note', label: 'Value limit in the guide\'s words', value: r.value_note, wide: true },
      { name: 'max_days', label: 'Longest rental (days)', type: 'number', min: 1, max: 366, value: r.max_days },
      // 1400: the facts the booking check uses (the renter picks the card; the database checks the car against them)
      { name: 'network', label: 'Network', type: 'select', required: true, options: Object.entries(NETWORK_LABEL), value: r.network ?? 'unknown' },
      { name: 'cdw_included', label: 'Includes rental car damage coverage (CDW)', type: 'select', required: true, options: Object.entries(YES_NO_LABEL), value: r.cdw_included ?? 'unknown', hint: 'Unknown sends every renter with this card to staff review.' },
      { name: 'excluded_types', label: 'Vehicle types not covered', value: Array.isArray(r.excluded_types) ? (r.excluded_types as string[]).join(', ') : '', wide: true,
        hint: `Comma separated, from: ${Object.keys(VEHICLE_TYPE_LABEL).join(', ')}. A car of one of them is refused for this card.` },
      { name: 'must_decline_cdw', label: 'Must decline the rental company\'s CDW', type: 'select', required: true, options: Object.entries(YES_NO_LABEL), value: r.must_decline_cdw ?? 'unknown' },
      { name: 'must_pay_full', label: 'Must pay the full rental on the card', type: 'select', required: true, options: Object.entries(YES_NO_LABEL), value: r.must_pay_full ?? 'unknown' },
      { name: 'exclusions', label: 'Key exclusions', type: 'textarea', value: r.exclusions ?? '', wide: true },
      { name: 'conditions', label: 'To use it (decline the waiver, pay with the card)', type: 'textarea', value: r.conditions ?? '', wide: true },
      { name: 'car_sharing', label: 'Car sharing and peer-to-peer', value: r.car_sharing, wide: true },
      { name: 'note', label: 'Note shown with the card', type: 'textarea', value: r.note, wide: true },
      { name: 'guide_url', label: 'Official guide (https://)', value: r.guide_url, wide: true },
      { name: 'source_url', label: 'Where the numbers came from, if not the issuer (https://)', value: r.source_url, wide: true },
      { name: 'issuer_checked', label: 'Read in the issuer\'s own document', type: 'bool', value: r.issuer_checked ?? false },
      { name: 'last_checked', label: 'Last checked', type: 'date', value: r.last_checked, hint: 'Changing the facts without a date marks the card checked today.' },
      { name: 'sort_order', label: 'Order', type: 'number', value: r.sort_order ?? 0 }, { name: 'is_active', label: 'Shown', type: 'bool', value: r.is_active ?? true }];
    const rows = list.cards as unknown as R[];
    return (<>{head}
      <p className="small muted">The list on <Link prefetch={false} className="link" href="/credit-card-rental-coverage">/credit-card-rental-coverage</Link> and in the staff quick reference. Facts only: open the issuer&apos;s guide, correct the card and save it. A card not checked for 6 months shows on Today.</p>
      <Card title={`${rows.length} cards`} testId="card-coverage-admin"><Table order="cards by issuer" rows={rows} cols={[{ key: 'card', label: 'Card', render: (r) => `${cardName(r as unknown as CardRow)}${r.country === 'US' ? ' (US)' : ''}${r.is_active === false ? ' (hidden)' : ''}` },
        { key: 'coverage', label: 'Pays', render: (r) => COVERAGE_LABEL[r.coverage as CoverageKind] }, { key: 'cdw_included', label: 'CDW', render: (r) => YES_NO_LABEL[String(r.cdw_included ?? 'unknown')] ?? '' },
        { key: 'max_msrp_cents', label: 'MSRP limit', num: true, render: (r) => $(r.max_msrp_cents) },
        { key: 'excluded_types', label: 'Not covered', render: (r) => (Array.isArray(r.excluded_types) ? (r.excluded_types as string[]).map((x) => VEHICLE_TYPE_LABEL[x] ?? x).join(', ') : '') },
        { key: 'max_days', label: 'Days', num: true }, { key: 'issuer_checked', label: 'Issuer\'s document', render: (r) => yes(r.issuer_checked) }, { key: 'last_checked', label: 'Checked', render: (r) => d(r.last_checked) }]} /></Card>
      <Card title="Change a card">{rows.map((r) => <details key={String(r.id)}><summary className="link" data-testid={`card-edit-${String(r.issuer)}-${String(r.card)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')}>{cardName(r as unknown as CardRow)}{r.country === 'US' ? ' (US)' : ''}</summary>
        <SaveForm table="card_rental_coverage" rowKey={String(r.id)} compact fields={fields(r)} /></details>)}</Card>
      <Card title="Add a card"><SaveForm table="card_rental_coverage" label="Add" testId="add-card-coverage" fields={fields({})} /></Card>
    </>);
  }
  case 'coverage':
    return (<>{head}
      <p className="small muted">A price by car wins over a price by class. Empty table: coverage is priced in each offer.</p>
      <Card title="Prices in force"><Table order="price table by class and age" rows={s.coverage} empty="No prices yet." cols={[{ key: 'class_code', label: 'Class', render: (r) => classWord(r.class_code) }, { key: 'vehicle_name', label: 'Car' }, { key: 'age_band', label: 'Age band', render: (r) => AGE_BAND[String(r.age_band)] ?? label(r.age_band) }, { key: 'amount_cents', label: 'Price', num: true, render: (r) => $(r.amount_cents) }, { key: 'per_day', label: 'Per day', render: (r) => yes(r.per_day) }, { key: 'effective_from', label: 'From', render: (r) => d(r.effective_from) }]} /></Card>
      <Card title="Add a price"><SaveForm table="coverage_prices" label="Add" fields={[{ name: 'class_code', label: 'Class', type: 'select', options: classOpts }, { name: 'vehicle_id', label: 'Or vehicle id' }, { name: 'age_band', label: 'Age band', type: 'select', required: true, options: Object.entries(AGE_BAND) }, { name: 'amount_cents', label: 'Price', type: 'money', required: true }, { name: 'per_day', label: 'Per day', type: 'bool', value: true }, { name: 'effective_from', label: 'From', type: 'date' }, { name: 'note', label: 'Note' }]} /></Card>
      {s.coverage.length > 0 && <Card title="Change a price"><CarBar rows={s.coverage} />
      {<CarItems rows={s.coverage}>{(r) => <details key={String(r.id)}><summary className="link">{r.class_code ? classWord(r.class_code) : String(r.vehicle_name)} · {AGE_BAND[String(r.age_band)] ?? label(r.age_band)} · {$(r.amount_cents)}</summary><SaveForm table="coverage_prices" rowKey={String(r.id)} compact fields={[{ name: 'amount_cents', label: 'Price', type: 'money', value: r.amount_cents }, { name: 'effective_to', label: 'Ends on', type: 'date', value: r.effective_to }]} /></details>}</CarItems>}</Card>}
    </>);
  case 'email':
    return (<>{head}
      <Card title="Sending addresses">{s.email_aliases.map((r) => <details key={String(r.address)}><summary className="link">{String(r.address)} · {String(r.purpose)}{r.is_active === false ? ' (off)' : ''}</summary><SaveForm table="email_aliases" rowKey={String(r.address)} compact fields={[{ name: 'purpose', label: 'Purpose', value: r.purpose }, { name: 'is_active', label: 'Active', type: 'bool', value: r.is_active }]} /></details>)}
        <SaveForm table="email_aliases" label="Add an address" fields={[{ name: 'address', label: 'Address', type: 'email', required: true }, { name: 'purpose', label: 'Purpose', required: true }]} /></Card>
      <Card title="Where replies go"><Table order="settings: reply addresses" rows={s.reply_to} cols={[{ key: 'code', label: 'Email', render: (r) => r.code ? sentence(r.code) : 'Any email' }, { key: 'audience', label: 'Audience', render: (r) => audienceWord(r.audience) }, { key: 'reply_to', label: 'Reply to' }, { key: 'note', label: 'Note' }]} />
        {s.reply_to.map((r) => <details key={String(r.id)}><summary className="link">Change: {audienceWord(r.audience)}, {r.code ? sentence(r.code) : 'any email'}</summary><SaveForm table="email_reply_to" rowKey={String(r.id)} compact fields={[{ name: 'reply_to', label: 'Reply to', type: 'email', value: r.reply_to }, { name: 'note', label: 'Note', value: r.note }]} /></details>)}
        <SaveForm table="email_reply_to" label="Add a rule" fields={[{ name: 'audience', label: 'Audience', type: 'select', options: [['renter', 'Renter'], ['owner', 'Owner'], ['staff', 'Staff'], ['insurer', 'Insurer']] }, { name: 'code', label: 'Email code (empty: any)' }, { name: 'reply_to', label: 'Reply to', type: 'email', required: true }]} /></Card>
      <p className="small"><Link prefetch={false} className="link" href="/admin/logs?tab=emails">Email log and blocked addresses</Link></p>
    </>);
  case 'staff': {
    // every read of this page at the same time (REQ-1307): one after the other they added up
    const [access, approvals, allNameChanges, payChecks, outOfChat, resigned, lines, teams, voicemails] = await Promise.all([
      // 1060: the preferred name, the last use and the inactivity lock
      door<Record<string, { last_active_at: string | null; locked_at: string | null; lock_reason?: string | null; end_reason?: string | null; ended_on?: string | null; preferred_name: string | null; location?: string | null; townhalls_missed?: number; birthday?: string | null }>>(user.id, 'admin_read', 'staff_access_facts', {}).catch(() => ({} as Record<string, { last_active_at: string | null; locked_at: string | null; lock_reason?: string | null; end_reason?: string | null; ended_on?: string | null; preferred_name: string | null; location?: string | null; townhalls_missed?: number; birthday?: string | null }>)),
      // r43: who waits for approval is the first thing on this page (the alert lands here), with Approve and Reject; the pipeline of hiring and onboarding is under People > Hiring
      door<ApprovalRow[]>(user.id, 'ops_read', 'staff_onboarding_approvals', {}).catch(() => [] as ApprovalRow[]),
      // REQ-709 (5501): a staff member's name change request shows here too, beside Change name on their row
      nameChangesFor(user.id),
      door<PayCheck[]>(user.id, 'admin_read', 'staff_payout_waiting', {}).catch((): PayCheck[] => []),
      // REQ-510 (5673): who is outside the Team WhatsApp chat, with the one deadline they were given
      door<Record<string, { deadline: string }>>(user.id, 'admin_read', 'staff_team_chat', {}).catch(() => ({} as Record<string, { deadline: string }>)),
      // r50 (5020): who resigned: Resigning (the last day, the reason, the To do) or Resigned, with the dates
      door<Record<string, StaffResignation>>(user.id, 'admin_read', 'staff_resignations', {}).catch(() => ({} as Record<string, StaffResignation>)),
      // R51 (5200, 5201): each person's own phone line (last 4 digits only) and their manager or team
      door<Record<string, LineRow>>(user.id, 'admin_read', 'staff_lines', {}).catch(() => ({} as Record<string, LineRow>)),
      door<Teams>(user.id, 'admin_read', 'staff_teams', {}).catch((): Teams => ({ managers: [], people: {} })),
      door<VoicemailData>(user.id, 'admin_read', 'staff_voicemails', {}).catch((): VoicemailData => ({ voicemails: [], leavers: [] }))]);
    const waitingFor = new Map(approvals.map((a) => [a.user_id, a]));
    const staffIds = new Set(s.staff.map((r) => String(r.id)));
    const nameChanges = allNameChanges.filter((n) => staffIds.has(n.user_id));
    const torontoToday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    // REQ-611, REQ-708: search, and current staff only unless "previous hires" is ticked
    const tsp = (await searchParams) ?? {};
    const tq = (tsp.q ?? '').trim(); const tall = tsp.all === '1';
    const waitingIds = new Set(approvals.map((a) => a.user_id));
    const roster = tsp.roster ? await door<{ checked: number; in_group_no_portal: string[]; portal_not_in_group: Array<{ user_id: string; name: string }>; no_phone: Array<{ user_id: string; name: string }>; unreadable: string[] }>(user.id, 'admin_read', 'staff_team_roster', { numbers: tsp.roster }).catch(() => null) : null;
    const fnWords = (r: R) => (r.profile ? staffFns(r.profile as R).map((f) => STAFF_FN_LABEL[f]).join(' ') : '');
    const staffRows = filterStaff(s.staff as Array<R & { id: string }>, { q: tq, all: tall, waiting: waitingIds }, fnWords);
    const hiddenStaff = hiddenCount(s.staff as Array<R & { id: string }>, waitingIds);
    // REQ-1529: the one onboarding or the one set of pay details an alert opened
    if (tsp.approve || tsp.pay) {
      const one = approvals.filter((a) => a.user_id === tsp.approve), pay = payChecks.filter((x) => x.id === tsp.pay);
      return (<>
        <PageHead title={tsp.approve ? 'Approve onboarding' : 'Check pay details'} kicker="From an alert"><Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/settings/staff">All staff</Link></PageHead>
        {one.length > 0 && <Card title="Waiting for your approval" testId="staff-one-approval"><OnboardingApprovals admin refresh={['/admin/settings/staff']} rows={one} /></Card>}
        <PayCheckCard items={pay} refresh={['/admin/settings/staff']} />
        {!one.length && !pay.length && <p className="small" data-testid="staff-one-over">Nothing waits here any more: it was decided already.</p>}
      </>);
    }
    // REQ-553: who waits for approval comes before the page title, so Approve is in the first screen at 375 px too
    return (<>
      {approvals.length > 0 && (tq ? filterApprovals(approvals, tq).length > 0 : true) && <Card title="Waiting for your approval" id="onboarding-approvals-card" testId="staff-top-approvals" tone="next"><OnboardingApprovals admin refresh={['/admin/settings/staff']} rows={filterApprovals(approvals, tq)} /></Card>}
      {head}
      <NameChangeCard items={nameChanges} refresh={['/admin/settings/staff']} />
      <PayCheckCard items={payChecks} refresh={['/admin/settings/staff']} />
      {/* r48 FE (3197): what looks wrong on each staff member's record */}
      <DataIssuesCard userId={user.id} audience="staff" refresh="/admin/settings/staff" />
      <p className="small" data-testid="onboarding-pipeline-link">Hiring and onboarding in one place, stage by stage: <Link prefetch={false} className="link" href="/admin/hiring?tab=stages">People &gt; Hiring &gt; Pipeline</Link>.</p>
      <GetForm className="row adm-filters" action="/admin/settings/staff" aria-label="Find staff" data-testid="staff-filter">
        <label className="field"><span className="field__label">Find a person</span><input className="input" type="search" name="q" defaultValue={tq} placeholder="Name, email, role or function" data-testid="staff-search" /></label>
        <label className="check"><input type="checkbox" role="switch" className="switch" name="all" value="1" defaultChecked={tall} data-testid="staff-show-all" /> <span>Show previous hires and inactive{hiddenStaff > 0 && !tall ? ` (${hiddenStaff} hidden)` : ''}</span></label>
        <button className="btn btn--ghost btn--sm" type="submit">Show</button>{(tq || tall) && <Link prefetch={false} className="link small" href="/admin/settings/staff">Clear</Link>}
      </GetForm>

      {/* REQ-784 (6634): the Team WhatsApp group checked against the portal, both ways; nothing is removed by this check */}
      <details className="adm-more" data-testid="team-roster" open={Boolean(tsp.roster)}>
        <summary>Check the Team chat members</summary>
        <GetForm className="stack" action="/admin/settings/staff" aria-label="Team chat roster">
          <label className="field"><span className="field__label">Paste the group member numbers, one a line</span><textarea className="input" name="roster" rows={4} defaultValue={tsp.roster ?? ''} data-testid="team-roster-input" /></label>
          <button className="btn btn--sm" type="submit">Check</button>
        </GetForm>
        {roster && (<div className="stack" data-testid="team-roster-result">
          <p className="small">{roster.checked} numbers read.</p>
          <p className="small" data-testid="roster-in-group-only"><b>In the group, no staff account ({roster.in_group_no_portal.length}):</b> {roster.in_group_no_portal.join(', ') || 'none'}. Remove them in WhatsApp (not the two owners).</p>
          <p className="small" data-testid="roster-portal-only"><b>Staff not in the group ({roster.portal_not_in_group.length}):</b> {roster.portal_not_in_group.map((x) => x.name).join(', ') || 'none'}.</p>
          {roster.no_phone.length > 0 && <p className="small" data-testid="roster-no-phone"><b>No phone on file ({roster.no_phone.length}):</b> {roster.no_phone.map((x) => x.name).join(', ')}.</p>}
          {roster.unreadable.length > 0 && <p className="small muted">Lines with no number: {roster.unreadable.join(', ')}.</p>}
        </div>)}
      </details>

      <Card title={`Staff (${staffRows.length})`}><Table list="staff" rows={staffRows.filter((x) => !isTestStaffEmail(x.email))} empty="No one matches: clear the search, or tick Show previous hires and inactive." testId="staff" cols={[{ key: 'full_name', label: 'Name', render: (r) => <><Link prefetch={false} className="link" href={`/admin/staff/${String(r.id)}`} data-testid={`person-${String(r.email)}`}>{String(r.full_name || r.email || '')}</Link>{access[String(r.id)]?.preferred_name ? <span className="small muted"> ({access[String(r.id)]!.preferred_name})</span> : null}{access[String(r.id)]?.locked_at ? <> <span className="adm-flag adm-flag--red" data-testid={`locked-${String(r.email)}`}>{access[String(r.id)]!.lock_reason === 'townhall' ? 'Locked: two townhalls missed' : 'Locked for inactivity'}</span></> : null}
          {waitingFor.get(String(r.id))?.step === 'whatsapp' ? <span className="cr-sub small" data-testid={`wa-tag-${String(r.email)}`}><span className="adm-flag">Tag them in the team WhatsApp group</span> They cannot confirm the groups until you have.</span> : null}
          {r.status !== 'active' && !access[String(r.id)]?.locked_at ? <span className="cr-sub small" data-testid={`ended-${String(r.email)}`}><span className="adm-flag adm-flag--red">Access ended</span>{access[String(r.id)]?.ended_on ? ` ${dayWords(String(access[String(r.id)]!.ended_on))}` : ''}. {access[String(r.id)]?.end_reason ? `Reason: ${access[String(r.id)]!.end_reason}` : 'No reason was recorded.'}</span> : null}
          {outOfChat[String(r.id)] ? <span className="cr-sub small" data-testid={`not-in-chat-${String(r.email)}`}><span className="adm-flag adm-flag--red">Not in the Team chat</span> Access ends {dayWords(String(outOfChat[String(r.id)]!.deadline).slice(0, 10))} unless they join.</span> : null}
          {access[String(r.id)]?.location ? <span className="cr-sub small muted">{access[String(r.id)]!.location}</span> : null}
          {(access[String(r.id)]?.townhalls_missed ?? 0) > 0 ? <> <span className="adm-flag" data-testid={`th-missed-${String(r.email)}`}>Missed {access[String(r.id)]!.townhalls_missed} townhall{access[String(r.id)]!.townhalls_missed === 1 ? '' : 's'} (8 weeks)</span></> : null}
          {(() => { const x = resigned[String(r.id)]; const b = resignBadge(x, r.status === 'active'); if (!x || !b) return null;
            return <span className="cr-sub small" id={`resign-${String(r.id)}`} data-testid={`resign-${String(r.email)}`}><span className={`adm-flag${b.tone === 'amber' ? ' adm-flag--red' : ''}`}>{b.label}</span>
              {' '}Notice given {dayWords(x.resigned_on)}{x.by_self ? '' : ` (recorded by ${x.recorded_by})`}{x.started_on ? `; started ${dayWords(x.started_on)}` : ''}.{x.reason ? ` Reason: ${x.reason}` : ''}
              {x.task_id ? <> <Link prefetch={false} className="link" href="/admin/tasks?queue=admin" data-testid={`resign-todo-${String(r.email)}`}>{x.task_open ? 'Offboarding To do' : 'Offboarding To do (done)'}</Link></> : null}</span>; })()}</> }, { key: 'email', label: 'Email' }, { key: 'roles', label: 'Roles', render: (r) => accountRoleWords(r.roles as string[] | null, r.profile as StaffKindFacts | null) },
        { key: 'fn', label: 'Functions', render: (r) => { const p = r.profile as R | null; if (!p) return ''; return staffFns(p).map((f) => `${STAFF_FN_LABEL[f]}${f === 'sales' && p.sales_work_mode ? ` (${p.sales_work_mode === 'remote' ? 'remote' : 'in person'})` : ''}${f === 'field' && p.field_function ? ` (${label(p.field_function)})` : ''}`).join(', '); } }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'last_sign_in_at', label: 'Last sign-in', render: (r) => t(r.last_sign_in_at ?? access[String(r.id)]?.last_active_at ?? null) },
        { key: 'limits', label: 'Limits', render: (r) => { const p = r.profile as R | null; return p ? `${$(p.single_limit_cents)} / ${$(p.dual_approval_threshold_cents)}` : ''; } },
        { key: 'line', label: 'Phone line', render: (r) => (r.profile as R | null) && r.status === 'active' ? <StaffLine user={String(r.id)} name={String(r.full_name ?? '')} line={lines[String(r.id)] ?? null} testId={`line-${String(r.email)}`} free={voicemails.leavers.some((l) => l.line.status === 'active')} /> : '' },
        { key: 'team', label: 'Manager', render: (r) => { const t = teams.people[String(r.id)]; if (!(r.profile as R | null) || r.status !== 'active') return '';
          return <span className="stack" data-testid={`team-${String(r.email)}`}>
            <span className="small">{t?.is_manager ? `Manager, team of ${t.team}` : t?.manager ? `Managed by ${t.manager}` : 'No manager'}</span>
            <span className="adm-actions">
              <Act action="staff_manager_set" payload={{ user_id: r.id, manager: !t?.is_manager }} label={t?.is_manager ? 'Not a manager' : 'Make manager'} testId={`team-mgr-${String(r.email)}`} refresh={['/admin/settings/staff']}
                confirm={t?.is_manager ? `${String(r.full_name)} stops managing; their team of ${t.team} is unassigned. Go on?` : undefined} done="Saved." />
              {!t?.is_manager && <Act action="staff_team_set" payload={{ user_id: r.id }} label={t?.manager ? 'Change manager' : 'Assign to a manager'} title={`${String(r.full_name)}'s manager`} submitLabel="Save"
                testId={`team-set-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Saved: both are told."
                fields={[{ name: 'manager_id', label: 'Manager', type: 'select', value: t?.manager_id ?? '', options: [['', 'No manager'], ...teams.managers.filter((m) => m.id !== String(r.id)).map((m) => [m.id, m.name] as [string, string])] }]} />}
            </span></span>; } },
        { key: 'academy', label: 'Academy', render: (r) => <Suspense fallback={null}><AcademyCell read={academyRead} id={String(r.id)} email={String(r.email)} /></Suspense> },
        { key: 'act', label: 'Actions', render: (r) => r.id === user.id ? <span className="muted small">you</span> : <details className="adm-more" open={tq !== '' && staffRows.length === 1} data-testid={`staff-actions-${String(r.email)}`}><summary className="link small">Actions</summary><span className="adm-actions">
          {access[String(r.id)]?.locked_at && <Act action="staff_unlock" payload={{ user_id: r.id }} label="Unlock" variant="primary" testId={`unlock-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Unlocked: they can sign in again." />}
          {waitingFor.has(String(r.id)) && !waitingFor.get(String(r.id))!.self && (waitingFor.get(String(r.id))!.step === 'whatsapp'
            ? <Act ops action="staff_whatsapp_approve" payload={{ user: r.id }} label="Approve onboarding" variant="primary" confirm={`Mark ${String(r.full_name)}'s WhatsApp groups confirmed and approve their onboarding? Their portal opens now.`} testId={`row-approve-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Approved." />
            : <Act ops action="staff_onboarding_approve" payload={{ user: r.id }} label="Approve onboarding" variant="primary" confirm={`Approve ${String(r.full_name)}'s onboarding? Their portal opens now.`} testId={`row-approve-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Approved." />)}
          {r.status === 'active' && <PasswordLinkButton userId={String(r.id)} testId={`pw-${String(r.email)}`} />}
          {r.status === 'active' && (r.profile as R | null) && staffFns(r.profile as R).filter((f) => f !== 'field')
            .map((f) => <ViewAsButton key={f} user={String(r.id)} portal="va" fn={f} label={`View as (${STAFF_FN_LABEL[f]})`} testId={`view-as-${String(r.email)}-${f}`} />)}
          {r.status === 'active' && (r.profile as R | null) && staffFns(r.profile as R).includes('field') && <ViewAsButton user={String(r.id)} portal="field" label={`View as (${STAFF_FN_LABEL.field})`} testId={`view-as-${String(r.email)}-field`} />}
          {(r.profile as R | null) && <StaffFunctions user={String(r.id)} functions={staffFns(r.profile as R)} salesMode={((r.profile as R).sales_work_mode as string | null) ?? null} fieldRole={((r.profile as R).field_function as string | null) ?? null} testId={`functions-${String(r.email)}`} />}
          {(r.profile as R | null) && <SaveFormLimits id={String(r.id)} p={r.profile as R} />}
          {(r.profile as R | null) && <Act action="staff_rename" payload={{ user_id: r.id }} label="Change name" title={`Change ${String(r.full_name ?? '')}'s name`} submitLabel="Save the name"
            testId={`rename-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Saved: the name on their account and agreements is changed."
            fields={[{ name: 'full_name', label: 'Full name', type: 'text', required: true, value: String(r.full_name ?? ''), hint: 'As it should appear on their agreements.' }, { name: 'reason', label: 'Reason (kept in the log)', type: 'text' }]} />}
          {(r.profile as R | null) && r.status === 'active' && <Act action="staff_phone_set" payload={{ user_id: r.id }} label="Change phone number" title={`Change ${String(r.full_name ?? '')}'s phone number`} submitLabel="Save the number"
            testId={`phone-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Saved: job texts and calls go to the new number. They are emailed about it."
            fields={[{ name: 'phone', label: 'New mobile number', type: 'text', required: true, hint: 'Canadian or US, 10 digits.' }, { name: 'reason', label: 'Reason (kept in the log)', type: 'text', required: true }]} />}
          {(r.profile as R | null)?.va_function ? <>
            <Link prefetch={false} className="link small" href={`/admin/staff/${String(r.id)}/scorecard`}>Scorecard</Link>
            <Link prefetch={false} className="link small" href={`/admin/staff/${String(r.id)}/sales`} data-testid={`sales-${String(r.email)}`}>Sales</Link>
</> : null}
          {(r.profile as R | null) && r.status === 'active' && (resigned[String(r.id)]?.status === 'pending'
            ? <>
              <Act action="staff_resign_last_day" payload={{ user: r.id }} label="Change last day" title={`${String(r.full_name)}'s last day`} submitLabel="Save" testId={`resign-day-${String(r.email)}`} refresh={['/admin/settings/staff']}
                done="Saved: they are emailed the new last day." fields={[{ name: 'last_day', label: 'Last day', type: 'date', required: true, value: resigned[String(r.id)]!.last_day, hint: 'Earlier or later, from today. Their access ends after this day.' }]} />
              <Act action="staff_resign_withdraw" payload={{ user_id: r.id }} label="Withdraw resignation" confirm={`Withdraw ${String(r.full_name)}'s resignation? They stay on the team and the offboarding To do closes.`} testId={`resign-withdraw-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Withdrawn." />
            </>
            : <Act action="staff_resign" payload={{ user_id: r.id }} label="Record a resignation" title={`${String(r.full_name)} resigned`} submitLabel="Record" testId={`resign-record-${String(r.email)}`} refresh={['/admin/settings/staff']}
                done="Recorded: they are emailed the confirmation and the offboarding To do is open."
                fields={[{ name: 'last_day', label: 'Last day', type: 'date', required: true, value: torontoToday, hint: 'Today ends their access now; a later day ends it after that day.' }, { name: 'reason', label: 'Reason (as they gave it)', type: 'textarea' }]} />)}
          {r.status === 'active' ? <Act action="staff_end" payload={{ user: r.id }} label={resigned[String(r.id)]?.status === 'pending' ? 'End access now' : 'End access'} variant="danger" title={`End ${String(r.full_name)}'s access now`} submitLabel="End access" testId={`end-${String(r.email)}`} refresh={['/admin/settings/staff']} done="Ended: the staff portal is closed to them." fields={[{ name: 'reason', label: 'Why (they and Admin see this)', type: 'textarea', required: true, hint: 'The staff portal closes to them at once.' }]} />
            : <Act action="staff_restore" payload={{ user: r.id }} label="Restore" refresh={['/admin/settings/staff']} />}</span></details> }]} /></Card>
      <Card title="Invite"><p className="small muted">Add a person you found yourself: no application. Name, email and the work are needed. An invitation email lets them choose a password. Owners and investors are invited from <Link prefetch={false} className="link" href="/admin/portals#invite">Admin &gt; Portals</Link>.</p><InviteForm roles={['staff']} testId="staff-invite" /></Card>
      {await (async () => {
        const acc = await door<{ allowed: string[]; test: string[]; holders: Array<{ email: string; name: string | null; allowed: boolean; test: boolean }> }>(user.id, 'ops_read', 'admin_access').catch(() => null);
        if (!acc) return null;
        return (
          <Card title="Admin access" testId="admin-access">
            <p className="small">Only these addresses can hold the Admin role. The database refuses it for anyone else, and invitations do not offer it.</p>
            <AdminAccessForm allowed={acc.allowed} />
            <p className="small muted">Automated test account: {acc.test.join(', ')}. It is used by the verify workflow, is not a person and cannot be removed here.</p>
            <ul className="adm-list" data-testid="admin-holders">{acc.holders.map((h) => <li key={h.email}><span>{h.email}{h.name ? ` (${h.name})` : ''}</span><span className="small">{h.test ? 'automated test account' : h.allowed ? 'allowed' : 'not on the list'}</span></li>)}</ul>
          </Card>);
      })()}
      {await (async () => {
        const sm = await read<SalesModes>('sales_modes').catch(() => null);
        return sm ? <SalesModesCard data={sm} /> : null;
      })()}
      <Card title="Voicemails and phone lines" testId="staff-voicemails-card"><StaffVoicemails data={voicemails} /></Card>
      <Card title="Staff agreements" testId="staff-agreements"><AgreementGate rows={(await door<AgreementGateRow[]>(user.id, 'ops_read', 'staff_agreements_status', {}).catch(() => [] as AgreementGateRow[])).filter((r) => !isTestStaffEmail(r.email))} />
        <StaffAgreements rows={(await door<StaffAgreementRow[]>(user.id, 'ops_read', 'staff_agreements', {}).catch(() => [] as StaffAgreementRow[])).filter((r) => !isTestStaffEmail(r.email))} today={new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())} /></Card>
    </>);
  }
  }
  notFound();
}

function SaveFormLimits({ id, p }: { id: string; p: R }) {
  return <details><summary className="link small">Limits</summary><SaveForm table="staff_profiles" rowKey={id} compact fields={[{ name: 'single_limit_cents', label: 'Single limit', type: 'money', value: p.single_limit_cents }, { name: 'dual_approval_threshold_cents', label: 'Second approval above', type: 'money', value: p.dual_approval_threshold_cents }]} /></details>;
}

// R23 (0220): one IndexNow sender's last answer in words: status, Bing's message, and how long it waits
type IxAnswer = { status: number | null; error: string | null; at: string | null; until: string | null };
function ixLine(a: IxAnswer | undefined, t: (x: string) => string): string {
  if (!a || !a.at) return 'Nothing sent yet';
  const msg = a.error ? (/"message":"([^"]+)"/.exec(a.error)?.[1] ?? a.error).slice(0, 120) : '';
  return `last answer ${a.status ?? 'none'} ${t(a.at)}${msg ? ` (${msg})` : ''}${a.until ? `; waits until ${t(a.until)}` : ''}`;
}

/** REQ-741: the card processor's name as staff read it. */
function processorName(p: string): string { return p === 'airwallex' ? 'Airwallex' : p; }

// REQ-1188: how often AI engines named us in the 30 accident prompts, by week; the form records a run
async function AiAnswers({ admin }: { admin: string }) {
  type W = Array<{ week: string; engine: string; asked: number; cited: number }>;
  const rows = await rpc('server_ai_check_weeks', { p_admin: admin }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as W).catch(() => [] as W);
  type Bot = Array<{ bot: string; hits: number; ok: number; e5xx: number; last: string }>;
  const bots = await rpc('server_ai_bot_week', { p_admin: admin }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as Bot).catch(() => [] as Bot);
  const name = (k: string) => AI_ENGINES.find(([e]) => e === k)?.[1] ?? k;
  return (<>
    <Card title="Named in AI answers about an accident (last 12 weeks)" testId="ai-check-weeks">
      {rows.length ? <Table list="ai-answer-weeks" rows={rows as unknown as R[]} rowKey={(r) => `${String(r.week)}-${String(r.engine)}`} cols={[{ key: 'week', label: 'Week from', render: (r) => String(r.week) }, { key: 'engine', label: 'Engine', render: (r) => name(String(r.engine)) },
        { key: 'asked', label: 'Questions', num: true }, { key: 'cited', label: 'Named us', render: (r) => `${String(r.cited)} (${Math.round((Number(r.cited) / Math.max(Number(r.asked), 1)) * 100)}%)` }]} />
        : <p className="small muted">No run yet. The first run is the baseline.</p>}
    </Card>
    <Card title="AI and search bots on the site (last 7 days)" testId="ai-bot-week">
      <p className="small muted">Counted by the name the bot gives itself, so a look-alike can be in the count.</p>
      {bots.length ? <Table order="totals by bot" rows={bots as unknown as R[]} rowKey={(r) => String(r.bot)} cols={[{ key: 'bot', label: 'Bot', render: (r) => String(r.bot) }, { key: 'hits', label: 'Pages read', num: true },
        { key: 'ok', label: 'Answered 200', num: true }, { key: 'e5xx', label: 'Server errors', num: true }, { key: 'last', label: 'Last seen', render: (r) => t(r.last) }]} />
        : <p className="small muted">No bot seen yet. Counting starts when the website with this change is live.</p>}
    </Card>
    <Card title="Record a run" testId="ai-check-record"><AiAnswerCheck today={new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Toronto' })} /></Card>
  </>);
}
