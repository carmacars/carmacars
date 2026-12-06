// The owner application as the wizard holds it (form_drafts.data, form code "owner_application").
// Licence numbers are never kept in a draft (the database removes them on write); they are asked
// again after a resume. Everything is checked again by the database on submit.
export interface ApplyVehicle {
  key: string;
  vin: string; year: string; make: string; model: string; trim: string; colour: string; fuel: string; plate: string; odometer_km: string; /** REQ-551: the km at which the next oil change is due */ next_oil_change_km: string;
  current_insurer: string; branded: '' | 'no' | 'yes'; damage: '' | 'no' | 'yes'; damage_details: string;
  held_by: '' | 'individual' | 'corporation'; title_status: '' | 'owned_outright' | 'financed' | 'leased';
  finance_party_name: string; finance_party_account: string; finance_permission: '' | 'attached' | 'not_obtained' | 'proceed';
  management_mode: '' | 'managed' | 'self_managed' | 'turo_only'; onboarding_method: string; owners_lien: '' | 'elect' | 'decline';
  new_corporation_name: string; decoded: boolean;
  /** 0290: read from the permit photo: the Ontario permit number and the plate sticker expiry (YYYY-MM-DD) */
  permit_number?: string; sticker_expires_on?: string;
  /** the decode's details in one line ("Sedan · 5 seats · Gas"), and whether the owner opened the fields to edit (0082) */
  details?: string; editing?: boolean;
  /** 0710: the fleet supplier route: the car's tier, chosen when it is added and locked from then on. */
  lease_tier?: '' | 'regular' | 'troubled';
  /** 0710: who the car is registered to now: his corporation, an officer moving it in, or a seller (name, address, date) */
  fleet_transfer?: FleetTransfer;
}
export interface FleetTransfer { registered_to: '' | 'corporation' | 'officer' | 'seller'; name: string; address: string; date: string }
export const REGISTERED_TO = [
  ['corporation', 'My corporation', 'Only the lease forms: CarmaCars holds the plates while it leases the car.'],
  ['officer', 'Me or another officer, personally', 'We also fill the forms that move it into your corporation.'],
  ['seller', 'A seller: the corporation is buying it', 'The seller signs the transfer on the back of the ownership; we fill the rest.']
] as const;
export interface ApplyOwner {
  owner_type: '' | 'individual' | 'corporation'; first_name: string; middle_name: string; last_name: string;
  corporation_name: string; corporation_number: string; signing_officer_name: string; signing_officer_title: string;
  address: string; address_line1: string; address_line2: string; city: string; province: string; postal_code: string;
  email: string; phone: string; hst_number: string; licence_number: string; date_of_birth: string; referred_by: string;
  /** 0710: "Fleet supplier: lease your cars to CarmaCars" (a corporation only); empty: the standard routes. */
  route?: '' | 'fleet_supplier';
}
export interface ApplyState { step: number; owner: ApplyOwner; vehicles: ApplyVehicle[]; active: number;
  /** "I'll add my car later" (0087): the account and the owner record now, the first car from the owner portal */
  later?: boolean;
  /** the signed invitation a salesperson sent, or their personal link (0340): the application is credited to them */
  invite?: string;
  /** 0344: the first step (name, mobile, email, the car) is done; until then the wizard shows it */
  started?: boolean;
  /** 0344: the car and estimate handed over by the owner earnings calculator */
  calc?: CalcHandoff }

/** What the owner earnings calculator hands to the application (0344): the car it priced and its monthly estimate. */
export interface CalcHandoff { year?: number; make?: string; model?: string; vin?: string; estimate_cents?: number }

