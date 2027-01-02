import Link from '@/components/Link';
import { CarCopyPanel, type CarCopyData } from '@/features/seo/CarCopyPanel';
import '@/features/live/live.css';
import { CarInterest, type Interest } from '@/features/live/CarInterest';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Act } from '@/features/admin/Act';
import { GeminiRedoCar } from '@/features/listing/Showroom';
import { PhotoViews } from '@/features/listing/PhotoViews';
import { MoreActions } from '@/features/admin/NextStep';
import { TiresForm } from '@/features/vehicles/TiresForm';
import { Registration, type RegistrationData } from '@/features/vehicles/Registration';
import { MasterCalendar, type CalData } from '@/features/admin/MasterCalendar';
import { rangeFrom } from '@/features/admin/range';
import { coverName } from '@/features/car/studio';
import { PrepareProgress } from '@/features/field-portal/PrepareProgress';
import type { PrepareProgressData } from '@/features/field-portal/prepare';
import { $, Badge, BookingLink, Card, Kv, PageHead, Table, Tabs, t, d, label } from '@/features/admin/ui';
import { sentence } from '@/features/admin/words';

import { DeleteCar } from '@/features/supply/DeleteCar';
import { RateCardForm } from '@/features/rates/RateCardForm';
import { CarLeadTime } from '@/features/rates/LeadTimeEditor';
import { PriceLimitsForm, PriceLimitsView } from '@/features/rates/PriceLimits';
import type { CarLimits, Limits } from '@/features/rates/price-limits';
import type { Tier } from '@/features/rates/lead-time';
import { adminOwners } from '@/server/admin/data';
import { InsurerConfirm } from '@/features/admin/InsurerConfirm';
import { autoCardFields, autoSource } from '@/features/supply/auto-defaults';
import '@/features/admin/todo/todo.css';
import { CarMaintenancePanel } from '@/features/maintenance/Views';
import { CarTermsTable, type CarTermsData } from '@/features/owner-billing/CarTerms';
import type { CarMaintenance } from '@/features/maintenance/model';
import { OwnerHandoffs } from '@/features/handover/OwnerHandoffs';
import { ProfitExtras } from '@/features/profit-extras/ProfitExtras';
import type { PageCtx } from '@/features/shared-pages/context';
import { vehicleCan } from '@/features/shared-pages/viewer';
import { vehicleTab, vehicleTabs } from './tabs';
import { HashTab } from './HashTab';
import { ValueFuel, type ValueFuelData } from './ValueFuel';
import { CarLocation } from '@/features/tracking/CarLocation';
import type { CarLoc } from '@/features/tracking/location';
import { GovernmentForms, type GovData } from '@/features/onboarding/GovernmentForms';
import { plateMissing } from '@/features/vehicles/plate';
import { PhoneCar, PhoneFold } from '@/features/phone/Phone';
import { carPics } from '@/server/car-pics';
import { bigPic } from '@/lib/car-pic';
import { money } from '@/lib/format';

type R = Record<string, unknown>;
type PriceLimitsRead = { owner_id: string | null; owner: Limits; car: Limits; effective: CarLimits };
type V = R & { id: string; name: string; plate: string | null; vin: string; status: string; management_mode: string; class: string | null; colour: string | null; odometer_km: number | null;
  fleet_number: string | null; allows_18_to_20: boolean; bookings_enabled: boolean; extension_offers?: boolean; is_sample: boolean; home_location: string | null; enrollment_date: string | null; exit_date: string | null;
  owner: { id: string; legal_name: string } | null; listing: R | null; rate_card: R | null; rate_history: R[]; fee_overrides: R[]; classes: string[];
  fee_types: Array<{ code: string; label: string; unit: string; default: { amount_cents: number | null; percent_bps: number | null; source: string } | null }>;
  coverage_prices: R[]; schedule: R | null; terms: R | null; documents: R[]; tracker: { device: R; status: R | null } | null; bookings: R[]; transitions: string[]; intake: R | null;
  supply_type: string; supply_label: string; partner: { id: string; business_name: string; partner_number: string; commission_bps: number | null } | null; commission_bps: number | null;
  commission_effective_bps: number | null; retired_at: string | null; retired_reason: string | null; delete_blockers: string[]; bookings_ahead: number; auto_defaults?: R };

// "Set automatically" next to a value that came from the defaults (0087), with where it came from, until a person changes it
function Auto({ source, id }: { source: string | null; id: string }) {
  return source ? <> <span className="small muted" title={source} data-testid={`auto-${id}`}>(Set automatically)</span></> : null;
}

