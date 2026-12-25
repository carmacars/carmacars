import type { AdminPage } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { CapturedContacts, type CapturedData } from '@/features/capture/CapturedContacts';
import { ExpiredOfferLeads, type ExpiredLead, type LeadPhoneState } from './ExpiredOfferLeads';
import { GameLeads, type GameLeadsData } from '@/features/games/GameLeads';
import { LeadDashboard } from '@/features/leads-dashboard/LeadDashboard';
import { listDays, rangeOf, type LeadDashboardData } from '@/features/leads-dashboard/model';
import { leadsWithCars } from '@/server/lead-cars';
import { NewRenterLeads, SHOWN_BELOW } from '@/features/sales-leads/LeadList';
import type { LeadList } from '@/features/sales-leads/model';
import { carChosen, readCarChoice } from '@/features/car-picker/model';
import { listOrder } from '@/server/list-sorts';


// People > Renters > Leads (migration 0069; r27: a tab of Renters, /admin/leads redirects). r35 (0950): the new leads first
// (live chat, contact form, phone box, requests not sent, missed calls, Live visitors), as cards with their actions; the
// expired offers, the contacts typed into forms and the discount game leads below, folded.
export async function Leads({ ctx: { read, list, user }, sp }: { ctx: Pick<AdminPage, 'read' | 'list' | 'user'>; sp: Record<string, string | undefined> }) {
  const range = rangeOf(sp.range);
  const [fresh, d, cap, exp, dash] = await Promise.all([leadsWithCars((q) => read<LeadList>('sales_leads', q), user.id, { type: 'renter', status: 'open', sort: 'newest', limit: 60 }, sp, SHOWN_BELOW).catch(() => null),
    read<GameLeadsData>('game_leads', { q: sp.q, status: sp.status, days: listDays(range) }).catch(() => null),
    read<CapturedData>('captured_contacts', { q: sp.q, days: 30 }).catch(() => ({ open: 0, rows: [] })),
    list<ExpiredLead>('leads', { eq: { source: ['expired_offer'] }, ...(await listOrder(sp.sort, 'expired-offer-leads')), limit: carChosen(readCarChoice((n) => sp[n])) ? 500 : 50 }).catch(() => ({ rows: [] as ExpiredLead[], count: 0 })),
    read<LeadDashboardData>('lead_dashboard', { range }).catch(() => null)]);
  // 2870: Show the phone to the lead's salesperson, as on the lead cards
  const ids = exp.rows.filter((r) => r.phone).map((r) => r.id);
  const phones = ids.length ? await read<LeadPhoneState>('lead_phone_state', { leads: ids }).catch(() => ({} as LeadPhoneState)) : ({} as LeadPhoneState);
  return (<><PageHead title="Renter leads" purpose="People who are not renters yet." />
    <div className="stack">{fresh && <NewRenterLeads d={fresh} base="/admin/sales-leads" listHref="/admin/sales-leads?type=renter" />}
      {dash ? <LeadDashboard d={dash} base="/admin/renters?tab=leads" sp={sp} settingsHref="/admin/settings/discount-games" />
        : <p className="alert alert--warn" role="status" data-testid="lead-dashboard-unavailable"><span>The leads dashboard did not load just now. Reload the page in a minute.</span></p>}
      <details data-testid="older-leads-expired"><summary className="link">Expired offers ({exp.count})</summary><ExpiredOfferLeads rows={exp.rows} count={exp.count} phones={phones} /></details>
      <details data-testid="older-leads-captured"><summary className="link">Contacts typed into forms ({cap.open})</summary><CapturedContacts d={cap} renterBase="/admin/renters" /></details>
      <details data-testid="older-leads-games" open={Boolean(sp.q || sp.status)}><summary className="link">Discount game leads</summary>{d ? <><GameLeads d={d} base="/admin/renters?tab=leads" sp={sp} bookingBase="/admin/bookings" /></>
        : <p className="alert alert--warn" role="status" data-testid="game-leads-unavailable"><span>The discount game leads did not load just now. Reload the page in a minute.</span></p>}</details></div></>);
}