/** The application's address with the calculator's car and estimate: /list-your-car/apply?year=2021&make=Toyota&model=RAV4&est=145000 */
export function applyHref(c: CalcHandoff, base = '/list-your-car/apply'): string {
  const q = new URLSearchParams();
  if (c.vin) q.set('vin', c.vin);
  if (c.year) q.set('year', String(c.year));
  if (c.make) q.set('make', c.make);
  if (c.model) q.set('model', c.model);
  if (c.estimate_cents && Number.isFinite(c.estimate_cents)) q.set('est', String(Math.round(c.estimate_cents)));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

/** The calculator's hand-off read from the address, checked (0344). Null when it carries no car. */
export function readCalc(sp: Record<string, string | undefined>): CalcHandoff | null {
  const year = Number(sp.year);
  const c: CalcHandoff = {
    ...(Number.isInteger(year) && year >= 1980 && year <= 2100 ? { year } : {}),
    ...(sp.make && /^[\p{L}\p{N} .&'-]{1,40}$/u.test(sp.make) ? { make: sp.make.trim() } : {}),
    ...(sp.model && /^[\p{L}\p{N} .&'/+-]{1,60}$/u.test(sp.model) ? { model: sp.model.trim() } : {}),
    ...(sp.vin && /^[A-HJ-NPR-Z0-9]{17}$/i.test(sp.vin.trim()) ? { vin: sp.vin.trim().toUpperCase() } : {}),
    ...(sp.est && /^\d{1,9}$/.test(sp.est) ? { estimate_cents: Number(sp.est) } : {})
  };
  return c.vin || (c.year && c.make && c.model) ? c : null;
}

/** The first step (0344): the name, a mobile, an email, and the car by its VIN or its year, make and model (or the car
 *  later: the owner account can open without one, 0087). */
export function startErrors(o: ApplyOwner, v: ApplyVehicle | undefined, by: 'vin' | 'ymm' | 'later'): Record<string, string> {
  const e: Record<string, string> = {};
  if (!o.first_name.trim()) e.first_name = 'Enter your first name.';
  if (!o.last_name.trim()) e.last_name = 'Enter your last name.';
  if (o.phone.replace(/\D/g, '').length < 10) e.phone = 'Enter your mobile number, for example 647-555-0142.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email.trim())) e.email = 'Enter your email address, for example name@example.com.';
  if (by === 'later') return e;
  if (by === 'vin') { if (!/^[A-HJ-NPR-Z0-9]{17}$/i.test(cleanVin(v?.vin ?? ''))) e.vin = 'Enter the 17-character VIN, or choose year, make and model instead.'; }
  else {
    if (!v?.year) e.year = 'Choose the year.';
    if (!v?.make?.trim()) e.make = 'Choose the make.';
    if (!v?.model?.trim()) e.model = 'Choose the model.';
  }
  return e;
}

export const blankVehicle = (key: string): ApplyVehicle => ({
  key, vin: '', year: '', make: '', model: '', trim: '', colour: '', fuel: '', plate: '', odometer_km: '', next_oil_change_km: '', current_insurer: '', branded: '', damage: '', damage_details: '',
  held_by: '', title_status: '', finance_party_name: '', finance_party_account: '', finance_permission: '', management_mode: 'managed', onboarding_method: '', owners_lien: '',
  new_corporation_name: '', decoded: false
});
export const blankOwner = (): ApplyOwner => ({
  owner_type: '', first_name: '', middle_name: '', last_name: '', corporation_name: '', corporation_number: '', signing_officer_name: '', signing_officer_title: '',
  address: '', address_line1: '', address_line2: '', city: '', province: 'ON', postal_code: '', email: '', phone: '', hst_number: '', licence_number: '', date_of_birth: '', referred_by: ''
});
export const DRAFT_COOKIE = 'cc-owner-draft';
export const STEPS = ['About you', 'Your vehicles', 'How it will work', 'Review and submit'] as const;
/** 0710: the fleet supplier route skips "How it will work": every car is leased to CarmaCars at its tier, with no fees. */
export const isFleet = (o: Pick<ApplyOwner, 'owner_type' | 'route'>) => o.owner_type === 'corporation' && o.route === 'fleet_supplier';
export const TIERS = [
  ['regular', 'Regular', 'In good running order, ready to rent.'],
  ['troubled', 'Troubled', 'Needs work before it can be rented.']
] as const;

const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;
export const cleanVin = (v: string) => v.toUpperCase().replace(/[\s-]/g, '');
const POSTAL = /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i;

export function ownerErrors(o: ApplyOwner): Record<string, string> {
  const e: Record<string, string> = {};
  if (!o.owner_type) e.owner_type = 'Choose an individual or a corporation.';
  if (!o.first_name.trim()) e.first_name = 'Enter your first name as on your licence.';
  if (!o.last_name.trim()) e.last_name = 'Enter your last name as on your licence.';
  if (o.route === 'fleet_supplier' && o.owner_type !== 'corporation') e.owner_type = 'The fleet supplier route is for a corporation.';
  if (o.owner_type === 'corporation') {
    if (!o.corporation_name.trim()) e.corporation_name = o.route === 'fleet_supplier' ? 'Enter the corporation\'s legal name.' : 'Enter the corporation\'s name.';
    if (!o.corporation_number.trim()) e.corporation_number = 'Enter the corporation number.';
    if (!o.signing_officer_title.trim()) e.signing_officer_title = 'Enter your title, for example Director.';
    if (o.route === 'fleet_supplier' && !(o.signing_officer_name ?? '').trim() && !o.first_name.trim()) e.signing_officer_name = 'Enter the name of the officer who signs for the corporation.';
  }
  if (!o.address_line1.trim()) e.address_line1 = 'Enter the street address.';
  if (!o.city.trim()) e.city = 'Enter the city.';
  if (!POSTAL.test(o.postal_code.trim())) e.postal_code = 'A postal code looks like M5V 1A1.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email.trim())) e.email = 'Enter your email address.';
  if (o.phone.replace(/\D/g, '').length < 10) e.phone = 'Enter your phone number, for example 647-555-0142.';
  if (o.hst_number.trim() && !/^\d{9}RT\d{4}$/i.test(o.hst_number.replace(/\s/g, ''))) e.hst_number = 'An HST number looks like 123456789RT0001.';
  if (o.owner_type === 'individual') {
    if (!/^[A-Z]\d{4}-?\d{5}-?\d{5}$/i.test(o.licence_number.replace(/\s/g, ''))) e.licence_number = 'An Ontario licence number looks like A1234-12345-12345.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date_of_birth)) e.date_of_birth = 'Enter your date of birth.';
  }
  return e;
}

// REQ-141 (5212): the plate is never asked at the application (a car is often registered after the owner applies);
// the owner adds it in the portal once the car is registered. A plate typed in is still checked.
const PLATE_FORMAT = 'A plate has 2 to 8 letters and numbers. Leave it empty if the car is not registered yet.';

export function vehicleErrors(v: ApplyVehicle, ownerType: ApplyOwner['owner_type'], fleet = false): Record<string, string> {
  const e: Record<string, string> = {};
  if (!VIN.test(cleanVin(v.vin))) e.vin = 'The VIN is 17 letters and numbers (no I, O or Q). It is on the ownership permit and the driver\'s door frame.';
  if (!/^(19[89]\d|20\d\d)$/.test(v.year)) e.year = 'Enter the year.';
  if (!v.make.trim()) e.make = 'Enter the make.';
  if (!v.model.trim()) e.model = 'Enter the model.';
  // 0710: a fleet supplier's car: the VIN (its year, make and model), the plate and the tier; the ownership copy is uploaded in the portal
  if (fleet) {
    if (v.plate.trim() && !/^[A-Z0-9 ]{2,8}$/i.test(v.plate.trim())) e.plate = PLATE_FORMAT;
    if (v.lease_tier !== 'regular' && v.lease_tier !== 'troubled') e.lease_tier = 'Choose Regular or Troubled. It is set now and does not change.';
    const t = v.fleet_transfer;
    if (!t?.registered_to) e.registered_to = 'Say who the car is registered to now.';
    else if (t.registered_to !== 'corporation') {
      if (!t.name.trim()) e.transfer_name = t.registered_to === 'seller' ? 'Enter the seller\'s name, as on the ownership.' : 'Enter the name on the ownership now.';
      if (!t.address.trim()) e.transfer_address = 'Enter the address on the ownership.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) e.transfer_date = t.registered_to === 'seller' ? 'Enter the sale date.' : 'Enter the transfer date.';
    }
    return e;
  }
  if (!v.colour.trim()) e.colour = 'Tap the colour.';
  if (v.plate.trim() && !/^[A-Z0-9 ]{2,8}$/i.test(v.plate.trim())) e.plate = PLATE_FORMAT;
  if (!/^\d{1,6}$/.test(v.odometer_km.replace(/[\s,]/g, ''))) e.odometer_km = 'Enter the kilometres on the odometer.';
  // REQ-551 (Dec 2): the next oil change is required with the odometer
  if (!/^\d{1,7}$/.test((v.next_oil_change_km ?? '').replace(/[\s,]/g, '')) || Number((v.next_oil_change_km ?? '').replace(/[\s,]/g, '')) < 1 || Number((v.next_oil_change_km ?? '').replace(/[\s,]/g, '')) > 2_000_000) e.next_oil_change_km = 'Enter the km at which the next oil change is due. It is on the oil change sticker on the windshield.';
  if (!v.current_insurer.trim()) e.current_insurer = 'Enter your insurer.';
  if (!v.branded) e.branded = 'Answer this question.';
  if (!v.damage) e.damage = 'Answer this question.';
  if (v.damage === 'yes' && v.damage_details.trim().length < 5) e.damage_details = 'Tell us what it was.';
  if (!v.held_by) e.held_by = 'Choose who holds the ownership.';
  if (v.held_by === 'corporation' && ownerType !== 'corporation') e.held_by = 'Enrol as a corporation in step 1 to add a vehicle your corporation holds.';
  if (!v.title_status) e.title_status = 'Choose one.';
  if (v.title_status && v.title_status !== 'owned_outright' && !v.finance_party_name.trim()) e.finance_party_name = `Enter the ${v.title_status === 'leased' ? 'lease company' : 'lender'}.`;
  return e;
}

export function planErrors(v: ApplyVehicle): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.management_mode) e.management_mode = 'Choose how you want it rented.';
  if (v.management_mode !== 'turo_only' && !v.onboarding_method) e.onboarding_method = 'Choose a method.';
  if (v.title_status && v.title_status !== 'owned_outright' && !v.finance_permission) e.finance_permission = 'Answer this question.';
  if (v.onboarding_method === 'lease_new_owner_corporation' && !v.new_corporation_name.trim()) e.new_corporation_name = 'Enter the proposed name, or "numbered".';
  return e;
}

/** 0710: a fleet supplier's car as app.submit_owner_application reads it (the database sets the rest: Managed, held by
 *  the corporation, the forms its route needs). */
export function fleetVehiclePayload(v: ApplyVehicle) {
  return {
    vin: cleanVin(v.vin), plate: v.plate.toUpperCase().replace(/\s/g, '') || null, year: Number(v.year), make: v.make.trim(), model: v.model.trim(), trim: v.trim.trim() || null,
    colour: v.colour.trim() || null, fuel: v.fuel || undefined, lease_tier: v.lease_tier || null,
    fleet_transfer: v.fleet_transfer?.registered_to === 'corporation' || !v.fleet_transfer ? { registered_to: v.fleet_transfer?.registered_to || null }
      : { registered_to: v.fleet_transfer.registered_to, name: v.fleet_transfer.name.trim(), address: v.fleet_transfer.address.trim(), date: v.fleet_transfer.date },
    ...(v.permit_number ? { permit_number: v.permit_number } : {}), ...(v.sticker_expires_on ? { sticker_expires_on: v.sticker_expires_on } : {})
  };
}

/** The vehicle as app.add_owner_vehicle reads it. */
export function vehiclePayload(v: ApplyVehicle) {
  return {
    vin: cleanVin(v.vin), plate: v.plate.toUpperCase().replace(/\s/g, '') || null, year: Number(v.year), make: v.make.trim(), model: v.model.trim(), trim: v.trim.trim() || null,
    colour: v.colour.trim(), fuel: v.fuel || undefined, odometer_km: Number(v.odometer_km.replace(/[\s,]/g, '')), next_oil_change_km: Number((v.next_oil_change_km ?? '').replace(/[\s,]/g, '')), current_insurer: v.current_insurer.trim(),
    title_brand_clear: v.branded !== 'yes', disclosures: { damage: v.damage === 'yes', details: v.damage_details.trim() || null },
    held_by: v.held_by, title_status: v.title_status, finance_party_name: v.title_status === 'owned_outright' ? null : v.finance_party_name.trim(),
    finance_party_account: v.finance_party_account.trim() || null,
    finance_permission: v.title_status === 'owned_outright' ? 'not_applicable' : v.finance_permission === 'attached' ? 'attached' : 'not_obtained',
    management_mode: v.management_mode || 'managed', onboarding_method: v.management_mode === 'turo_only' ? 'none' : v.onboarding_method || null,
    owners_lien: v.owners_lien === 'elect',
    new_corporation: v.onboarding_method === 'lease_new_owner_corporation' ? { proposed_name: v.new_corporation_name.trim() } : null,
    ...(v.permit_number ? { permit_number: v.permit_number } : {}), ...(v.sticker_expires_on ? { sticker_expires_on: v.sticker_expires_on } : {})
  };
}

/** REQ-173 (Oct 5): "a leased vehicle can follow the same instructions as a financed vehicle but there should be a warning
 *  that it is not advised". Shown wherever a car is entered as leased; the paths without permission stay open. */
export const LEASED_NOT_ADVISED = 'Not advised. A leased car belongs to the lease company, and most leases forbid renting it out or changing its registration. The lease company may end the lease or take the car back. You can still go ahead the same way as a financed car: get the lease company\'s written permission first.';