// r31 "Simple": one vehicle page for Admin and staff (03-admin.md section 8.2, 05-va.md). An Admin gets every tab; Fleet
// and customer service the car, its listing state and its documents, Fleet also the rates, the owner handoffs and the
// maintenance (owner terms, fees and Revenue Share stay with an Admin: the database leaves them out of the staff read);
// Finance opens a car only for its maintenance and bills (0089). The tabs are the Admin's, each where the viewer's
// function uses it (./tabs); an old #maintenance link moves to its tab (HashTab).
export async function VehiclePage({ ctx, id, sp }: { ctx: PageCtx; id: string; sp: Record<string, string | undefined> }) {
  const { viewer, read, list, user, ops } = ctx;
  const can = vehicleCan(viewer);
  if (!can) notFound();
  if (!can.admin) return StaffVehicle({ ctx, id, sp }); // called, so its 404 answers as a 404
  const v = await read<V | null>('vehicle', { id });
  if (!v) notFound();
  // six tabs; Rates and Fees are one (an old ?tab=fees opens Rates & fees)
  const tabs = vehicleTabs(can);
  const tab = vehicleTab(tabs, sp.tab, sp.record);
  const base = `/admin/vehicles/${id}`;
  const rc = v.rate_card ?? {};
  const tires = await ops<{ tire_size: string | null; tire_season: string | null } | null>('vehicle_tires', { vehicle_id: id }).catch(() => null);
  const P = { vehicle: id };
  const refresh = [base, '/admin/vehicles'];
  // interest in the car on the site (0060)
  const interest = tab === 'overview' ? await read<Interest>('vehicle_interest', { vehicle_id: id }).catch(() => null) : null;
  // 1205: the car's price limits (its own and its owner's)
  const limits = tab === 'rates' ? await ops<PriceLimitsRead>('price_limits', { vehicle_id: id }).catch(() => null) : null;
  // 1400 and 1402: the value card coverage is checked against, the tank and the grade the fuel shortfall uses
  const valueFuel = tab === 'overview' ? await ops<ValueFuelData>('vehicle_value_fuel', { vehicle_id: id }).catch(() => null) : null;
  // r48 (3041): where the car is now
  const lettering = tab === 'overview' ? await ops<{ override: string | null; model: string | null; trim: string | null }>('vehicle_lettering_get', { vehicle_id: id }).catch(() => null) : null;
  const loc = tab === 'overview' ? await ops<CarLoc>('tracker_car', { vehicle: id }).catch(() => null) : null;
  const at = new Date().getTime();
  const classes = tab === 'overview' ? (await list<{ code: string; label: string }>('vehicle_classes', { eq: { is_active: true }, order: 'sort_order', asc: true })).rows : [];
  const classWord = (c: string | null) => classes.find((x) => x.code === c)?.label ?? sentence(c);
  const cal = tab === 'calendar' ? await (async () => { const { from } = rangeFrom(sp.start, 'month'); return read<CalData>('calendar', { from: from.toISOString(), to: new Date(from.getTime() + 31 * 86_400_000).toISOString(), vehicle: id }); })() : null;
  const slug = v.listing?.slug ? String(v.listing.slug) : null;
  // the owner terms of a program owner's car (0135), on the Records tab
  const carTerms = tab === 'records' && v.supply_type === 'program_owner' && !v.is_shareholder_owned
    ? await ops<CarTermsData>('car_terms', { vehicle_id: id }).catch(() => null) : null;
  // the listing's state (0070): what is missing, the checklist, Publish now, the fleet policy
  const ls = await ops<ListingState>('listing_state', { vehicle_id: id }).catch(() => null);
  const [partners, owners] = tab === 'overview' ? await Promise.all([ops<Array<{ id: string; business_name: string }>>('partners').catch(() => []), adminOwners(user)]) : [[], []];
  // a car with no real photo shows sample photos on its listing (0054)
  // what goes with the car on a delete: requests that never confirmed or took money (0064)
  const delPreview = tab === 'overview' ? await ops<{ removes: Array<{ booking_number: string; status: string; text: string }> }>('vehicle_delete_preview', { vehicle_id: id }).catch(() => null) : null;
  // r35 UX (1107): the next rental's preparation by field staff (the add-ons in the car), read only
  const prepare = tab === 'overview' ? await ops<PrepareProgressData | null>('prepare_progress', { vehicle: id }).catch(() => null) : null;
  const usingSamples = ((await ops<Array<{ vehicle_id: string }>>('vehicles_using_samples').catch(() => [])) ?? []).some((x) => x.vehicle_id === id);
  const supplier = v.supply_type === 'company' ? 'Company fleet'
    : v.supply_type === 'partner' && v.partner ? <Link prefetch={false} className="link" href={`/admin/partners/${v.partner.id}`}>{v.partner.business_name}</Link>
    : v.owner ? <Link prefetch={false} className="link" href={`/admin/owners/${v.owner.id}`}>{v.owner.legal_name}</Link> : 'no owner';
  // the app's head of the page: the car on its stage with the four facts asked for most
  const pics = await carPics([{ vehicle_id: id }]);
  const next = v.bookings.filter((b) => typeof b.pickup_at === 'string' && Date.parse(b.pickup_at) > at && ['confirmed', 'pending_payment'].includes(String(b.status))).map((b) => String(b.pickup_at)).sort()[0];
  return (
    <>
      <PhoneCar name={v.name} pic={bigPic(pics[id]) ?? null}
        pills={[v.retired_at ? { label: 'Retired' } : { label: sentence(v.status), tone: v.status === 'on_rent' ? 'ink' : v.status === 'available' ? 'ok' : 'warn' }, ...(usingSamples ? [{ label: 'Using sample photos', tone: 'warn' as const }] : [])]}
        facts={[...(typeof rc.daily_rate_cents === 'number' ? [{ icon: 'tag', value: money(rc.daily_rate_cents), label: 'A day' }] : []), { icon: 'calendar', value: next ? d(next) : 'None', label: 'Next booking' },
          { icon: 'speed', value: v.odometer_km ? `${v.odometer_km.toLocaleString('en-CA')} km` : 'Not known', label: 'Odometer' }, { icon: 'eye', value: v.listing?.status === 'published' ? 'Yes' : 'Not yet', label: 'On the site' }]}>
      <PageHead kicker={<><Link prefetch={false} className="link" href="/admin/vehicles">Vehicles</Link> · {v.fleet_number ?? ''} {v.plate} · {supplier}</>}
        title={<>{v.name} {v.retired_at ? <Badge s="retired">Retired</Badge> : <Badge s={v.status} />}{usingSamples && <> <Badge s="needs_review">Using sample photos</Badge></>}</>}>
        {slug && v.listing?.status === 'published' && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/cars/${slug}`} target="_blank">Public page</Link>}
        <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/vehicles/incident-cards`} data-testid="incident-card-link">Incident card</Link>
        <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/finance?tab=invoices&new=1&car=${id}`} data-testid="invoice-top">New invoice</Link>
        {/* r43 (2690): this car's outside photos made again with Gemini only */}
        <GeminiRedoCar vehicle={id} />
      </PageHead>
      </PhoneCar>
      <Tabs current={`${base}?tab=${tab}`} items={tabs.map(([k, l]) => [`${base}?tab=${k}`, l] as [string, string])} />
      <HashTab tabs={tabs.map(([k]) => k)} current={tab} />
      {prepare && <PrepareProgress d={prepare} title={`Next rental ${prepare.booking_number}: preparation`} />}
      {tab === 'maintenance' && <CarMaintenancePanel m={await ops<CarMaintenance>('maint_vehicle', { vehicle_id: id })} base="/admin" autoRecord={sp.record === '1'} />}
      {/* r29 (0581): the car's kickbacks and repair costs */}
      {tab === 'profit' && <ProfitExtras userId={user.id} level="vehicle" id={id} sp={sp} base={`${base}?tab=profit`} />}
      {/* 0264: a car added before its VIN or plate: an onboarding draft until one is added */}
      {v.id_pending === true && <div className="alert alert--warn" role="status" data-testid="vehicle-id-needed"><span className="alert__title">VIN or plate needed</span>
        <span>Added before its VIN or plate was known. Until one is added it is not listed, not bookable and not put on the fleet policy.</span>
        <Act ops action="vehicle_id_set" payload={{ vehicle_id: id }} label="Add the VIN or plate" variant="primary" refresh={refresh} testId="vehicle-id-set"
          fields={[{ name: 'vin', label: 'VIN (17 characters)', type: 'vin' }, { name: 'plate', label: 'Plate', type: 'text' }]} /></div>}
      {/* REQ-141 (5212): no real plate on file (empty or a placeholder such as XXXXXXXX): not published or handed over until added */}
      {v.id_pending !== true && plateMissing(v.plate) && v.supply_type !== 'partner' && !v.is_sample && !v.retired_at && !['exited', 'total_loss', 'declined'].includes(v.status) && (
        <div className="alert alert--warn" role="status" id="plate" data-testid="vehicle-plate-needed"><span className="alert__title">Plate needed</span>
          <span>No real plate on file ({v.plate?.trim() || 'empty'}).{v.supply_type === 'program_owner' ? ' The owner is asked by email to add it once the car is registered.' : ''} Until it is added the car is not published or handed over.</span>
          <Act ops action="vehicle_plate_set" payload={{ vehicle_id: id }} label="Add the plate" variant="primary" refresh={refresh} testId="vehicle-plate-set"
            fields={[{ name: 'plate', label: 'Plate', type: 'text', required: true }]} /></div>)}
      {tab === 'overview' && (
        <div className="adm-cols adm-cols--2">
          <Card title="Where the car is" testId="vehicle-location"><CarLocation d={loc} at={at} mapHref="/admin/vehicles/tracking" /></Card>
          <Card title="Notes" testId="vehicle-notes">
            <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{typeof v.notes === 'string' && v.notes ? v.notes : <span className="muted">No notes.</span>}</p>
            <Act ops action="vehicle_notes_set" payload={{ vehicle_id: id }} label="Edit the notes" refresh={refresh} testId="vehicle-notes-edit"
              fields={[{ name: 'notes', label: 'Notes', type: 'textarea', value: typeof v.notes === 'string' ? v.notes : '' }]} />
          </Card>
          {lettering && (
            <PhoneFold title="Name behind the first photo" icon="camera" hint="What the studio photo says"><Card title="Name behind the first photo" testId="vehicle-lettering">
              <p className="small">The first photo shows <strong data-testid="vehicle-lettering-word">{coverName(lettering) || 'no name'}</strong> behind the car{lettering.override ? ' (set by hand)' : ', made from the model and trim'}.</p>
              <Act ops action="vehicle_lettering_set" payload={{ vehicle_id: id }} label="Set the name" refresh={refresh} testId="vehicle-lettering-set"
                fields={[{ name: 'name', label: 'Name (up to 18 letters; empty: from the model and trim)', value: lettering.override ?? '', hint: 'The photo is drawn again within minutes.' }]} />
            </Card></PhoneFold>
          )}
          <PhoneFold title="Identity and status" icon="car" hint="VIN, plate, class, mode"><Card title="Identity and status">
            <Kv rows={[['Fleet number', <span key="fn">{v.fleet_number ?? ''}<Auto id="fleet_number" source={autoSource(v.auto_defaults, 'fleet_number', v.fleet_number)} /></span>],
              ['VIN', v.vin], ['Plate', v.plate ?? ''], ['Class', classWord(v.class)], ['Classes on the site', v.classes.map(classWord).join(', ')], ['Colour', v.colour ?? ''], ['Odometer', v.odometer_km ? `${v.odometer_km.toLocaleString('en-CA')} km` : ''],
              ['Mode', label(v.management_mode)], ['Enrolled', d(v.enrollment_date)], ['Exit date', d(v.exit_date)], ['Drivers 18 to 20', <span key="yd">{v.allows_18_to_20 ? 'Allowed' : 'Not allowed'}<Auto id="allows_18_to_20" source={autoSource(v.auto_defaults, 'allows_18_to_20', v.allows_18_to_20)} /></span>], ['Bookings', v.bookings_enabled ? 'Open' : 'Closed']]} />
            <div className="adm-actions">
              {ls?.can_insure && <InsurerConfirm vehicleId={id} name={v.name} refresh={refresh} label="Insurer confirmed" testId="vehicle-insurer-confirm" />}
              {v.transitions.length > 0 && <Act action="vehicle_status" payload={P} label="Change status" fields={[{ name: 'status', label: 'New status', type: 'select', required: true, options: v.transitions.map((s) => [s, label(s)]) }]} refresh={refresh} />}
              <MoreActions start testId="vehicle-more-identity">
              {/* 0352: the fleet page opens on Trending; a pinned car leads it (1 first), whatever its score */}
              <Act action="fleet_pin" payload={{ vehicle_id: id }} label={v.listing?.pinned_rank ? `Pinned to the top (${String(v.listing.pinned_rank)})` : 'Pin to the top of /cars'} testId="vehicle-pin"
                fields={[{ name: 'rank', label: 'Place at the top of the fleet page (1 first; empty to unpin)', type: 'number', value: v.listing?.pinned_rank ? String(v.listing.pinned_rank) : '' }]} refresh={refresh} />
              <Act action="vehicle_classes" payload={P} label="Classes" fields={[{ name: 'classes', label: 'Classes (comma separated codes)', type: 'list', value: v.classes, hint: classes.map((c) => c.code).join(', ') }]} refresh={refresh} />
              </MoreActions>
            </div>
          </Card></PhoneFold>
          <PhoneFold title="Tires" icon="gear" hint="Size and season"><Card title="Tires" testId="vehicle-tires"><TiresForm vehicleId={id} size={tires?.tire_size ?? null} season={tires?.tire_season ?? null} /></Card></PhoneFold>
          <PhoneFold title="Edit details" icon="file" hint="Plate, colour, odometer, class"><Card title="Edit details">
            <Act inline action="vehicle_save" payload={P} nest="values" label="Save details" refresh={refresh} testId="vehicle-save" fields={[
              { name: 'plate', label: 'Plate', value: v.plate }, { name: 'colour', label: 'Colour', value: v.colour }, { name: 'odometer_km', label: 'Odometer (km)', type: 'number', value: v.odometer_km },
              { name: 'fleet_number', label: 'Fleet number', value: v.fleet_number }, { name: 'class', label: 'Deposit class', type: 'select', value: v.class, options: classOptions(classes, v.class) },
              { name: 'home_location', label: 'Home area', value: v.home_location }, { name: 'allows_18_to_20', label: 'Drivers aged 18 to 20 allowed', type: 'bool', value: v.allows_18_to_20 },
              { name: 'bookings_enabled', label: 'Open for bookings', type: 'bool', value: v.bookings_enabled },
              { name: 'extension_offers', label: 'Renters extend themselves', type: 'bool', value: v.extension_offers ?? true, hint: 'At the extension discount, approved at once when the car is available. Off: renters of this car ask and staff approve, at the regular price.' }]} />
          </Card></PhoneFold>
          <PhoneFold title="Value for the Protection Plan" icon="shield" hint="What the car is worth"><Card title="Value for the Protection Plan" testId="vehicle-cover-value">
            {(() => {
              const rc = (v.rentalcover ?? {}) as { allowed?: boolean; value_cents?: number | null; source?: string; cap_cents?: number; car_mode?: 'on' | 'off' | null; partner_enabled?: boolean | null; switch_on?: boolean };
              const src: Record<string, string> = { replacement_value: 'your value (override)', black_book: 'Canadian Black Book', estimate: 'AI estimate from listing prices', unknown: 'unknown' };
              return <>
                <p className="small muted">Our own cars are always offered the Protection Plan. A partner car is offered it only when worth up to {$(rc.cap_cents ?? 9000000)}. The value used: your override when set, else the Canadian Black Book value, else an AI estimate from typical listing prices (made by itself within the free allowance). A partner exotic car with no value is not offered it.</p>
                <Kv rows={[['Canadian Black Book', v.black_book_value_cents ? `${$(v.black_book_value_cents)}${v.black_book_value_on ? `, ${d(String(v.black_book_value_on))}` : ''}` : 'None'],
                  ['AI estimate', v.estimated_value_cents ? `${$(v.estimated_value_cents)}${v.estimated_value_at ? `, ${d(String(v.estimated_value_at))}` : ''}` : 'None yet'],
                  ['Override', v.replacement_value_cents ? $(v.replacement_value_cents) : 'None'],
                  ['Value used', rc.value_cents ? `${$(rc.value_cents)} (${src[rc.source ?? 'unknown'] ?? rc.source})` : 'Unknown'],
                  ['Switch', rc.car_mode === 'on' ? 'On for this car' : rc.car_mode === 'off' ? 'Off for this car' : rc.partner_enabled === false ? `As its partner: off${rc.switch_on ? ', on here because insurance is included' : ''}` : 'On (the usual rule)'],
                  ['Protection Plan', <span key="pp" data-testid="vehicle-cover-allowed">{rc.allowed ? 'Offered' : 'Not offered: OPCF 27 or credit card coverage only'}</span>]]} />
                <div className="adm-actions">
                  <Act inline action="vehicle_cover_value" payload={{ vehicle_id: id }} label="Save" refresh={refresh} testId="vehicle-cover-value-save" fields={[
                    { name: 'black_book_value_cents', label: 'Canadian Black Book value', type: 'money', value: (v.black_book_value_cents as number | null) ?? null },
                    { name: 'replacement_value_cents', label: 'Override (optional: wins over every other value)', type: 'money', value: (v.replacement_value_cents as number | null) ?? null }]} />
                  {/* REQ-220 (5820): the car's own Protection Plan switch */}
                  <Act ops action="rentalcover_switch_save" payload={{ vehicle_id: id }} label="Protection Plan switch" refresh={refresh} testId="vehicle-rentalcover-switch" fields={[
                    { name: 'rentalcover_mode', label: 'Protection Plan on this car', type: 'select', value: rc.car_mode ?? '', options: [['', 'The usual rule (its partner\'s, else on)'], ['on', 'On'], ['off', 'Off']] }]} />
                  <Act ops action="vehicle_value_refresh" payload={{ vehicle_id: id }} label="Refresh the AI estimate" refresh={refresh} testId="vehicle-value-refresh" done="Asked: the estimate arrives within a few minutes." />
                </div>
              </>;
            })()}
          </Card></PhoneFold>
          <PhoneFold title="Value and fuel" icon="key" hint="Coverage value, tank and grade"><ValueFuel v={valueFuel} canEdit refresh={refresh} /></PhoneFold>
          <PhoneFold title="For sale" icon="tag" hint="Show it on the buy pages"><Card title="For sale" testId="vehicle-for-sale">
            <p className="small muted">With the flag and a price, the car shows at the top of its /buy pages.</p>
            <Kv rows={[['For sale', v.for_sale ? `Yes, ${v.asking_price_cents ? `$${(Number(v.asking_price_cents) / 100).toLocaleString('en-CA', { minimumFractionDigits: 2 })}` : 'no price'}` : 'No']]} />
            <Act inline action="vehicle_for_sale" payload={{ vehicle_id: id }} label="Save" refresh={refresh} testId="vehicle-for-sale-save" fields={[
              { name: 'for_sale', label: 'For sale', type: 'bool', value: !!v.for_sale }, { name: 'asking_price_cents', label: 'Asking price', type: 'money', value: (v.asking_price_cents as number | null) ?? null }]} />
          </Card></PhoneFold>
          <PhoneFold title="What we paid" icon="wallet" hint="Purchase price and date"><Card title="What we paid" testId="vehicle-purchase">
            <p className="small muted">Before HST. The car pages show only the average of the cars of a model against their Canadian Black Book value, never one car.</p>
            <Kv rows={[['Purchase price', v.purchase_price_cents ? `${$(v.purchase_price_cents as number)}${v.purchased_on ? `, ${d(String(v.purchased_on))}` : ''}` : 'Not entered']]} />
            <Act inline action="vehicle_purchase_set" payload={{ vehicle_id: id }} label="Save" refresh={refresh} testId="vehicle-purchase-save" fields={[
              { name: 'purchase_price_cents', label: 'Purchase price before HST', type: 'money', value: (v.purchase_price_cents as number | null) ?? null }, { name: 'purchased_on', label: 'Bought on', type: 'date', value: (v.purchased_on as string | null) ?? null }]} />
          </Card></PhoneFold>
          <PhoneFold title="Who supplies the car" icon="users" hint="Owner, partner or company" open={!!sp.added}><Card title="Who supplies the car" testId="vehicle-supply">
            {sp.added && <p className="alert alert--ok" role="status"><span>Car added, with its fleet number and standard settings. Values set automatically are marked on the Overview and the Rates tab: review them.</span></p>}
            <Kv rows={[['Supplied by', <span key="s" data-testid="vehicle-supply-label">{v.supply_label}</span>], ...(v.supply_type === 'partner' ? [['Partner', supplier] as [string, React.ReactNode],
              ['Commission', `${(v.commission_effective_bps ?? 0) / 100}%${v.commission_bps == null ? ' (the partner\'s)' : ' (this car\'s own)'}`] as [string, React.ReactNode]] : []),
              ['Revenue to CarmaCars', v.supply_type === 'company' ? '100%: no owner, no owner statement, fees or payouts' : v.supply_type === 'partner' ? 'The commission; the partner gets the rest' : 'The management fee (Revenue Share) in the owner\'s schedule']]} />
            <div className="adm-actions">
              <Act ops action="vehicle_set_supply" payload={{ vehicle_id: id }} label="Change who supplies it" refresh={refresh} testId="vehicle-set-supply"
                confirm="Only for a car with no booking under way and no owner schedule or invoices. Bookings already made keep their split."
                fields={[{ name: 'supply_type', label: 'Supplied by', type: 'select', required: true, value: v.supply_type, options: [['program_owner', 'A program owner'], ['company', 'CarmaCars (company fleet)'], ['partner', 'A partner rental company']] },
                  { name: 'partner_id', label: 'Partner (for a partner car)', type: 'select', options: partners.map((x) => [x.id, x.business_name] as [string, string]) },
                  { name: 'commission_bps', label: 'Commission (partner car; empty: the partner\'s)', type: 'percent' },
                  { name: 'owner_id', label: 'Owner (for a program owner\'s car)', type: 'select', options: owners.map((o) => [o.owner_id, o.legal_name] as [string, string]) }]} />
              <MoreActions start testId="vehicle-more-supply">
              {v.supply_type === 'partner' && <Act ops action="vehicle_set_commission" payload={{ vehicle_id: id }} label="Commission for this car" testId="vehicle-commission" refresh={refresh}
                fields={[{ name: 'commission_bps', label: 'Commission (empty: the partner\'s)', type: 'percent', value: v.commission_bps }]} />}
              {/* 0237: a car added under the wrong owner moves, while nothing for it is signed, issued or paid */}
              {v.supply_type === 'program_owner' && <Act action="vehicle_move_owner" payload={{ vehicle_id: id }} label="Move to another owner" refresh={refresh} testId="vehicle-move-owner"
                confirm="For a car added under the wrong owner. Its unsigned owner application and vehicle schedule are withdrawn (kept in the history) and its draft owner invoices deleted. Nobody is notified. Refused once anything for the car is signed, issued or paid."
                fields={[{ name: 'owner_id', label: 'Move to', type: 'select', required: true,
                  options: [['company', 'CarmaCars (owner not known yet)'] as [string, string], ...owners.filter((o) => o.owner_id !== v.owner?.id).map((o) => [o.owner_id, o.legal_name] as [string, string])] }]} />}
              </MoreActions>
            </div>
          </Card></PhoneFold>
          <PhoneFold title="Retire or delete" icon="trash" hint="The car leaves the fleet"><Card title="Retire or delete" testId="vehicle-retire-card">
            {v.retired_at ? <>
              <p className="small" data-testid="vehicle-retired">Retired on {d(v.retired_at)}: {v.retired_reason}. It takes no bookings and is off the calendars; its bookings, statements and payments stay.</p>
              <div className="adm-actions"><Act ops action="vehicle_restore" payload={{ vehicle_id: id }} label="Restore" confirm="The car takes bookings again. Publish its listing again when it is ready." refresh={refresh} testId="vehicle-restore" /></div>
            </> : <>
              <p className="small muted">For a car that leaves the fleet: unlisted, off the calendars, earnings stay.{v.bookings_ahead > 0 ? ` First cancel or move its ${v.bookings_ahead} booking(s) ahead.` : ''}</p>
              <div className="adm-actions"><Act ops action="vehicle_retire" payload={{ vehicle_id: id }} label="Retire this car" variant="danger" refresh={refresh} testId="vehicle-retire"
                fields={[{ name: 'reason', label: 'Reason (sold, returned to the owner, written off)', type: 'text', required: true }]} /></div>
            </>}
            <DeleteCar vehicleId={id} name={v.name} plate={v.plate} blockers={v.delete_blockers} removes={delPreview?.removes ?? []} />
          </Card></PhoneFold>
          <Card title="Bookings"><Table list="car-bookings" rows={v.bookings} empty="No bookings in the last 120 days." cols={[{ key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'pickup_at', label: 'Pickup', render: (r) => t(r.pickup_at) }, { key: 'return_at', label: 'Return', render: (r) => t(r.return_at) }, { key: 'renter', label: 'Renter' }, { key: 'total_cents', label: 'Total', num: true, render: (r) => $(r.total_cents) }]} /></Card>
          <PhoneFold title="Interest on the site" icon="eye" hint="Views and requests"><Card title="Interest on the site" testId="vehicle-interest"><CarInterest i={interest} /></Card></PhoneFold>
          <OwnerHandoffs vehicleId={id} userId={user.id} refresh={[`/admin/vehicles/${id}`]} />
        </div>
      )}
      {tab === 'rates' && (
        <div className="stack">
          <Card title="Rates from now" testId="rate-card">
            <p className="small muted">Rates, kilometres and deposit save together. A new rate card starts at the time you choose; bookings already made keep their rates. The public car page updates when you save.</p>
            {autoCardFields(v.rate_card).length > 0 && (
              <div className="small" data-testid="rate-card-auto"><b>Set automatically</b> from the defaults for this car (review them, then save to make them yours):
                <ul>{autoCardFields(v.rate_card).map((f) => <li key={f.key} data-testid={`auto-rate-${f.key}`}>{f.label}: {f.source}</li>)}</ul></div>)}
            <RateCardForm vehicleId={id} card={v.rate_card} refresh={refresh} />
          </Card>
          {limits && <Card title="Price limits" testId="vehicle-price-limits">
            <p className="small muted">The lowest and highest daily rate the owner accepts. Lead-time pricing, promo codes, discounts and prices typed by staff stay between them unless you allow a price outside them on the booking.</p>
            <PriceLimitsView limits={limits.effective} />
            <h3 className="d5">This car</h3>
            <PriceLimitsForm who="admin" scope="car" vehicleId={id} min={limits.car.min_daily_cents} max={limits.car.max_daily_cents} inherited={limits.owner} testId="price-limits-car" />
            {limits.owner_id && <><h3 className="d5">Every car of {v.owner?.legal_name ?? 'the owner'}</h3>
              <PriceLimitsForm who="admin" scope="owner" ownerId={limits.owner_id} vehicleId={id} min={limits.owner.min_daily_cents} max={limits.owner.max_daily_cents} testId="price-limits-owner" /></>}
          </Card>}
          <Card title="Lead-time pricing for this car" testId="vehicle-lead-time">
            <CarLeadTime vehicleId={id} mode={(v.lead_time_mode as 'program' | 'off' | 'own' | undefined) ?? 'program'} tiers={(v.lead_time_tiers as Tier[] | null) ?? null}
              programTiers={((v.lead_time_program as { tiers?: Tier[] } | undefined)?.tiers) ?? []} programOn={(v.lead_time_program as { enabled?: boolean } | undefined)?.enabled !== false} /></Card>
          <Card title="Rate history"><Table list="car-rates" rows={v.rate_history} cols={[{ key: 'effective_from', label: 'From', render: (r) => t(r.effective_from) }, { key: 'effective_to', label: 'To', render: (r) => t(r.effective_to) },
            { key: 'daily_rate_cents', label: 'Daily (a day)', num: true, render: (r) => $(r.daily_rate_cents) }, { key: 'weekend_rate_cents', label: 'Weekend (a day)', num: true, render: (r) => $(r.weekend_rate_cents) }, { key: 'weekly_rate_cents', label: 'Weekly (7 days)', num: true, render: (r) => $(r.weekly_rate_cents) },
            { key: 'monthly_rate_cents', label: 'Monthly (30 days)', num: true, render: (r) => $(r.monthly_rate_cents) }, { key: 'km_allowance_per_day', label: 'Km a day', num: true }, { key: 'overage_cents_per_km', label: 'Extra km', num: true, render: (r) => $(r.overage_cents_per_km) }, { key: 'deposit_cents', label: 'Deposit', num: true, render: (r) => $(r.deposit_cents) }, { key: 'set_by_name', label: 'Set by' }]} /></Card>
        </div>
      )}
      {tab === 'rates' && (
        <div className="stack">
          <Card title="Fees for this car" aside={<Act action="vehicle_deposit" payload={P} label="Deposit tier" fields={[{ name: 'amount_cents', label: 'Deposit', type: 'money', required: true, value: rc.deposit_cents }]} refresh={refresh} />}>
            <Table order="rate table of fees" rows={v.fee_types} rowKey={(r) => r.code} cols={[{ key: 'label', label: 'Fee' }, { key: 'unit', label: 'Per' },
              { key: 'default', label: 'In force', num: true, render: (r) => r.default ? (r.default.amount_cents !== null ? $(r.default.amount_cents) : `${(r.default.percent_bps ?? 0) / 100}%`) : null },
              { key: 'source', label: 'From', render: (r) => r.default?.source ?? '' },
              { key: 'act', label: 'Change', render: (r) => <span className="adm-actions"><Act action="fee_override" payload={{ ...P, fee: r.code }} label="Set for this car" title={`${r.label} for this car`} refresh={refresh} fields={[{ name: 'amount_cents', label: 'Amount', type: 'money' }, { name: 'percent_bps', label: 'or percentage', type: 'percent' }, { name: 'reason', label: 'Reason', type: 'text', required: true }]} />
                {r.default?.source === 'vehicle' && <Act action="fee_override_end" payload={{ ...P, fee: r.code }} label="Back to default" refresh={refresh} />}</span> }]} />
          </Card>
          <Card title="Protection Plan prices (this car or its class)"><Table order="price table by age" rows={v.coverage_prices} empty="The class table applies; set prices in Settings, Protection Plan prices." cols={[{ key: 'age_band', label: 'Age band' }, { key: 'amount_cents', label: 'Price', num: true, render: (r) => $(r.amount_cents) }, { key: 'per_day', label: 'Per day' }, { key: 'class_code', label: 'Class' }, { key: 'effective_from', label: 'From' }]} />
            <p className="small"><Link prefetch={false} className="link" href="/admin/settings/coverage">Edit the Protection Plan price table</Link></p></Card>
        </div>
      )}
      {tab === 'calendar' && <PhoneFold title="Turnaround between trips" icon="clock" hint="The time held between two trips"><div className="small" data-testid="vehicle-turnaround">Turnaround between trips on this car: <b>{v.turnaround_block_minutes == null ? 'as in Program settings' : `${String(v.turnaround_block_minutes)} minutes`}</b>{' '}
        <Act action="vehicle_turnaround" payload={{ vehicle: id }} label="Change" title="Turnaround between trips on this car" fields={[{ name: 'minutes', label: 'Minutes (empty: Program settings)', type: 'number', value: v.turnaround_block_minutes ?? '', hint: 'The time held between two trips on this car: the cleaning block after each trip, and the gap before the next pickup. It is not added twice.' }]} done="Saved." testId="turnaround-change" /></div></PhoneFold>}
      {tab === 'calendar' && cal && <Suspense><MasterCalendar initial={cal} vehicleId={id} defaultView="month" /></Suspense>}
      {tab === 'listing' && (
        <div className="adm-cols adm-cols--2">
          <Card title="Listing">
            {usingSamples && <p className="alert alert--warn" role="note" data-testid="vehicle-using-samples"><span className="alert__title">Using sample photos</span><span>This car has no real photos yet, so its listing shows sample photos, marked &quot;Sample photo&quot; on the site. It can be published as it is. Real photos replace the samples as soon as they are approved. <Link prefetch={false} className="link" href="/admin/settings/sample-photos">Sample photos</Link></span></p>}
            {v.listing ? <Kv rows={[['Status', <Badge key="s" s={String(v.listing.status)} />], ['Address', slug ? (v.listing.status === 'published' ? <Link prefetch={false} key="l" className="link" href={`/cars/${slug}`}>/cars/{slug}</Link> : `/cars/${slug} (not on the site while the listing is not published)`) : ''], ['Headline', String(v.listing.headline ?? '')], ['Published', t(v.listing.published_at)], ['Unpublished', `${t(v.listing.unpublished_at)} ${String(v.listing.unpublished_reason ?? '')}`], ['Sample car', v.is_sample ? 'Yes: a placeholder, hidden from search engines' : 'No']]} /> : <p className="small muted">No listing yet.</p>}
            <div className="adm-actions">
              {v.intake && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/listings/${String(v.intake.id)}`}>Open the listing review</Link>}
              {!v.intake && <Act action="listing_start" payload={{ vehicle_id: id }} label="Start a listing" go="/admin/listings/{intake_id}" />}
              {ls?.can_publish && ls.can_act && <Act action="listing_publish_now" payload={{ vehicle_id: id }} label="Publish now" variant="primary" refresh={refresh} testId="vehicle-publish" done={ls.needs_default_rates ? 'Published with the default rates. Change them on the Rates tab.' : 'Published.'} />}
              <MoreActions start testId="vehicle-more-listing">
              {v.is_sample && <Act action="vehicle_sample" payload={{ ...P, is_sample: false }} label="Not a sample" confirm="This car is real: its page goes into search results and the sitemap." refresh={refresh} testId="vehicle-sample-clear" />}
              {v.listing?.status === 'published' && <Act action="listing_unlist" payload={P} label="Unlist" variant="danger" refresh={refresh} fields={[{ name: 'reason', label: 'Reason', type: 'text', required: true }, { name: 'to_path', label: 'Redirect to (empty: the model page or 410)', type: 'text' }]} />}
              </MoreActions>
            </div>
          </Card>
          <ListingWarnings w={ls} vehicleId={id} name={v.name} ownerId={v.owner?.id ?? null} intakeId={v.intake ? String(v.intake.id) : null} refresh={refresh} />
          <CarCopyPanel d={await ops<CarCopyData>('car_copy', { vehicle: id }).catch(() => null)} slug={slug} />
          <div className="adm-span-2"><PhotoViews vehicle={id} /></div>
        </div>
      )}
      {/* 0237: the registration and the car's documents */}
      {tab === 'records' && sp.docs === 'failed' && <p className="alert alert--warn" role="status" data-testid="vehicle-docs-failed"><span>The car was added, but a document did not upload. Upload it again under Documents.</span></p>}
      {tab === 'records' && <Registration d={{ vehicle_id: id, vin: (v.vin as string | null) ?? null, year: (v.year as number | null) ?? null, body_type: ((v as Record<string, unknown>).body_type as string | null) ?? null,
        trim: ((v as Record<string, unknown>).trim as string | null) ?? null, permit_number: ((v as Record<string, unknown>).permit_number as string | null) ?? null,
        sticker_expires_on: ((v as Record<string, unknown>).sticker_expires_on as string | null) ?? null,
        ssc: { number: ((v as Record<string, unknown>).ssc_number as string | null) ?? null, issued_on: ((v as Record<string, unknown>).ssc_issued_on as string | null) ?? null,
          expires_on: ((v as Record<string, unknown>).ssc_expires_on as string | null) ?? null },
        documents: await ops<RegistrationData['documents']>('vehicle_documents', { vehicle_id: id }).catch(() => []) }} />}
      {/* r34 (0822): the car's government forms, made by themselves, with their download and Make again */}
      {tab === 'records' && v.supply_type === 'program_owner' && <GovernmentForms data={await ops<GovData>('government_forms', { vehicle_id: id }).catch(() => null)} viewer="admin" refresh={refresh} only={id} />}
      {tab === 'records' && (
        <div className="adm-cols adm-cols--2">
          {/* a program owner's car: the owner terms editor (0135), the same as the owner page's; others: their fixed terms */}
          {carTerms ? <div className="adm-span-2"><CarTermsTable data={carTerms} paths={refresh} title={`Owner terms${v.owner ? `: ${v.owner.legal_name}` : ''}`} testId="vehicle-terms" />
            {v.owner && <p className="small"><Link prefetch={false} className="link" href={`/admin/owners/${v.owner.id}`}>Every car of this owner</Link></p>}</div>
            : <Card title="Terms"><Kv rows={[['Supplied by', v.supply_type === 'partner' ? v.partner?.business_name ?? '' : v.supply_type === 'program_owner' ? v.owner?.legal_name ?? '' : 'CarmaCars'], ['Schedule', v.schedule ? String(v.schedule.schedule_number ?? '') : 'none'], ['Insurance Fee', $(v.terms?.insurance_fee_cents)], ['Tracker Fee', $(v.terms?.tracker_fee_cents)], ['Management fee (Revenue Share)', v.terms?.revenue_share_bps !== undefined ? `${Number(v.terms?.revenue_share_bps) / 100}%` : '']]} /></Card>}
          {/* 0400: the tracker's last report from its hot row; the map, trips and pairing are on Fleet tracking */}
          <Card title="Tracker" testId="vehicle-tracker">{v.tracker ? <Kv rows={[['Device', String(v.tracker.device.serial_number ?? '')], ['Last report', t(v.tracker.status?.reported_at ?? v.tracker.device.last_seen_at)],
            ['Speed', v.tracker.status ? `${String(v.tracker.status.speed_kmh)} km/h` : ''], ['Ignition', v.tracker.status ? (v.tracker.status.ignition_on ? 'on' : 'off') : ''],
            ['Tracker battery', v.tracker.status?.battery_pct != null ? `${String(v.tracker.status.battery_pct)}%` : ''], ['Odometer', v.tracker.status?.odometer_km != null ? `${String(v.tracker.status.odometer_km)} km` : '']]} /> : <p className="small muted">No tracker installed.</p>}
            <p className="small" data-testid="tracker-link"><Link prefetch={false} className="link" href="/admin/vehicles/tracking">Fleet tracking</Link>: the map, trips, alerts, and pairing a tracker with this car.</p></Card>
          <Card title="Documents"><Table list="car-documents" rows={v.documents} empty="No documents." cols={[{ key: 'title', label: 'Title' }, { key: 'kind', label: 'Kind' }, { key: 'created_at', label: 'Added', render: (r) => t(r.created_at) }]} /></Card>
        </div>
      )}
    </>
  );
}

