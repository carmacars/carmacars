import { Act, type Field } from '@/features/admin/Act';
import { Badge, Card, Table, Tabs, d } from '@/features/admin/ui';
import { HolidayGreetings, type Greetings } from './HolidayGreetings';

// The promo calendar (REQ-669, migration 5823): Admin > Marketing > Promo calendar, and Sales > Marketing > Promo calendar
// read only. A promo for every holiday, sale and GTA event; the discount, the reward and the end date are the Admin's and
// the promo waits until they are filled.
export type PromoState = { status: 'off' | 'needs_settings' | 'scheduled' | 'live' | 'ended'; missing: string[]; starts_on: string | null; until: string | null; email_on: string | null; ends_on: string | null };
export type PromoRow = {
  id: string; slug: string; name: string; kind: 'holiday' | 'sale' | 'event'; is_active: boolean; starts_on_set: string | null;
  discount_bps: number | null; discount_cents: number | null; reward_cents: number | null; offer: string | null; state: PromoState;
  code: string | null; rewards: number; campaign: { status: string; audience: number; sent: number; created_at: string } | null;
};
export type PromoData = { can_edit: boolean; lead_days: number | null; rows: PromoRow[]; greetings: Greetings };

const KIND: Record<PromoRow['kind'], string> = { holiday: 'Holiday', sale: 'Sale', event: 'GTA event' };
const STATUS: Record<PromoState['status'], [string, string]> = {
  live: ['published', 'Live'], scheduled: ['approved', 'Scheduled'], needs_settings: ['needs_review', 'Needs your settings'], ended: ['closed', 'Ended'], off: ['hidden', 'Off']
};
const money = (c: number | null) => (c == null ? 'not set' : c === 0 ? 'none' : `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: c % 100 ? 2 : 0 })}`);

function editFields(r: PromoRow): Field[] {
  return [
    ...(r.kind === 'sale' ? [{ name: 'starts_on', label: 'Sale starts (its email goes that day)', type: 'date', value: r.starts_on_set, required: true } as Field] : []),
    { name: 'ends_on', label: 'Last day the code works', type: 'date', value: r.state.ends_on, required: true },
    { name: 'discount_bps', label: 'Discount: percent off the rental charge (or an amount below)', type: 'percent', value: r.discount_bps },
    { name: 'discount_cents', label: 'Discount: amount off the rental charge', type: 'money', value: r.discount_cents },
    { name: 'reward_cents', label: 'Reward credited to every renter account (0 for none)', type: 'money', value: r.reward_cents, required: true },
    { name: 'is_active', label: 'Promo on', type: 'bool', value: r.is_active }
  ];
}

export function PromoCalendar({ d: data, refresh }: { d: PromoData; refresh: string[] }) {
  const waiting = data.rows.filter((r) => r.state.status === 'needs_settings').length;
  return (
    <Card title="Promo calendar" testId="promo-calendar" tone={waiting ? 'warn' : undefined}
      aside={data.can_edit ? <Act action="promo_calendar_save" label="Add a sale" variant="primary" testId="promo-add-sale" refresh={refresh} done="Added. Now fill in its dates and amounts."
        fields={[{ name: 'name', label: 'Sale name', required: true, placeholder: 'Spring sale' }]} /> : undefined}>
      <p className="small muted">A holiday or event promo goes {data.lead_days ?? 'the reward notice'} days before it starts; a sale goes on its start date. Nothing goes until the discount, the reward and the end date are filled in.</p>
      {waiting > 0 && <p className="alert alert--warn" role="note" data-testid="promo-waiting"><span>{waiting} {waiting === 1 ? 'promo needs' : 'promos need'} your settings before {waiting === 1 ? 'it' : 'they'} can go.</span></p>}
      <Table<PromoRow> order="the promo calendar, the next first" testId="promo-list" rows={data.rows} rowKey={(r) => r.id} empty="No promos yet. Holidays and events are added by themselves."
        cols={[
          { key: 'name', label: 'Promo', render: (r) => <span>{r.name}<br /><span className="xs muted">{KIND[r.kind]}{r.state.starts_on ? `, ${d(r.state.starts_on)}${r.state.until && r.state.until !== r.state.starts_on ? ` to ${d(r.state.until)}` : ''}` : ''}</span></span> },
          { key: 'status', label: 'Status', render: (r) => <span><Badge s={STATUS[r.state.status][0]}>{STATUS[r.state.status][1]}</Badge>{r.state.missing.length > 0 && <><br /><span className="xs muted" data-testid={`promo-missing-${r.slug}`}>Missing: {r.state.missing.join(', ')}</span></>}</span> },
          { key: 'offer', label: 'Offer', render: (r) => <span>{r.offer ?? 'Discount not set'}<br /><span className="xs muted">Reward {money(r.reward_cents)}</span></span> },
          { key: 'email_on', label: 'Email', render: (r) => (r.campaign ? <span className="num">{r.campaign.sent.toLocaleString('en-CA')} of {r.campaign.audience.toLocaleString('en-CA')} sent</span> : r.state.email_on ? d(r.state.email_on) : 'Date unknown') },
          { key: 'code', label: 'Code', render: (r) => (r.code ? <span><b>{r.code}</b>{r.state.ends_on ? <><br /><span className="xs muted">until {d(r.state.ends_on)}</span></> : null}{r.rewards > 0 ? <><br /><span className="xs muted num">{r.rewards} rewards credited</span></> : null}</span> : '') },
          ...(data.can_edit ? [{ key: 'act', label: 'Actions', render: (r: PromoRow) => <Act action="promo_calendar_save" payload={{ id: r.id }} label="Edit" testId={`promo-edit-${r.slug}`} refresh={refresh} fields={editFields(r)} /> }] : [])
        ]} />
    </Card>
  );
}

/** The page under its head: Promos, or Holiday greetings (?view=greetings), each its own address. */
export function PromoViews({ d: data, path, view }: { d: PromoData; path: string; view?: string }) {
  const greetings = view === 'greetings';
  return (<>
    <Tabs label="Promos and greetings" current={greetings ? `${path}?view=greetings` : path} items={[[path, 'Promos'], [`${path}?view=greetings`, 'Holiday greetings']]} />
    {greetings ? <HolidayGreetings g={data.greetings} canEdit={data.can_edit} refresh={[path]} /> : <PromoCalendar d={data} refresh={[path]} />}
  </>);
}
