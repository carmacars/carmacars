// The owner application: its rules and its words, shared by the website (ApplyWizard, server/actions/apply.ts) and the
// app (apps/carmacars-native/app/list-your-car/apply.tsx). REQ-844: moved here from features/owner/apply-schema.ts. No imports.
//
// The owner application as the wizard holds it (form_drafts.data, form code "owner_application").
// Licence numbers are never kept in a draft (the database removes them on write); they are asked
// again after a resume. Everything is checked again by the database on submit.
export interface ApplyVehicle {
  key: string;
  vin: string; year: string; make: string; model: string; trim: string; colour: string; fuel: string; plate: string; odometer_km: string; /** REQ-551: the km at which the next oil change is due */ next_oil_change_km: string;
  /** REQ-892 (7151): optional, as printed on the tire, and which tires are on the car now */ tire_size?: string; tire_season?: string;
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

/** REQ-921 (Dec 9): an Apple "Hide My Email" address forwards only mail from senders the person approved, so our sign-up and
 *  password emails never reach the owner and the account cannot be finished. Asked for their real address instead. */
export const isAppleRelay = (email: string) => /@privaterelay\.appleid\.com$/i.test(email.trim());
export const APPLE_RELAY_WORDS = 'Apple\'s Hide My Email address cannot receive our emails. Use your real email address (it can still be your iCloud one, name@icloud.com).';
/** REQ-1142: the softer words for renter forms, where the address is kept and only warned about. */
export const APPLE_RELAY_NOTE = 'This is an Apple Hide My Email address. Our emails may not reach it. If you do not get ours, use your real address (it can still be your iCloud one, name@icloud.com).';

/** 18 or older today, and not born before 1900: a wrong year is said beside the box, never refused by the database. */
const grownUp = (day: string): boolean => {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date();
  return y! >= 1900 && Date.UTC(y! + 18, m! - 1, d!) <= Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
};

/** The licence number is not kept in a draft: someone who comes back is asked for it on the review, not sent to step 1. */
export const licenceMissing = (o: ApplyOwner): boolean => o.owner_type === 'individual' && !o.licence_number.trim();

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
  else if (isAppleRelay(o.email)) e.email = APPLE_RELAY_WORDS;
  if (o.phone.replace(/\D/g, '').length < 10) e.phone = 'Enter your phone number, for example 647-555-0142.';
  if (o.hst_number.trim() && !/^\d{9}RT\d{4}$/i.test(o.hst_number.replace(/\s/g, ''))) e.hst_number = 'An HST number looks like 123456789RT0001.';
  if (o.owner_type === 'individual') {
    if (!/^[A-Z]\d{4}-?\d{5}-?\d{5}$/i.test(o.licence_number.replace(/\s/g, ''))) e.licence_number = 'An Ontario licence number looks like A1234-12345-12345.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date_of_birth)) e.date_of_birth = 'Enter your date of birth.';
    else if (!grownUp(o.date_of_birth)) e.date_of_birth = 'Check the year of your date of birth. An owner is 18 or older.';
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
  const tp = tireSizeProblem(v.tire_size);
  if (tp) e.tire_size = tp;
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
    colour: v.colour.trim(), fuel: v.fuel || undefined, odometer_km: Number(v.odometer_km.replace(/[\s,]/g, '')), next_oil_change_km: Number((v.next_oil_change_km ?? '').replace(/[\s,]/g, '')), tire_size: (v.tire_size ?? '').trim() || null, tire_season: v.tire_season || null, current_insurer: v.current_insurer.trim(),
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

// ---------------------------------------------------------------- the wizard's words (REQ-844: one copy for the site and the app)
export const FUELS = [['gasoline', 'Gasoline'], ['hybrid', 'Hybrid'], ['plug_in_hybrid', 'Plug-in hybrid'], ['electric', 'Electric'], ['diesel', 'Diesel']] as const;
// REQ-892 (7151): the tires on the car, asked when a car is added (the size is optional; the database checks it the same way)
export const TIRE_SEASONS = [['summer', 'Summer tires'], ['winter', 'Winter tires'], ['all_season', 'All-season tires'], ['all_weather', 'All-weather (snowflake) tires']] as const;
export function tireSizeProblem(size?: string | null): string | null {
  const s = (size ?? '').replace(/\s+/g, '').toUpperCase();
  if (!s || /^[0-9]{3}\/[0-9]{2}[A-Z]{0,2}R?[0-9]{2}[A-Z0-9]{0,6}$/.test(s) || /^[0-9]{2}X[0-9.]{3,5}R[0-9]{2}$/.test(s)) return null;
  return 'Type the tire size as printed on the tire, for example 225/45R17.';
}
export const PROVINCES = ['ON', 'QC', 'BC', 'AB', 'MB', 'SK', 'NS', 'NB', 'NL', 'PE', 'YT', 'NT', 'NU'];
export const MODES = [
  { v: 'managed', t: 'Managed', b: 'We do everything: pricing, renters, handovers, cleaning. You are paid on the {payout} of each month, less the Revenue Share.' },
  { v: 'self_managed', t: 'Self-Managed', b: 'You find and hand over to your own renters; they book and pay through CarmaCars. No Revenue Share.' },
  { v: 'turo_only', t: 'Turo-Only', b: 'We rent it on our Turo account. You keep your registration and your own insurance. No fees.' }
] as const;
export const PERMISSIONS = [['attached', 'I have it in writing', 'Send it to us with your ownership permit.'], ['not_obtained', 'I do not have it yet', 'We help you ask for it before the registry visit.'], ['proceed', 'I will proceed without it', 'Read the warning below first.']] as const;
export const FORM_C_WARNING = 'Moving the registration of a financed or leased vehicle without written permission may breach your loan or lease. Your lender may demand the full balance or repossess the vehicle, and its insurance terms may be affected. You bear every consequence. You sign Form C, on paper with a witness, to confirm this before anything changes at the registry.';
export const BRANDED_NOT_ELIGIBLE = 'A vehicle with a rebuilt, salvage or irreparable brand is not eligible (Enrollment Agreement 3.1). You can still submit your other vehicles.';
export const APPLY_PAGE = {
  title: 'Apply to list your car',
  lead: 'About 10 minutes. Have your ownership permit and driver\'s licence at hand. Add every vehicle you want to enrol; we reply within 1 business day with the terms for each.',
  expired: 'That link has expired or was already used. Start here, or ask for a new link.',
  resumed: (n: number) => `Welcome back. Your answers were saved${n ? `, with ${n} vehicle${n === 1 ? '' : 's'}` : ''}.`
};
export const APPLY = {
  startTitle: 'Start with you and your car',
  startLead: 'So we can save your progress and send your quote. We keep your details private.',
  calc: (cents: string, car: string) => `Your estimate: about ${cents} a month${car ? ` for your ${car}` : ''}. We confirm it with your terms.`,
  saving: 'Saving', notSaved: 'Not saved. Check your connection.', savedAsYouGo: 'Saved as you go',
  ownerOnFile: 'You already have an owner account. These vehicles are added to it; details you change here update your record.',
  fleetOnFile: 'Fleet supplier: each car you add is leased to CarmaCars at the tier you choose.',
  routeLegend: 'How your corporation works with CarmaCars',
  routeStandard: ['Enrol my cars', 'We rent your cars; you are paid each month less the fees. You choose how each car is rented next.'],
  routeFleet: ['Fleet supplier: lease your cars to CarmaCars', 'A fixed lease a month for each car by its tier, paid on the 10th for the month before. You pay CarmaCars no fees. The cars stay registered to your corporation.'],
  vinHint: 'On the ownership permit and the driver\'s door frame. Your car\'s details come from it.',
  vinStartHint: '17 letters and digits, on the ownership permit and the driver\'s door frame.',
  lookingUp: 'Looking up your VIN', found: 'Found your car.', checkDigit: ' This VIN does not add up: check it against the ownership permit.',
  notFound: 'We could not look this VIN up. Choose the year, make and model below.',
  enterVin: 'Enter the VIN: we fill in the year, make and model from it.',
  tierHint: 'Set now and locked: it does not change after you add the car. We check each car before it goes on the lease.',
  fleetCarNote: 'Ownership (registration) copy: upload it for this car in your owner portal, under Cars, once you submit. The ServiceOntario forms this car needs are filled in for you at once, in Documents.',
  later: ['No car to add right now?', 'I\'ll add my car later', ' Your owner account opens now; add your first car from your owner portal when you are ready.'],
  noMethod: 'No method is open for this combination. Call us and we will look at it with you.',
  costTitle: 'What it costs to start',
  turoCost: 'Turo-Only: no registry change, no Fees and no upfront invoice.',
  payDirect: 'You pay registry fees, the safety inspection and the appraisal directly to ServiceOntario, the inspection station and the appraiser. CarmaCars does not collect them. Amounts are estimates and may vary.',
  payDirectMore: ' Any tax is calculated on the appraised value at the registry counter. Safety repairs are extra.',
  licenceAgain: 'Asked again because it is never kept in a saved draft. It goes on the registry forms.',
  noCarTitle: 'No car yet', noCarBody: 'Your owner account opens with this step. Add your first car from your owner portal whenever you are ready: we set its terms then.',
  accountTitle: 'Your owner account', accountBody: (email: string) => `You sign in with ${email} to follow each vehicle, sign your agreements and pay your invoices.`,
  confirmFleet: 'By submitting you confirm the answers are true. You pay CarmaCars nothing, now or later. We check each car, then you sign your Fleet Supplier Lease Agreement in your owner portal.',
  confirm: 'By submitting you confirm the answers are true. Nothing is charged now. We set the terms for each vehicle, then you sign and pay the upfront invoice in your owner portal.',
  resumeTitle: 'Continue on another device', resumeBody: 'We email you a link that opens these answers on your phone or computer. It works once, for 24 hours.',
  resumeSent: (email: string) => `Sent to ${email}. The link works once, for 24 hours.`,
  doneAccount: 'Your owner account is open', doneApp: 'Application received',
  doneAccountBody: 'Add your first car from your owner portal whenever you are ready. We will also be in touch to help.',
  doneFleet: (n: number) => `${n} car${n === 1 ? '' : 's'} with our team, each at the tier you chose. Next, in your owner portal: upload each car's ownership (registration) copy under Cars; the ServiceOntario forms each car needs are already filled in for you under Documents. We check each car, then you sign your Fleet Supplier Lease Agreement in the portal. You pay CarmaCars nothing.`,
  doneBody: (n: number) => `${n} vehicle${n === 1 ? '' : 's'} with our team. We reply within 1 business day with the terms for each one; then you sign your agreements and pay the upfront invoice in your owner portal.`,
  declined: (n: number) => `${n} vehicle${n === 1 ? ' was' : 's were'} not accepted: a rebuilt, salvage or irreparable brand is not eligible (Enrollment Agreement 3.1).`,
  checkEmail: 'We already had your email from an earlier booking request, so your sign-in is set up on that record. Open the email we just sent and choose your password: your owner portal and your earlier requests are there. The link works for 24 hours.',
  confirmEmail: (email: string) => `One more step: confirm your email. We sent a link to ${email} with the subject "Confirm your CarmaCars account". Open it within 24 hours: it confirms your email and opens your owner portal.`,
  goPortal: 'Go to your owner portal'
};