// The listing's state and checklist (0070): only "Keeps it off the site" stops the listing; the rest are warnings, the
// fleet policy waits for the first handover.
type Item = { code: string; label: string; action: string; who: string; kind?: string; act?: string };
type ListingState = { public: boolean; can_publish: boolean; can_act: boolean; can_insure?: boolean; needs_default_rates: boolean; default_daily: { text?: string } | null;
  missing: Item[]; checklist: Item[]; handover_note: string | null; auto_publish: boolean };
const KIND: Record<string, string> = { handover: 'Before the first handover', records: 'Paperwork, tracked', listing: 'Makes the page better' };
// each checklist item's button (0078): where its work is done, or the work itself (Insurer confirmed)
const ONBOARDING = ['owner_details', 'documents', 'government_forms', 'signatures', 'witnessed_forms', 'upfront_payment', 'registry_visit', 'tracker_install', 'safety_certificate'];
function itemLink(x: Item, base: string, ownerId: string | null, intakeId: string | null): [string, string] | null {
  if (x.code === 'rates') return [`${base}?tab=rates`, 'Set the rates'];
  if (x.code === 'vin') return [`${base}?tab=overview`, 'Add the VIN'];
  if (['photos', 'photos_review', 'plates', 'details'].includes(x.code)) return intakeId ? [`/admin/listings/${intakeId}`, x.code === 'photos' ? 'Add photos' : 'Open the review'] : null;
  if (x.code === 'terms' && ownerId) return [`/admin/owners/${ownerId}?tab=terms`, 'Set the terms'];
  if (x.code === 'application') return ['/admin/applications', 'Open applications'];
  if (x.code === 'similar') return ['/admin/similar-cars', 'Check'];
  if (ONBOARDING.includes(x.code) && ownerId) return [`/admin/owners/${ownerId}`, 'Open the owner'];
  return null;
}
function ListingWarnings({ w, vehicleId, name, ownerId, intakeId, refresh }: { w: ListingState | null; vehicleId: string; name: string; ownerId: string | null; intakeId: string | null; refresh: string[] }) {
  if (!w) return null;
  const base = `/admin/vehicles/${vehicleId}`;
  const row = (x: Item) => {
    const l = itemLink(x, base, ownerId, intakeId);
    return (
      <li key={x.code} data-testid={`check-${x.code}`}><span><b>{x.label}</b>: {x.action}</span>
        {x.act === 'insurer_confirm' && w.can_insure ? <InsurerConfirm vehicleId={vehicleId} name={name} refresh={refresh} label="Insurer confirmed" testId="checklist-insurer-confirm" />
          : l ? <Link prefetch={false} className="btn btn--ghost btn--sm" href={l[0]}>{l[1]}</Link> : null}</li>);
  };
  return (
    <Card title={w.public ? 'On the site' : 'Not on the site yet'} testId="listing-warnings">
      {w.missing.length > 0 && <><p className="pt-kicker">Keeps it off the site</p><ul className="small gd-checklist">{w.missing.map(row)}</ul></>}
      {!w.public && w.needs_default_rates && w.default_daily?.text && <p className="small" data-testid="listing-default-rates">{w.default_daily.text}</p>}
      {(['handover', 'records', 'listing'] as const).map((k) => { const xs = w.checklist.filter((x) => x.kind === k); return xs.length ? (
        <div key={k}><p className="pt-kicker">{KIND[k]}</p><ul className="small gd-checklist">{xs.map(row)}</ul></div>) : null; })}
      {!w.missing.length && !w.checklist.length && <p className="small muted">Nothing open.</p>}
    </Card>
  );
}

// R23 (0233): the pricing class picker reads the class list (Settings > Vehicle classes), keeping the car's own class
// even when it is no longer shown
function classOptions(classes: Array<{ code: string; label: string }>, current: string | null | undefined): Array<[string, string]> {
  const o = classes.map((c) => [c.code, c.label] as [string, string]);
  return current && !o.some(([c]) => c === current) ? [[current, current], ...o] : o;
}

type StaffListingState = { public: boolean; can_publish: boolean; can_act: boolean; path: string | null; checklist: Array<{ code: string; label: string; action: string }>; missing: Array<{ code: string; label: string; action: string }> };

// The staff view of the same page: the Admin's tabs where the function uses them, read through the staff door.
async function StaffVehicle({ ctx, id, sp }: { ctx: PageCtx; id: string; sp: Record<string, string | undefined> }) {
  const { viewer, read, user, aal, own, ops } = ctx;
  const can = vehicleCan(viewer)!;
  const base = `/staff/vehicles/${id}`;
  const tabs = vehicleTabs(can);
  const tab = vehicleTab(tabs, sp.tab, sp.record);
  if (can.maintenanceOnly) {
    const m = await ops<CarMaintenance>('maint_vehicle', { vehicle_id: id }).catch(() => null);
    if (!m) notFound();
    return (<><PageHead record title={m.name} kicker={m.plate ?? ''} /><CarMaintenancePanel m={m} base="/staff" autoRecord={sp.record === '1'} />
      {/* r29 (0581): the car's kickbacks and repair costs */}
      <h2 className="d4 mt-h">Kickbacks and repairs</h2><ProfitExtras userId={user.id} aal={aal} level="vehicle" id={id} sp={sp} base={base} /></>);
  }
  const c = await read<R & { id?: string; documents?: R[] } | null>('vehicle', { id }).catch(() => null);
  if (!c?.id) notFound();
  const [rates, maint, ls] = await Promise.all([
    // Fleet enters the rates (0064): the form shows only to Fleet (the database refuses anyone else)
    can.rates && tab === 'rates' ? ops<{ current: R | null }>('rate_card_form', { vehicle: id }).catch(() => null) : null,
    // the car's maintenance (0089), for Fleet
    can.maintenance && tab === 'maintenance' ? ops<CarMaintenance>('maint_vehicle', { vehicle_id: id }).catch(() => null) : null,
    // the listing (0070): Publish now and what is still open, for Fleet and customer service
    tab === 'listing' ? own<StaffListingState>('listing_state', { vehicle_id: id }).catch(() => null) : null]);
  // r35 UX (1107): the next rental's preparation by field staff, read only
  const prepare = tab === 'overview' ? await ops<PrepareProgressData | null>('prepare_progress', { vehicle: id }).catch(() => null) : null;
  // 1205: the price limits in force, read only (an Admin or the owner sets them)
  const limits = can.rates && tab === 'rates' ? await ops<PriceLimitsRead>('price_limits', { vehicle_id: id }).catch(() => null) : null;
  const staffValueFuel = tab === 'overview' ? await ops<ValueFuelData>('vehicle_value_fuel', { vehicle_id: id }).catch(() => null) : null;
  // r48 (3041): where the car is now, for every staff role (read only)
  const loc = tab === 'overview' ? await ops<CarLoc>('tracker_car', { vehicle: id }).catch(() => null) : null;
  const at = new Date().getTime();
  return (
    <>
      <PageHead record title={`${String(c.year ?? '')} ${String(c.make ?? '')} ${String(c.model ?? '')}`} kicker={String(c.plate ?? '')}>
        {viewer.role === 'staff' && viewer.fn === 'fleet' && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/staff/vehicles/incident-cards`} data-testid="incident-card-link">Incident card</Link>}
      </PageHead>
      <Tabs current={`${base}?tab=${tab}`} items={tabs.map(([k, l]) => [`${base}?tab=${k}`, l] as [string, string])} />
      <HashTab tabs={tabs.map(([k]) => k)} current={tab} />
      {prepare && <PrepareProgress d={prepare} title={`Next rental ${prepare.booking_number}: preparation`} />}
      {tab === 'overview' && <div className="adm-cols adm-cols--2">
        <Card title="Where the car is" testId="vehicle-location"><CarLocation d={loc} at={at} mapHref="/staff/fleet/map" /></Card>
        <Card title="Vehicle"><Kv rows={[['Plate', String(c.plate ?? '')], ['Colour', String(c.colour ?? '')], ['Status', sentence(c.status)], ['Odometer', c.odometer_km ? `${String(c.odometer_km)} km` : ''], ['Class', sentence(c.class)]]} /></Card>
        {can.ownerHandoffs && <OwnerHandoffs vehicleId={id} userId={user.id} aal={aal} refresh={[base]} />}
        <ValueFuel v={staffValueFuel} canEdit={viewer.role === 'staff' && viewer.fn === 'fleet'} refresh={[base]} />
      </div>}
      {tab === 'rates' && rates && <Card title="Rates and kilometres" testId="va-rates"><p className="small muted">Rates, kilometres and deposit save together. Bookings already made keep their rates.</p>
        <RateCardForm vehicleId={id} card={rates.current} refresh={[base]} testId="va-rate-form" /></Card>}
      {tab === 'rates' && limits && <Card title="Price limits" testId="va-price-limits"><p className="small muted">The lowest and highest daily rate the owner accepts. Offers, promo codes and lead-time pricing stay between them; an Admin can allow a price outside them on one booking.</p>
        <PriceLimitsView limits={limits.effective} /></Card>}
      {tab === 'listing' && ls && <Card title={ls.public ? 'On the site' : 'Not on the site yet'} testId="va-listing">
        {ls.missing.length > 0 && <ul className="small">{ls.missing.map((m) => <li key={m.code}><b>{m.label}</b>: {m.action}</li>)}</ul>}
        {ls.checklist.length > 0 && <><p className="pt-kicker">Open items (the car stays listed)</p><ul className="small">{ls.checklist.map((m) => <li key={m.code}><b>{m.label}</b>: {m.action}</li>)}</ul></>}
        {!ls.missing.length && !ls.checklist.length && <p className="small muted">Nothing open.</p>}
        {can.publish && ls.can_publish && ls.can_act && <Act ops action="listing_publish_now" payload={{ vehicle_id: id }} label="Publish now" variant="primary" refresh={[base]} testId="va-publish" done="Published." />}
      </Card>}
      {tab === 'listing' && can.publish && <PhotoViews vehicle={id} />}
      {tab === 'maintenance' && maint && <CarMaintenancePanel m={maint} base="/staff" autoRecord={sp.record === '1'} />}
      {tab === 'profit' && <ProfitExtras userId={user.id} aal={aal} level="vehicle" id={id} sp={sp} base={`${base}?tab=profit`} />}
      {tab === 'records' && (c.supply_type ?? 'program_owner') === 'program_owner' && <GovernmentForms data={await own<GovData>('government_forms', { vehicle_id: id }).catch(() => null)} viewer="staff" refresh={[base]} only={id} />}
      {tab === 'records' && <Card title="Documents"><Table list="car-files" rows={c.documents ?? []} empty="No documents." cols={[{ key: 'title', label: 'Title' }, { key: 'kind', label: 'Kind', render: (r) => label(r.kind) }, { key: 'created_at', label: 'Added', render: (r) => t(r.created_at) }]} /></Card>}
    </>
  );
}
