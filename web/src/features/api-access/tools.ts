// API access (release 28, B3; migration 0562): the tools the MCP connector and the API offer, with the scope each needs
// and its input, described for Claude. The database (app.api_call) is the one place that runs them and decides; this
// list only describes them. Pure, so the route and the unit tests share it (tools.test.ts).

export const SCOPES = ['bookings:read', 'bookings:write', 'owners:read', 'owners:write', 'requests:read', 'requests:write', 'admin:read', 'admin:write'] as const;
export type Scope = (typeof SCOPES)[number];
/** The address the owners paste in Claude (Settings > Connectors > Add custom connector). */
export const CONNECTOR_URL = 'https://carmacars.ca/api/mcp';
export const SCOPE_LABEL: Record<Scope, string> = {
  'bookings:read': 'Read bookings', 'bookings:write': 'Change booking details', 'owners:read': 'Read owners', 'owners:write': 'Change owner details',
  'requests:read': 'Read requests', 'requests:write': 'Change requests',
  'admin:read': 'Read settings, cars, staff and hiring', 'admin:write': 'Act as the Admin (each change previewed, then confirmed)'
};

export interface Tool { name: string; scope: Scope | 'any'; title: string; description: string; inputSchema: Record<string, unknown>; readOnly: boolean; destructive?: boolean }

/** REQ-1472: the agents write to customers */
const WHY_NOT_AGENT = 'Not for a role agent or a text to our own staff. The agents write to customers, so give it to them first. Fill this only when the person asked you for this exact message in their own words (quote them), or the agent was stopped (its AG number and why)';
const BOOKING_FIELDS = ['notes', 'pickup_place', 'return_place', 'insurer_claim_number', 'insurer_adjuster_name', 'insurer_adjuster_email', 'insurer_adjuster_phone',
  'marketing_source', 'marketing_source_note', 'do_not_email', 'heard_about'] as const;
const REQUEST_FIELDS = ['request_note', 'notes', 'pickup_at', 'return_at', 'pickup_place', 'return_place'] as const;
const OWNER_FIELDS = ['first_name', 'middle_name', 'last_name', 'legal_name', 'corporation_name', 'email', 'phone', 'hst_number', 'address_line1', 'address_line2', 'city',
  'province', 'postal_code', 'mailing_address_line1', 'mailing_address_line2', 'mailing_city', 'mailing_province', 'mailing_postal_code', 'notify_channel', 'whatsapp_group_name',
  'signing_officer_name', 'signing_officer_title'] as const;
export const WRITABLE = { update_booking: BOOKING_FIELDS, update_request: REQUEST_FIELDS, update_owner: OWNER_FIELDS } as const;

const str = (description: string) => ({ type: 'string', description });
const changes = (fields: readonly string[], what: string) => ({
  type: 'object', additionalProperties: false, minProperties: 1,
  description: `The ${what} fields to set, and only those. Anything else (prices, payments, status) is changed in the portal.`,
  properties: Object.fromEntries(fields.map((f) => [f, f === 'do_not_email' ? { type: 'boolean' } : f.endsWith('_at') ? { type: 'string', format: 'date-time' } : { type: ['string', 'null'] }]))
});
// 1156: every list pages past 50 rows with a cursor and hides test records unless asked
const PAGE = {
  limit: { type: 'integer', minimum: 1, maximum: 200, default: 20, description: 'Rows a page (up to 200)' },
  cursor: { type: 'string', description: 'The next_cursor of the page before, for the next page' },
  include_test: { type: 'boolean', description: 'Include test records (verify and test accounts, sample cars); hidden by default' }
};
const listInput = (extra: Record<string, unknown> = {}) => ({
  type: 'object', additionalProperties: false,
  properties: { query: str('A booking number, the renter\'s name or email, or a plate'), ...PAGE, ...extra }
});

export const TOOLS: Tool[] = [
  { name: 'whoami', scope: 'any', readOnly: true, title: 'Who am I', description: 'The CarmaCars account this connection acts as, its scopes, and the fields each update tool may change.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} } },
  { name: 'list_bookings', scope: 'bookings:read', readOnly: true, title: 'List bookings',
    description: 'Bookings, newest pickup first. Filter by status (requested, offered, tentative, pending_payment, confirmed, on_rent, returned, closed, cancelled, no_show, expired, declined), by dates (from and to, ISO 8601: the rental overlaps them) and by a search query.',
    inputSchema: listInput({ status: str('One booking status'), from: { type: 'string', format: 'date-time' }, to: { type: 'string', format: 'date-time' } }) },
  { name: 'get_booking', scope: 'bookings:read', readOnly: true, title: 'Get a booking', description: 'One booking by its number (for example CC-10482): the car, the renter, the dates and places, the notes and the insurer details.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['booking_number'], properties: { booking_number: str('The booking number, for example CC-10482') } } },
  { name: 'update_booking', scope: 'bookings:write', readOnly: false, title: 'Change booking details',
    description: `Change details of a booking: ${BOOKING_FIELDS.join(', ')}. Every change is logged with the values before and after. Dates, prices and status are changed in the portal (offers and extensions).`,
    inputSchema: { type: 'object', additionalProperties: false, required: ['booking_number', 'changes'], properties: { booking_number: str('The booking number'), changes: changes(BOOKING_FIELDS, 'booking') } } },
  { name: 'list_requests', scope: 'requests:read', readOnly: true, title: 'List requests', description: 'Booking requests and offers not yet booked (requested, offered, tentative), newest first, with the renter\'s note.',
    inputSchema: listInput() },
  { name: 'update_request', scope: 'requests:write', readOnly: false, title: 'Change a request',
    description: `Change a request that has no offer yet (status requested): ${REQUEST_FIELDS.join(', ')}. Logged with before and after.`,
    inputSchema: { type: 'object', additionalProperties: false, required: ['booking_number', 'changes'], properties: { booking_number: str('The request\'s booking number'), changes: changes(REQUEST_FIELDS, 'request') } } },
  { name: 'list_owners', scope: 'owners:read', readOnly: true, title: 'List owners', description: 'Owners in the program by name, email or phone, with how many cars each has.',
    inputSchema: listInput() },
  { name: 'get_owner', scope: 'owners:read', readOnly: true, title: 'Get an owner', description: 'One owner by id: contact details, addresses, status, their owner referral links, and their cars, each with its terms (management fee revenue_share_bps, insurance_fee_cents and tracker_fee_cents a month, since when, every period, a correction waiting for the owner\'s signature). applications: each one still to decide, with the id approve_owner_car asks for, its status and its cars.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['owner_id'], properties: { owner_id: { type: 'string', format: 'uuid' } } } },
  { name: 'update_owner', scope: 'owners:write', readOnly: false, title: 'Change owner details',
    description: `Change an owner's details: ${OWNER_FIELDS.join(', ')}. Logged with before and after. Money, payouts and agreements are changed in the portal.`,
    inputSchema: { type: 'object', additionalProperties: false, required: ['owner_id', 'changes'], properties: { owner_id: { type: 'string', format: 'uuid' }, changes: changes(OWNER_FIELDS, 'owner') } } }
];


// ---------------------------------------------------------------- release 33 (0732): the Admin's actions, previewed then confirmed
// Each write runs the same database action as the Admin screen (app.door as the key's Admin). Called without confirm it is a
// preview: run and rolled back, answering what would change and a preview_id. Called again with the same arguments plus
// confirm: true and that preview_id, it is done. The database refuses a confirm without its preview, with other arguments,
// older than 10 minutes or used before.
const id = (description: string) => ({ type: 'string', format: 'uuid', description });
const cents = (description: string) => ({ type: 'integer', minimum: 0, description });
// REQ-1011 (6397): every write can be silent: no renter, owner or insurer email, text or notice comes of it (staff are still told)
const SILENT_PROP = { type: 'boolean', description: 'true: a back-entry nobody outside the company hears about. No email, text, push or in-app notice to the renter, owner or insurer comes of this call; staff are still told. A booking marked do_not_email is always silent.' };
const confirmProps = {
  confirm: { type: 'boolean', description: 'Leave out (or false) for the preview. true, with the preview_id, to do it.' },
  preview_id: { type: 'string', format: 'uuid', description: 'The preview_id the preview returned (only with confirm: true).' }
};
// the offer and booking forms take more fields than are listed (the same names as the screen's form): extra ones pass to the database, which checks them
const OPEN_FORMS = ['create_offer', 'revise_offer', 'change_booking', 'record_past_trip', 'add_rental'];
const write = (name: string, title: string, description: string, required: string[], properties: Record<string, unknown>, destructive = false): Tool => ({
  name, scope: 'admin:write', readOnly: false, destructive, title,
  description: `${description} Two steps: call without confirm for a preview of what will change (nothing is changed), then again with the same arguments plus confirm: true and the preview_id.`,
  inputSchema: { type: 'object', additionalProperties: OPEN_FORMS.includes(name), required, properties: { silent: SILENT_PROP, ...properties, ...confirmProps } }
});
const read = (name: string, title: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): Tool => ({
  name, scope: 'admin:read', readOnly: true, title, description, inputSchema: { type: 'object', additionalProperties: false, required, properties }
});
const booking = { booking: str('The booking number, for example CC-10482') };
const FNS = ['cs', 'fleet', 'finance', 'sales_in_person', 'sales_remote', 'field'];

// REQ-1289: the agreed price goes on the request in the same step that sends it
const OFFER_PRICE_KEYS = ['rental_charge_cents', 'price_reason', 'price_tax', 'daily_rate_cents', 'deposit_cents', 'km_allowance_per_day', 'overage_cents_per_km', 'staff_discount_cents', 'staff_discount_reason', 'pickup_at', 'return_at'] as const;
const OFFER_PRICE: Record<(typeof OFFER_PRICE_KEYS)[number], unknown> = {
  rental_charge_cents: cents('The agreed rental charge'), price_reason: str('Why that price'), price_tax: str('plus (HST is added on top, the default) or included'),
  daily_rate_cents: cents('A daily rate'), deposit_cents: cents('The deposit'), km_allowance_per_day: { type: 'integer', minimum: 0 }, overage_cents_per_km: cents('Price of an extra kilometre'),
  staff_discount_cents: cents('A discount'), staff_discount_reason: str('Why the discount'), pickup_at: { type: 'string', format: 'date-time' }, return_at: { type: 'string', format: 'date-time' }
};

export const ADMIN_TOOLS: Tool[] = [
  read('get_settings', 'Settings', 'Settings as Admin > Settings shows them. Without section: the Program settings (prices, policies, switches) and the site settings, with the names of the other parts, and card_payments (on, provider airwallex | off, why off, the processor\'s charges and payouts, the e-Transfer email renters send to); with section (fee_defaults, fee_types, deposit_tiers, classes, coverage, promo_codes, ...): that part. Read only.',
    { section: str('One part, for example program, site, fee_defaults, deposit_tiers, staff') }),
  read('list_cars', 'List cars', 'Cars in the fleet with their status, owner, current rates and fee overrides. Filter by status or search by plate, name or VIN.',
    { query: str('A plate, a car name or a VIN'), status: str('A vehicle status'), ...PAGE }),
  read('get_car', 'Get a car', 'One car by vehicle_id: status, owner, rates, fee overrides, and its owner terms (terms: revenue_share_bps, insurance_fee_cents, tracker_fee_cents, effective_from, periods with from and to, shareholder, fees_paid_from, awaiting_signature).', { vehicle_id: id('The car') }, ['vehicle_id']),
  read('list_applicants', 'List candidates', 'Job applications, newest first, with the role, status and score. Filter by status (new, screened, invited, booked, interviewed, hired, ...) or search by name or email.',
    { query: str('A name or email'), status: str('An application status'), ...PAGE }),
  read('get_hire_status', 'Onboarding of a hire', 'The onboarding steps of a candidate hired with one-step Hire: sign-in, agreement, pay details, academy, first-day To do\'s.',
    { application_id: id('The application') }, ['application_id']),
  read('list_staff', 'List staff', 'Staff and Admins with their roles, functions, start date, pay details (masked) and any resignation (resigning or resigned, the day given, the last day, the reason, the offboarding To do).', { query: str('A name or email'), ...PAGE }),

  write('send_offer', 'Turn a request into an offer', 'Turn a request into an offer and send it (Admin > the booking > Send the offer). One call does it: give the agreed price, car or dates here. The preview shows each price line before and after, and before_you_send: the lines sending changes, a missing Ontario main driver, and the renter\'s other open requests and offers (drop one with decline_request). Say these to the person before confirming.', ['booking'],
    { ...booking, ...OFFER_PRICE, message: str('A message to the renter'), expires_at: { type: 'string', format: 'date-time' }, book_now: { type: 'boolean', description: 'Book it now: the offer is approved at once as if the renter had approved it; the booking waits for the renter to sign and pay (the Sign and pay link is emailed). The car is taken once it is paid. Use when the renter already agreed.' }, book_now_reason: str('Why it is booked without the renter\'s approval (kept in the booking\'s history)') }),
  write('create_offer', 'Make an offer', 'Make and send an offer for a renter and a car (the staff offer form). A renter who has an open request or offer for about those dates: that one is changed to this car and these dates and keeps its number (changed_request true in the answer), so never decline it. separate_rental true: a second rental they want as well. Fields: renter_id (or renter {full_name, email, mobile, date_of_birth}), vehicle_id, pickup_at, return_at, and optionally the price fields of the form, coverage_option (1 the renter\'s own insurance with OPCF 27: the booking asks the renter to upload the policy and the OPCF 27; 2 credit card coverage; 3 the Protection Plan), rental_pay_method, deposit_pay_method, message, notify, channels.',
    ['vehicle_id', 'pickup_at', 'return_at'], { renter_id: id('A renter on file'), renter: { type: 'object' }, vehicle_id: id('The car'), pickup_at: { type: 'string', format: 'date-time' },
      return_at: { type: 'string', format: 'date-time' }, separate_rental: { type: 'boolean', description: 'true only when the renter wants this car as well as the one they already asked for' }, source: str('phone, walk_in, email, ...'), rental_pay_method: str('card, cash, e_transfer, ...'), deposit_pay_method: str('card, cash, ...'),
      message: str('A message to the renter'), notify: { type: 'boolean' }, channels: { type: 'object' }, rental_charge_cents: cents('A rental charge agreed with the renter'),
      price_reason: str('Why a typed price'), price_tax: str('plus (HST is added on top of the typed charge, the default) or included (the typed amount already holds HST)'), sales_choice: str('for_carmacars or sourced'), book_now: { type: 'boolean', description: 'Book it now: the offer is approved at once as if the renter had approved it; the booking waits for the renter to sign and pay (the Sign and pay link is emailed). The car is taken once it is paid. Use when the renter already agreed.' }, book_now_reason: str('Why it is booked without the renter\'s approval (kept in the booking\'s history)') }),
  write('book_offer_now', 'Book an offer now', 'Book it now for an offer that is already out (Admin > the booking > Book it now): it becomes the approved version without the renter\'s approval, the booking waits for payment (the car is taken once it is paid), and the renter gets the Sign and pay link. As an Admin it is done at once.', ['booking'],
    { ...booking, reason: str('Why: the renter agreed by phone, ...') }),
  // REQ-579 (5531)
  write('revive_booking', 'Revive an expired booking', 'Revive an expired booking on the SAME booking number (Admin > the booking > Revive), for a renter who paid or already has the car but could not finish signing: the same price and dates (also when the pickup has passed), booked now (the renter gets the Sign and pay link, no offer email, unless silent is true: then nobody is contacted), and each payment given recorded as record_payment does. Admins only. Refused when the car is taken for those dates (nothing changes then), unless overlap_reason is given: then the Admin allows this booking to overlap the other booking on the car (REQ-800, kept and shown on both bookings), as allow_booking_overlap does.', ['booking'],
    { ...booking, reason: str('Why'), silent: { type: 'boolean', description: 'REQ-860: revive in silence. The renter is not emailed or texted and gets no Sign and pay link (the booking is marked do not email), and the history says the signature is overridden by the Admin. Use for renters who already paid, tried to sign or had the car; follow with record_past_trip or record_handover.' }, signature_override_reason: str('With silent: why the signature is overridden'), overlap_reason: str('Only when the car is taken: why both bookings really had the car at the same time (5 characters or more)'), payments: { type: 'array', items: { type: 'object', properties: { covers: str('rental, deposit, fees or balance'), method: str('cash, e_transfer, card_terminal, cheque, bank_transfer, other'),
      amount_cents: cents('The amount received'), received_on: { type: 'string', format: 'date' }, reference: str('A reference'), note: str('A note') } }, description: 'The payments received, each recorded on the booking' } }),
  // REQ-860 follow-up (6371): the two gaps that blocked closing out bookings
  write('correct_handover_time', 'Correct a recorded pickup or return time', 'An Admin corrects the recorded time of a pickup or a return (Admin > the booking > the time correction): which is out for the pickup (the car handed to the renter, check-in) or in for the return (check-out), at (not in the future), and the reason. Logged with the old and new time; a late-return fee follows the corrected return time.', ['booking', 'which', 'at', 'reason'],
    { ...booking, which: { type: 'string', enum: ['out', 'in'], description: 'out: the pickup time. in: the return time.' }, at: { type: 'string', format: 'date-time' }, reason: str('Why the time is corrected') }),
  // REQ-1219 (7630)
  write('correct_readings', 'Add or correct the odometer and fuel', 'Adds or corrects the odometer and the fuel of a pickup or return already recorded, also after the return: give only the readings that are proven (a dashboard photo, the car, the renter), never a guess. The return charges (km over the allowance, fuel) are worked out again and the hourly job bills them a day after the return; the preview shows them. Refused when the return is lower than the pickup, when the km are not possible for the days, or when those readings are already billed. A closed booking is not charged.', ['booking', 'reason'],
    { ...booking, odometer_out_km: { type: 'integer', minimum: 0, description: 'Odometer at the pickup' }, odometer_in_km: { type: 'integer', minimum: 0, description: 'Odometer at the return' },
      fuel_out_pct: { type: 'integer', minimum: 0, maximum: 100, description: 'Fuel or charge at the pickup, percent' }, fuel_in_pct: { type: 'integer', minimum: 0, maximum: 100, description: 'Fuel or charge at the return, percent' },
      reason: str('Where the readings come from') }),
  // REQ-1466 (7882)
  write('mark_keeping_car', 'Mark a renter as keeping the car', 'For a car that is out past its return time while the renter is extending and has not paid yet (Admin > the booking > Keeping the car: waiting for payment): it shows as Extending, waiting for payment, not late, until pay_by. pay_by is within the next 7 days; an empty pay_by takes the mark off. Dates, money, late notices and To dos do not change. Only when the record shows the renter is keeping the car. agreed: true (REQ-1478) when we told the renter that they may bring the car back later than the booking says: pay_by is then the agreed return time, no late email goes to the renter, staff hear about it only after that time, and nothing is charged by itself; the answer names the next renter when their pickup comes first.', ['booking', 'pay_by'],
    { ...booking, pay_by: str('When payment is due, ISO 8601 with the time zone; empty to take the mark off'), note: str('Why: what shows they are keeping the car'), agreed: { type: 'boolean', description: 'true: pay_by is a return time that we agreed with the renter' } }),
  write('create_claim', 'Open a claim on a booking', 'An Admin opens the incident and the damage claim on a booking, also a returned one: kind (damage_found_later by default, or damage_at_return, accident, theft, vandalism, breakdown, other), description, damage_cost_cents, and each damage payment already received in payments (amount_cents, received_on, method, reference, ledger_kind renter_at_cost by default). Refused when the booking already has an open claim.', ['booking', 'description', 'damage_cost_cents'],
    { ...booking, kind: str('damage_found_later, damage_at_return, accident, theft, vandalism, breakdown or other'), description: str('What happened'), damage_cost_cents: cents('The damage cost'), cost_note: str('A note on the cost'), occurred_at: { type: 'string', format: 'date-time' },
      payments: { type: 'array', items: { type: 'object', properties: { amount_cents: cents('The amount received'), received_on: { type: 'string', format: 'date' }, method: str('e-Transfer, cash, ...'), reference: str('A reference'), note: str('A note'), ledger_kind: str('renter_at_cost, renter_deductible, insurer_payment or renter_coverage_payment') } }, description: 'The damage payments received' } }),
  // REQ-863 (6372)
  write('change_signin_email', 'Change an account\'s sign-in email', 'An Admin moves one account\'s sign-in email to a new address: the SAME sign-in user and the same data (owner, renter or staff), nothing re-created. Name the account with owner (the owner id or its current email) or user (the sign-in id), give the new email and the reason. The contact records follow, and a set-password link is sent to the new address. Refused when another account already signs in with that address. Safe to run again if the sign-in service failed the first time.', ['email', 'reason'],
    { owner: str('The owner id or the owner\'s current email'), user: id('The sign-in user id'), email: str('The new sign-in email'), reason: str('Why (5 characters or more)') }),
  // REQ-1043 (6575): fix back-entries without the Admin screens
  write('void_payment', 'Void a payment', 'Void a payment recorded by hand or linked on a booking (payment_id: the record\'s id or its payment id), with the reason. The money is not touched: what it paid is open again (a deposit is no longer taken). A payment taken on the website is voided only with no_money true, when no money is behind it (reversed at the card processor, or a row it never had; the reason, 10 characters or more, says which): a refund recorded against it goes with it and a deposit it took is open again. If money was kept, a refund is prepared as a To do (request_refund). A voided card payment can be linked again on the right booking. Logged in the booking history and the audit log. Admins only.', ['booking', 'payment_id', 'reason'],
    { ...booking, payment_id: id('The payment (its record id or payment id)'), reason: str('Why it is voided (5 characters or more; 10 with no_money)'), no_money: { type: 'boolean', description: 'true: a website card payment with no money behind it' } }, true),
  write('move_deposit', 'Move a deposit to another booking', 'A deposit taken in cash or by e-Transfer on booking goes to the booking "to" (the same renter) with its method, amount, reference and date received: it is voided on the first booking and recorded on the second. A card deposit is refused (void it and link the card payment on the other booking). Bookkeeping only: nothing is sent to anyone. Admins only.', ['booking', 'to', 'reason'],
    { ...booking, to: str('The booking that gets the deposit, for example CC-10483'), reason: str('Why it moves (5 characters or more)') }),
  write('apply_credit', 'Move an overpayment to another booking', 'Part of what was paid over a booking\'s total (rental and fees, at most the overpaid amount) goes to another booking of the same renter as a payment of its rental and fees, by the same method with the same reference and date. The payment it comes from (payment_id, else the latest one made another way than by card that is large enough) is voided and recorded again for the rest. Bookkeeping only: nothing is sent to anyone. Admins only.', ['booking', 'to', 'amount_cents', 'reason'],
    { ...booking, to: str('The booking that gets the credit'), amount_cents: { type: 'integer', minimum: 1 }, payment_id: id('The payment the credit comes from (optional)'), reason: str('Why (5 characters or more)') }),
  // REQ-1117 (6706): a return recorded by mistake
  write('undo_return', 'Undo a return recorded by mistake', 'An Admin puts a returned booking back on rent when the renter still has the car: the check-out time, km and fuel are cleared, the car is on rent again, the charges assessed at the check-out are voided, and the To dos the return raised (release the deposit, the deposit review, schedule the detail, price the findings, a deposit release prepared here) are cancelled. Refused for a closed booking or once any of the deposit was given back or used. Nothing is sent to the renter. Logged in the booking history and the audit log. Admins only.', ['booking', 'reason'],
    { ...booking, reason: str('Why the return is undone (5 characters or more)'), skip_signature: { type: 'boolean', description: 'true: put the booking back on rent although the renter has not signed (the renter has the car and paid). Logged as an Admin override.' } }),
  // REQ-1027 (6548)
  write('update_lead', 'Work a lead', 'An Admin works one lead (from list_leads, lead_id): note logs a note on it; status sets contacted, qualified, closed or spam (closed and spam need reason, end any claim and mark it handled; the Sales won/lost numbers are not touched); handled true marks it handled and false opens it again; assign_to (a Sales or customer service user id) gives it to that person. Give at least one. Nothing is sent to the lead.', ['lead_id'],
    { lead_id: id('The lead (list_leads gives lead_id)'), note: str('A note to log on the lead (up to 1000 characters)'), status: { type: 'string', enum: ['contacted', 'qualified', 'closed', 'spam'] },
      reason: str('Why it is closed or spam (needed with those two)'), handled: { type: 'boolean', description: 'true: nothing more to do. false: open it again.' }, assign_to: id('A Sales or customer service person') }),
  write('allow_booking_overlap', 'Allow two bookings on one car', 'An Admin allows this booking to overlap another live booking on the same car at the same time (REQ-800: the bookings really overlapped). Needs the reason, kept and shown on both bookings with the Admin and the time, and logged in both histories. Every other booking still sees the car as taken. on false takes the override off (refused while the overlap still stands). Admins only.', ['booking'],
    { ...booking, reason: str('Why both bookings had the car at the same time (5 characters or more)'), on: { type: 'boolean', description: 'false takes the override off' } }),
  write('revise_offer', 'Revise an offer', 'Send a revised offer for a booking already offered. vehicle_id moves the offer to another car as the car box of Admin > Edit the offer does (the car must be available for the dates and open for bookings; a refusal names the booking or block in the way): it is priced again and sent as one new version; notify false sends nothing to the renter.', ['booking'],
    { ...booking, ...OFFER_PRICE, vehicle_id: id('Another car for the offer'), message: str('A message'), expires_at: { type: 'string', format: 'date-time' }, notify: { type: 'boolean' }, internal_note: str('Kept for staff') }),
  write('reopen_offer', 'Reopen an expired offer', 'Reopen the expired offer of a booking as Admin > the booking > Reopen offer does (REQ-1227): the request opens again, it is priced again, and the renter gets the usual offer email and text, open for hours (24 when left out). The car must still be available for the dates; when the pickup has passed, give a new pickup_at and return_at. The preview shows the total before and after: check the price did not change before you confirm. A booking marked do not email is reopened silently.', ['booking'],
    { ...booking, hours: { type: 'integer', minimum: 1, maximum: 336, description: 'How long the offer stays open (24 when left out)' }, note: str('A message to the renter'), pickup_at: { type: 'string', format: 'date-time' }, return_at: { type: 'string', format: 'date-time' } }),
  write('decline_request', 'Drop a request', 'Decline a request that will not become an offer, for example the older one when the renter sent two (Admin > Requests and offers > Decline). The renter is told unless silent is true.', ['booking', 'note'],
    { ...booking, note: str('The reason (the renter reads it)') }, true),
  write('withdraw_offer', 'Withdraw an offer', 'Withdraw the open offer of a booking.', ['booking'], { ...booking, note: str('Why') }, true),
  write('change_booking', 'Change a booking', 'Change a booking as Admin > Edit booking does: changes (dates, places, car, kilometres, ...), price lines, the reason, and whether to tell the renter. changes.rolling_weekly true makes it a long-term rental paid weekly (the car stays out on the calendar until the renter gives notice; each weekly payment recorded moves the return 7 days), false turns that off; changes.rolling_end_on (a date, YYYY-MM-DD; empty for until notice) sets its last day. A booking waiting for payment that already has a payment (the first payment of a payment plan, say) changes here too: the car, the dates, the places; its payments stay recorded.',
    ['booking', 'reason'], { ...booking, changes: { type: 'object' }, lines: { type: 'array', items: { type: 'object' } }, reason: str('Why'), tell_renter: { type: 'boolean' } }),
  write('change_booking_fees', 'Change booking fees', 'Change the fee lines of a booking with the reason. Two shapes of lines. (1) Add a named fee, also to a booking on the road or returned: '
    + 'lines is a list of {"op": "add", "fee": "<name>", "amount_cents": <cents before HST>, "note": "<what it is for, the renter sees it>"}, for example '
    + '[{"op": "add", "fee": "smoking", "amount_cents": 30000, "note": "Returned smelling of smoke"}]. Names: smoking, cleaning, cleaning_heavy, pet_cleaning, late, km, fuel, ticket, toll, damage, extension (extra days the renter kept the car), other '
    + '(damage also needs photos, a list of photo ids, or document). "action" may stand for "op", and "fee_code", "kind" or "code" for "fee"; amount_cents left out takes the standard amount. '
    + 'HST is added. A line may carry "on" (a date, not in the future): the day the charge happened, for a charge entered after the fact, also on a closed booking. After the return the fee is billed from the deposit first (at once when the Check-out statement is out, else on it); bill false (Admins only) adds it without billing, for a charge already paid outside the site (then record that payment with record_payment). '
    + '(2) Change or remove fees already on the booking: lines is an object {"<line key>": cents, or null to remove}, as Admin > Edit booking does.', ['booking', 'lines', 'reason'],
    { ...booking, lines: { type: ['array', 'object'], items: { type: 'object', properties: { op: { type: 'string', enum: ['add'] }, fee: str('smoking, cleaning, cleaning_heavy, pet_cleaning, late, km, fuel, ticket, toll, damage, extension or other'),
      amount_cents: cents('Amount before HST'), note: str('What it is for (the renter sees it)'), on: { type: 'string', format: 'date', description: 'The day the charge happened (not in the future)' } } }, description: 'A list of named fees to add, or an object {line key: cents or null}' }, reason: str('Why'), tell_renter: { type: 'boolean', description: 'On a confirmed, on the road or returned booking the renter is emailed what changed and what is left to pay, or their credit (true by default); false: no email' }, bill: { type: 'boolean', description: 'false: add without billing (paid outside the site). Admins only.' } }),
  write('record_payment', 'Record a payment', 'Record money received outside the site for a part of a booking (covers: rental, deposit, fees, balance, tip). A payment of the rental or the fees pays the other part too once its own part is paid, and a booking waiting for payment is confirmed when nothing is open. A deposit by e-Transfer or cash is the deposit times the Program setting (2x by default): with no amount it takes what is still owed (a top-up); more than the deposit is held and returned with it. A tip (cash or e-Transfer) is split between the salesperson and the handover staff member. A deposit charged to a card outside the site (a card processor dashboard, a terminal) is recorded with covers deposit and method card or card_terminal, the processor payment id as reference (pi_, ch_ or int_; else a note) and card_last4: it becomes a charged deposit, and a payment already recorded is refused (Admins only). An Admin also records a deposit received after the return. On a long-term rental paid weekly with nothing of the rental open, a payment of the rental is the next week: the amount is the week\'s price and the return moves 7 days.', ['booking', 'method', 'amount_cents'],
    { ...booking, covers: str('rental, deposit, fees, balance or tip'), method: str('cash, e_transfer, card (a card deposit charged outside the site), card_terminal, cheque, bank_transfer, other'), amount_cents: cents('The amount received (a deposit: empty takes what is still owed)'),
      reference: str('A reference (a card deposit: the processor payment id)'), received_on: { type: 'string', format: 'date' }, note: str('A note'), card_last4: str('A card deposit: the last 4 digits of the card'), taken_by: str('Cash only, required: the name of the member of staff who took the cash') }),
  write('request_refund', 'Request a refund', 'Request a refund on a booking: it waits for approval like a refund requested on screen (Finance, or an Admin above the limit).', ['booking', 'amount_cents'],
    { ...booking, amount_cents: cents('The amount'), reason: str('A refund reason code, for example other'), note: str('Why'), payment: id('A payment, else the latest card charge') }),
  write('cancel_booking', 'Cancel a booking', 'Cancel a booking with the policy of the reason (renter_request, carmacars, no_show, ...).', ['booking', 'reason'],
    { ...booking, reason: str('renter_request, carmacars or another cancellation reason'), note: str('A note'), channel: str('email, phone, text') }, true),
  write('record_handover', 'Record a pickup or a return', 'Record a pickup or a return that happened (the Returned button and Record now): kind pickup or return, the time (not in the future), km and fuel if known. A pickup with the deposit not taken yet: deposit_pending true and deposit_pending_reason (the car goes with the deposit owed; the renter is asked for it each morning, an Admin To do after 48 hours).', ['booking', 'kind'],
    { ...booking, kind: { type: 'string', enum: ['pickup', 'return'] }, at: { type: 'string', format: 'date-time' }, odometer_km: { type: 'integer', minimum: 0 }, fuel_pct: { type: 'integer', minimum: 0, maximum: 100 }, reason: str('A note'),
      return_confirmed: { type: 'boolean', description: 'A return only: true when a person said the car is here and the time is right (a return a day or more before or after the booked end is refused without it)' },
      odometer_confirmed: { type: 'boolean', description: 'A return only: true when a very high odometer was checked on the dash (else it is refused)' },
      deposit_pending: { type: 'boolean', description: 'A pickup only: true records it with the deposit still owed (needs deposit_pending_reason, else the reason)' },
      deposit_pending_reason: str('Why the car goes before the deposit is taken (5 characters or more)'),
      signature_override_reason: str('A pickup only, an Admin: why it is recorded without the renter\'s signature on the check-in report') }),
  write('set_car_rates', 'Set a car\'s rates', 'Set the rate card of a car: daily, weekend, weekly and monthly rates in cents.', ['vehicle'],
    { vehicle: id('The car'), daily: cents('Daily rate'), weekend: cents('Weekend rate'), weekly: cents('Weekly rate'), monthly: cents('Monthly rate'), km_mode: str('default or custom') }),
  write('set_car_fee', 'Set a fee for one car', 'Override one fee for one car (an amount, a percentage or a cap) from a date, with the reason.', ['vehicle', 'fee', 'reason'],
    { vehicle: id('The car'), fee: str('The fee type code'), amount_cents: cents('Amount'), percent_bps: { type: 'integer', minimum: 0, maximum: 10000 }, cap_cents: cents('Cap'), reason: str('Why'), effective_from: { type: 'string', format: 'date' } }),
  write('publish_car', 'Publish a car now', 'Put a car on the site now (Publish now); open warnings are listed in the answer.', ['vehicle_id'], { vehicle_id: id('The car') }),
  // REQ-1052 (6601)
  write('photo_resort', 'Sort a car\'s detail photos again', 'Queue every detail photo of a car (filed as "other") for the vision sort again. A photo that says queued but has no job is cleared first so it is queued for real; photos already sorted and photos being sorted are left alone. The answer counts queued, stuck_cleared and already_running.', ['vehicle'], { vehicle: id('The car') }),
  // REQ-1388 (7760)
  write('photo_hide', 'Hide or show a car photo', 'Hide one photo of a car from every public place (the car\'s page, the cards, the sitemap, the feeds and posts) without deleting it, or show it again with hidden false. Showing puts back only a photo that is approved. The photo ids are in photo_standard with a vehicle (images). A picture already posted elsewhere stays there.', ['photo', 'hidden'],
    { photo: id('The photo'), hidden: { type: 'boolean', description: 'true hides it, false shows it again' } }),
  write('photo_move', 'Move a photo to another car', 'Move a photo filed on the wrong car to the car it shows. When that car already has a photo of this view, it goes with the extra photos. An edited outside photo is made again for its new car and is off the site until then (made_again true). A hidden photo stays hidden. A studio view made by AI is refused: hide it instead.', ['photo', 'vehicle'],
    { photo: id('The photo'), vehicle: id('The car the photo belongs to') }),
  write('unlist_car', 'Take a car off the site', 'Unlist a car with the reason (its page redirects to another car or a list).', ['vehicle', 'reason'], { vehicle: id('The car'), reason: str('Why'), to_path: str('Where its page sends visitors') }, true),
  write('change_owner_terms', 'Change an owner\'s terms', 'Change the terms of an owner\'s car (revenue share, fees) from a date, as the Terms tab does. With correction: true it corrects terms recorded wrong, '
    + 'from any date since the car\'s start (effective_from; empty: the start), even before a later term: the periods from that date take the corrected values, the values replaced are kept with the reason '
    + '(note, 10 characters or more), bookings not yet on an approved statement are worked out again, and the owner signs an updated Vehicle Schedule only when the correction gives them less. '
    + 'recompute_statements: true also recomputes the owner\'s approved statements not paid out.', ['vehicle_id', 'owner_id'],
    { owner_id: id('The owner'), vehicle_id: id('The car'), revenue_share_bps: { type: 'integer', minimum: 0, maximum: 10000 }, insurance_fee_cents: cents('Insurance fee'), tracker_fee_cents: cents('Tracker fee'),
      install_fee_cents: cents('Install fee'), first_last_cents: cents('First and last'), effective_from: { type: 'string', format: 'date' }, note: str('Why'), confirm_resign: { type: 'boolean' },
      correction: { type: 'boolean', description: 'Correct the terms from effective_from (a versioned correction), not a change from now on' },
      recompute_statements: { type: 'boolean', description: 'With correction: recompute the owner\'s approved statements not paid out' } }),
  write('issue_owner_invoice', 'Issue an owner invoice', 'Issue a draft owner invoice.', ['id'], { id: id('The invoice') }),
  write('void_owner_invoice', 'Void an owner invoice', 'Void an owner invoice with the reason.', ['id', 'reason'], { id: id('The invoice'), reason: str('Why') }, true),
  write('credit_owner_invoice', 'Credit a paid owner invoice', 'Take back an owner invoice that was already paid or deducted (it cannot be voided): a credit note for amount_cents, before HST, added to the owner\'s next payout. The month it billed is not billed again. All credits on one invoice are never more than was paid on it. The owner reads the reason; silent: true sends no email.', ['id', 'amount_cents', 'reason'],
    { id: id('The invoice'), amount_cents: { type: 'integer', minimum: 1, description: 'The amount to credit, before HST' }, reason: str('Why (the owner reads it)') }),
  // REQ-1023 (6541): one master invoice with an owner's open invoices as its lines; it holds no money of its own
  write('combine_owner_invoices', 'Combine owner invoices into one', 'Make one combined (master) invoice of an owner\'s open invoices, one line each (at least 2): owner_id for every open or draft invoice with something owing, or ids for chosen invoices of one owner. Each invoice keeps its own amount; the master\'s totals are read from them. Starts as a draft the owner does not see.',
    [], { owner_id: id('The owner: every open invoice'), ids: { type: 'array', items: { type: 'string', format: 'uuid' }, description: 'Chosen invoices of one owner' } }),
  write('add_to_combined_invoice', 'Add invoices to a combined invoice', 'Add the owner\'s other open invoices to a combined invoice (ids: only these). On an issued one, draft invoices added are issued quietly.',
    ['id'], { id: str('The combined invoice id or number (INV-...)'), ids: { type: 'array', items: { type: 'string', format: 'uuid' } } }),
  write('remove_from_combined_invoice', 'Remove a line from a combined invoice', 'Take one invoice off a combined invoice: it stands alone again.',
    ['id', 'invoice'], { id: str('The combined invoice id or number (INV-...)'), invoice: str('The invoice to take off: id or number') }),
  write('issue_combined_invoice', 'Issue a combined invoice', 'The owner sees the combined invoice in their portal and app; its draft invoices are issued with it. No email is sent.',
    ['id'], { id: str('The combined invoice id or number (INV-...)') }),
  write('pay_combined_invoice', 'Record a payment on a combined invoice', 'Record one payment received (e-Transfer, cheque, cash, transfer) on a combined invoice: spread over its invoices oldest first, recorded by hand on each, no receipt email. Refused above what is owing or with a reference already on one of its invoices.',
    ['id', 'method', 'reference', 'received_on'], { id: str('The combined invoice id or number (INV-...)'), method: str('e_transfer, cheque, cash or bank_transfer'), reference: str('The payment reference'),
      received_on: { type: 'string', format: 'date', description: 'The day it was received' }, amount_cents: cents('The amount (default: all that is owing)'), note: str('A note') }),
  write('void_combined_invoice', 'Void a combined invoice', 'Void a combined invoice with the reason: every invoice on it stands alone again, with what was paid kept.',
    ['id', 'reason'], { id: str('The combined invoice id or number (INV-...)'), reason: str('Why') }, true),
  write('set_owner_payout_choice', 'Owner payout choice', 'How an owner\'s open invoices are settled: deduct (taken off the next payout, the default) or pay_first (the owner pays them, one by one or combined; the payout waits until they are paid, then is paid in full). Draft statements are rebuilt at once. No email.',
    ['owner_id', 'choice'], { owner_id: id('The owner'), choice: { type: 'string', enum: ['deduct', 'pay_first'] } }),
  write('resend_owner_invoice', 'Resend an owner invoice', 'Email an owner invoice and its pay link again.', ['id'], { id: id('The invoice') }),
  write('hire_applicant', 'Hire a candidate', 'One-step Hire: creates the staff sign-in and invitation, sends the staff agreement to sign, asks for their pay details, enrolls the academy with the gate on, schedules the first-day To do\'s, marks them hired and closes their interview items. The pay defaults to the role\'s standard.',
    ['application_id'], { application_id: id('The application (list_applicants)'), function: { type: 'string', enum: FNS }, start_on: { type: 'string', format: 'date' },
      pay_cents: cents('The pay a month (assistants) or an hour (field), in cents; leave out for the role\'s standard. Sales is commission only.'), pay_currency: { type: 'string', enum: ['USD', 'CAD'] } }),
  write('set_staff_functions', 'Set a person\'s functions', 'Set the staff functions of a person (cs, fleet, finance, sales, field), the sales work mode and the field function.', ['user_id', 'functions'],
    { user_id: id('The person'), functions: { type: 'array', items: { type: 'string', enum: ['cs', 'fleet', 'finance', 'sales', 'field'] } }, sales_work_mode: { type: 'string', enum: ['in_person', 'remote'] }, field_function: str('driver_detailer, ...') }),
  write('rename_staff', 'Change a staff member\'s name', 'Change a staff member\'s full name (the name on their account and agreements). Approves their waiting name change request with this name, or records one; the To do closes.', ['user_id', 'full_name'],
    { user_id: id('The person (list_staff)'), full_name: str('The full name as it should appear on their agreements'), reason: str('Why (kept in the log)') }),
  write('set_staff_phone', 'Change a staff member\'s phone number', 'Correct the phone number on a staff account (job texts and calls go there), with the reason. Canadian or US mobile. Another Admin\'s number is refused: they change it on their profile. The person is emailed; the number is not marked verified and the old one no longer signs in. The "phone number needs fixing" To do closes.', ['user_id', 'phone', 'reason'],
    { user_id: id('The person (list_staff)'), phone: str('The new number, for example 647-555-0123'), reason: str('Why (5 characters or more, kept in the log)') }),
  write('email_staff', 'Email a staff member', 'Send one email with the CarmaCars branding to one staff member, always to the address on their staff record (list_staff): use it to ask for something we need from them, such as their pay details. The preview shows the address, the subject, the words and the messages already sent to them this way: read those first so nobody is asked twice. Plain text; blank lines are kept. The greeting with their first name is added. It also reaches someone whose access is locked or ended. Refused when their address is blocked after a bounce. Never put account numbers or passwords in it, and never ask for them by email: send them to their portal.',
    ['user_id', 'subject', 'body'], { user_id: id('The person (list_staff)'), subject: str('The subject, 3 to 150 characters'), body: str('The message, at most 5,000 characters, without a greeting') }),
  write('end_staff_access', 'End a person\'s access', 'End a staff member\'s access (they can no longer sign in to the staff portal).', ['user'], { user: id('The person') }, true),
  write('verify_staff_pay_details', 'Verify pay details', 'Mark a staff member\'s new pay details verified, saying how they were checked.', ['id', 'method'], { id: id('The pay details (from get_hire_status or list_staff)'), method: str('How they were checked') }),
  write('tie_toll', 'Tie a toll to a booking', 'Tie a toll or ticket to the booking whose renter had the car at that time (id from list_tolls, booking = its number). Use it when the automatic match is only "review" (near the pickup or return time, or the owner start date came later). The booking must be one the matcher found for that time; give why in note. With grounds the notice waits for its dispute (dispute_ticket); without, the hourly job charges the renter (deposit first, then a pay link). Nothing is charged or sent here.',
    ['id', 'booking', 'note'], { id: id('The toll or ticket (list_tolls)'), booking: str('The booking number, e.g. CC-10012'), note: str('Why this renter had the car (at least 10 characters)') })
];
TOOLS.push(...ADMIN_TOOLS);

// ---------------------------------------------------------------- release 35 (1156): the Admin's daily operations without a browser
// Reads (admin:read): lists page with a cursor and hide test records; writes (admin:write) are previewed then confirmed like
// the ones above. Money out (refunds, deposit releases, payouts, charges) is only prepared, as an Admin To do: never done here, but for payout_run_release_once (REQ-1284), which works once, and issue_payout (REQ-1363), for a key an Admin allows to send payouts.
const list = (name: string, title: string, description: string, extra: Record<string, unknown> = {}): Tool =>
  read(name, title, `${description} Newest first; pages with cursor (next_cursor), test records hidden unless include_test.`, { ...extra, ...PAGE });
const date = (description: string) => ({ type: 'string', format: 'date', description });
const when = (description: string) => ({ type: 'string', format: 'date-time', description });
export const OPS_TOOLS: Tool[] = [
  list('list_booking_photos', 'Booking photos', 'The photos of a booking\'s pickup, return and damage condition reports, each with image.url, a link that expires in ten minutes.', booking),
  read('get_agreement', 'A booking\'s agreements', 'The rental agreements of a booking: each one\'s status, who must sign, who signed and when, and when the link was last sent; the signed PDF (signed_pdf.url, a link that expires in ten minutes) and each signature\'s time, IP address and method.', booking, ['booking']),
  list('list_claims', 'List claims', 'Damage and insurance claims with their status, amounts and booking.', { status: str('A claim status'), query: str('A claim number or insurer reference') }),
  read('get_claim', 'Get a claim', 'One claim by number or id, with its damages.', { claim: str('The claim number or id') }, ['claim']),
  list('list_expenses', 'List expenses', 'Company expenses (not voided), each with paid_with (company: the company card or cash; own: a staff member\'s own money, paid back) and, for own money, the staff member and the reimbursement (pending, owed, declined with the reason, or paid).', { from: date('From'), to: date('To'), category: str('An expense category code'), paid_with: { type: 'string', enum: ['company', 'own'], description: 'Only expenses paid this way' } }),
  list('list_owner_statements', 'Owner statements', 'Owner statements with their period (cut off on the 7th), payout date, status, payout and whether it was paid. When brought_forward_to names a later statement, this one\'s money is inside that one: never count both.', { owner_id: id('One owner'), status: str('draft, approved, ...') }),
  read('get_owner_statement', 'Get an owner statement', 'One owner statement with its lines (a rental across the cutoff shows the days of this period).', { id: id('The statement') }, ['id']),
  list('list_owner_invoices', 'Owner invoices', 'Owner invoices: how each is paid (bank debit or deducted from payouts), deduct_from_payout_on, paid and balance.', { owner_id: id('One owner'), status: str('An invoice status'), unpaid: { type: 'boolean' } }),
  list('list_payouts', 'Payouts', 'Payouts to owners, staff and partners, paid or not. A failed one gives failure_reason and replaced_by: the payout that took its place (never send a replaced one again).', { payee_type: str('owner, staff, ...'), status: str('A payout status'), unpaid: { type: 'boolean' } }),
  list('list_commissions', 'Staff commissions', 'Staff commissions with their status and whether paid.', { staff_id: id('One person'), status: str('A commission status'), unpaid: { type: 'boolean' } }),
  list('list_insurer_invoices', 'Insurer invoices', 'Invoices to insurers with paid, balance and write-offs.', { status: str('An invoice status'), unpaid: { type: 'boolean' } }),
  list('list_tolls', 'Tolls and tickets', 'Tolls and parking or traffic tickets, matched to a booking or not.', { status: str('A status'), unmatched: { type: 'boolean' }, query: str('A notice number or plate') }),
  list('list_leads', 'Leads', 'Leads with who holds each (assigned or claimed), the marketing source and the message.', { status: str('A lead status'), assigned_to: id('A salesperson'), source: str('A source or UTM source'), from: when('From'), to: when('To'), query: str('A name, email or phone') }),
  list('list_chats', 'Live chats', 'Website chats with the last messages. With conversation (its id or number) or renter (their id, user id, email or phone): the full thread of each conversation, every message oldest first (3870).', { status: str('A chat status'), conversation: str('One conversation, by id or number: its full thread'), renter: str('A renter (id, user id, email or phone): every conversation in full') }),
  list('list_visitor_leads', 'Visitor leads', 'Website visitors who left contact details or turned hot, with their source.', { from: when('Seen since') }),
  read('rep_summary', 'Leads and bookings per rep', 'Each salesperson\'s leads claimed, held now and brought, and bookings credited, between from and to.', { from: when('From (default 30 days ago)'), to: when('To (default now)'), include_test: { type: 'boolean' } }),
  list('list_todos', 'To do queues', 'Open To do\'s (or a status), by queue and person.', { queue: str('admin, cs, fleet, finance, sales, ...'), status: str('open, in_progress, waiting, done, ...'), assigned_to: id('One person') }),
  read('car_calendar', 'A car\'s calendar', 'The bookings of a car between from and to.', { vehicle_id: id('The car'), from: when('From'), to: when('To') }, ['vehicle_id']),
  list('list_field_jobs', 'Field jobs', 'Deliveries, pickups and other field jobs with who is assigned.', { status: str('A job status'), from: when('From'), to: when('To') }),
  read('staff_onboarding_status', 'Staff onboarding', 'Where each staff member is in onboarding (academy, agreement, WhatsApp, approval) and who waits for approval. Test accounts are hidden unless include_test is true.', { include_test: { type: 'boolean', description: 'Also list test accounts' } }),
  list('list_deposit_reviews', 'Deposit reviews', 'Returned trips whose deposit review is not finished (all: true for every one).', { all: { type: 'boolean' } }),

  write('upload_booking_photo', 'Upload a booking photo', 'Add a photo to a booking\'s pickup or return condition report, or to a damage on it: image_base64 (JPEG or PNG, under 8 MB).', ['booking', 'stage', 'image_base64'],
    { ...booking, stage: { type: 'string', enum: ['pickup', 'return', 'damage'] }, shot: str('front, rear, left, interior, ... (pickup or return); the guided cleanliness evidence of a return: clean_ash, clean_seats, clean_headliner, clean_cupholders, clean_floor, clean_other'), damage_id: id('The damage (stage damage)'), image_base64: str('The photo, base64') }),
  write('resend_agreement', 'Resend an agreement', 'Send the booking\'s agreement signing link again to whoever has not signed.', ['booking'], booking),
  write('update_claim', 'Update a claim', 'Set a claim\'s status, as the claim page does.', ['id', 'status'], { id: id('The claim'), status: str('The new status'), note: str('A note') }),
  write('add_expense', 'Add an expense', 'Add a company expense (Admin > Expenses): paid with the company card or cash, or with a staff member\'s own money (paid_with own and staff: a reimbursement owed to them, shown on the payroll).', ['category', 'amount_cents', 'description'],
    { expense_on: date('The day'), category: str('An expense category code'), amount_cents: cents('Amount before HST'), hst_cents: cents('HST'), description: str('What it was'), vehicle_id: id('The car, if any'),
      paid_with: { type: 'string', enum: ['company', 'own'], description: 'Who paid: company (the company card or cash, the default) or own (a staff member\'s own money: it is owed back to them at once)' },
      staff: str('With paid_with own: the staff member to pay back (their id or email)') }),
  // REQ-1486 (8026): the booking page's "Write the partner cost"
  write('set_partner_cost', 'Write what we pay a partner', 'Write down what we pay the partner rental company for one booking of its car, before HST (the booking page, Partner car, Write the partner cost; the To do "write down what we pay the partner"). The preview shows the renter\'s charge, the partner\'s listed rate (listed_cents: what the partner lists, not always what we pay) and our profit. It records a company expense and closes the To do; a later figure replaces it. It pays nobody and tells nobody. An Admin, or the Finance agent with where the figure comes from in note; an agent never replaces a figure a person wrote.', ['booking', 'cost_cents', 'note'],
    { ...booking, cost_cents: cents('What we pay the partner for this booking, before HST'), note: str('Where the figure comes from: the partner\'s invoice or message with its date, or who of us said it') }),
  write('set_invoice_collect_by', 'How an owner invoice is paid', 'Bank debit on the 15th, or deducted from the owner\'s payouts.', ['id', 'collect_by'], { id: id('The invoice'), collect_by: { type: 'string', enum: ['bank_debit', 'payout'] } }),
  write('set_invoice_deduct_from', 'Deduct from payouts starting', 'The first payout date an owner invoice is deducted from (empty: the next payout).', ['id'], { id: str('The invoice id or number'), date: date('The first payout date') }),
  write('match_toll', 'Match a toll or ticket', 'Match a toll or ticket to a booking (or to the owner, staff or CarmaCars), as the tolls page does.', ['id', 'to'], { id: id('The toll or ticket'), to: str('A booking number, or owner, staff, company'), note: str('Why') }),
  write('complete_todo', 'Complete a To do', 'Mark a To do done with a note.', ['id'], { id: id('The To do'), note: str('What was done') }),
  write('assign_field_job', 'Assign a field job', 'Give a field job to a field staff member on a shift that day (or an Admin). An agent may give it only to the default field person (field_default_person in get_settings).', ['id', 'to'], { id: id('The job'), to: id('The person') }),
  write('approve_onboarding', 'Approve onboarding', 'Approve a staff member waiting at onboarding step 4: their portal opens.', ['user'], { user: id('The person') }),
  write('reject_onboarding', 'Reject onboarding', 'Reject a staff member at onboarding step 4 with the reason they see on Welcome.', ['user', 'reason'], { user: id('The person'), reason: str('What to fix') }),
  write('restore_staff_access', 'Restore staff access', 'Give back staff portal access ended before.', ['user'], { user: id('The person') }),
  write('record_past_trip', 'Record a past trip', 'Record a trip that happened without being recorded (the past-trip form): the pickup and return times, km and fuel, and an Admin\'s deposit waiver reason if no deposit was taken.', ['booking'],
    { ...booking, pickup_at: when('When it was picked up'), return_at: when('When it came back'), odometer_out_km: { type: 'integer', minimum: 0 }, odometer_in_km: { type: 'integer', minimum: 0 },
      fuel_out_pct: { type: 'integer', minimum: 0, maximum: 100 }, fuel_in_pct: { type: 'integer', minimum: 0, maximum: 100 }, reason: str('Why it was not recorded'), deposit_waiver_reason: str('Admin: why no deposit') }),
  write('prepare_money_action', 'Prepare a refund, release, payout or charge', 'Prepare money out for an Admin to do in the portal: kind refund, deposit_release, payout or charge, with the amount and the reason. It becomes an Admin To do with its link; no money moves.', ['kind', 'amount_cents', 'reason'],
    { kind: { type: 'string', enum: ['refund', 'deposit_release', 'payout', 'charge'] }, ...booking, payout_id: id('The payout (kind payout)'), amount_cents: cents('The amount'), reason: str('Why') })
];
TOOLS.push(...OPS_TOOLS);

// ---------------------------------------------------------------- the gaps (1873): files on a claim
// A photo or a repair estimate attached to a claim, previewed then confirmed like every Admin write. The database (app.api_call) checks the
// role (an Admin, Finance or Fleet), the claim (not closed or withdrawn) and the preview; the bytes are held by the web layer only.
export const MAX_CLAIM_FILE_BYTES = 8 * 1024 * 1024;
export const CLAIM_TOOLS: Tool[] = [
  write('attach_claim_photo', 'Attach a photo to a claim', 'Attach a photo (JPEG or PNG, under 8 MB) to a claim by its number (CL-...) or id: it is kept with the claim\'s documents.', ['claim', 'file_base64'],
    { claim: str('The claim number (CL-...) or id'), file_base64: str('The photo, base64 (JPEG or PNG, under 8 MB)'), caption: str('A short caption') }),
  write('attach_claim_estimate', 'Add a repair estimate to a claim', 'Add a repair estimate to a claim by its number (CL-...) or id, as Finance does on the claim page: the amount in cents as quoted, the shop, whether it is an approved shop, and optionally the estimate itself as a file (PDF, JPEG or PNG, under 8 MB). It counts in the claim\'s damage cost like the one entered on screen.', ['claim', 'amount_cents', 'shop_name', 'approved_shop'],
    { claim: str('The claim number (CL-...) or id'), amount_cents: { type: 'integer', minimum: 1, description: 'The estimate in cents, as invoiced (HST included when it shows on it)' }, hst_cents: cents('The HST shown on the estimate'),
      shop_name: str('The shop that made the estimate'), approved_shop: { type: 'boolean', description: 'Whether it is an approved shop' }, description: str('What it covers'), file_base64: str('The estimate as a file, base64 (PDF, JPEG or PNG, under 8 MB)') })
];
TOOLS.push(...CLAIM_TOOLS);

/** The kind of a file by its first bytes: what the connector accepts on a claim. */
export function claimFileKind(bytes: Uint8Array): { ext: 'jpg' | 'png' | 'pdf'; mime: string } | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { ext: 'pdf', mime: 'application/pdf' };
  return null;
}

/** The tools a set of scopes may call (whoami always). */
export const toolsFor = (scopes: readonly string[]) => TOOLS.filter((t) => t.scope === 'any' || scopes.includes(t.scope));

/** A requested scope string ("bookings:read owners:read") as the known scopes; all of them when none is asked. */
export function parseScopes(s: string | null | undefined): Scope[] {
  const asked = (s ?? '').split(/[\s,]+/).filter(Boolean);
  const known = asked.filter((x): x is Scope => (SCOPES as readonly string[]).includes(x));
  return asked.length ? [...new Set(known)] : [...SCOPES];
}

// ---------------------------------------------------------------- secrets (Web Crypto: the Worker and Node alike)
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** A new secret: the prefix and 32 random bytes, base64url. */
export function newSecret(prefix: 'cc_live_' | 'cca_' | 'ccr_' | 'ccx_' | 'ccc_'): string {
  return prefix + b64url(crypto.getRandomValues(new Uint8Array(32)));
}
export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** PKCE S256: base64url(SHA-256(verifier)). */
export async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}
/** What Admin shows of a secret: its first characters. */
export const secretPrefix = (s: string) => s.slice(0, s.startsWith('cc_live_') ? 12 : 8);
/** The bearer secret of an Authorization header, or null. */
export function bearer(h: string | null): string | null {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})\s*$/i.exec(h ?? '');
  return m ? m[1]! : null;
}

// Release 37 (2340): bug reports from staff, so Claude works from them directly (never posted to GitHub: the repository is
// public and the pictures may show personal data). The pictures come back as links that expire in ten minutes.
export const BUG_TOOLS: Tool[] = [
  read('bug_reports_list', 'List bug reports', 'Bug reports sent by staff and Admins with "Report a bug", newest first: number, status, severity (blocks_work, annoying, cosmetic), page, reporter and the start of the description. status: open (new and triaged, the default), new, triaged, fixed, wont_fix; since: an ISO date and time.',
    { status: { type: 'string', enum: ['open', 'new', 'triaged', 'fixed', 'wont_fix'], description: 'Which reports (open by default)' }, since: str('Only reports sent at or after this ISO date and time'), limit: { type: 'integer', minimum: 1, maximum: 200, description: 'At most this many (100 by default)' } }),
  read('bug_report_get', 'Get a bug report', 'One bug report by its number (BR-...) or id, as text: what happened, what was expected, the steps, the page, the browser, the build, the reporter\'s role, the browser\'s last 50 errors and failed calls (redacted), the server\'s errors for that person and page around that time, the notes, and links to its pictures that expire in ten minutes.',
    { id: str('The report number (BR-...) or its id') }, ['id']),
  write('bug_report_update', 'Update a bug report', 'Triage a bug report by its number (BR-...) or id: its status (new, triaged, fixed, wont_fix), a note (added with the date) and the release that fixed it (fixed_in, for example r38). The reporter sees the status in My bug reports.', ['id'],
    { id: str('The report number (BR-...) or its id'), status: { type: 'string', enum: ['new', 'triaged', 'fixed', 'wont_fix'], description: 'The new status' }, note: str('A note to add'), fixed_in: str('The release that fixed it') })
];
TOOLS.push(...BUG_TOOLS);

// Release 47 (2896): the listing photo standard (r45) per car and for the fleet, with Gemini's use today. Read only.
export const PHOTO_TOOLS: Tool[] = [
  read('photo_standard', 'Photo standard', 'The listing photo standard (r45) per car: photos, public (on the site now), at the standard, flagged (kept off the site, each with the check\'s why and reasons), queued, AI angles (generated views) and the standard angles still missing, the first photo\'s shot type, and whether the public cover is a real photo, a sample photo or none. Also the fleet totals and Gemini today: image calls used, the daily limit, the reserve for new uploads, what is left and the photos waiting. Also render_queue (5370): the studio render queue live, its state (moving, idle, off, paused, no_worker, budget, gemini_limit, no_answer, not_claimed, waiting) and why in words, the steps due, waiting and running, the views with no step, the listing worker\'s last claim, the last render answer and the last image call. With vehicle: also images, each photo with image.url, a link that expires in ten minutes. Without vehicle: every car the standard applies to, newest listed first. An answer with next_offset stopped early (cars_left are not in it, and the totals cover only its own cars): call again with offset. Read only.',
    { vehicle: str('One car: its vehicle id, fleet number or plate'), limit: { type: 'integer', minimum: 1, maximum: 500, description: 'At most this many cars (200 by default)' },
      offset: { type: 'integer', minimum: 0, maximum: 5000, description: 'Go on after this many cars: the next_offset of the last answer' } })
];
TOOLS.push(...PHOTO_TOOLS);

// REQ-741 (5730): Airwallex, the card processor since Dec 2026, read live beside what the site recorded (airwallex-inspect.ts).
// Never moves money: the reads only GET; airwallex_record_paid only records a payment Airwallex shows succeeded, as its
// webhook would; airwallex_payment_link makes a link and sends nothing; airwallex_import_payouts writes reconciliation rows.
export const AIRWALLEX_TOOLS: Tool[] = [
  read('airwallex_account', 'Airwallex account', 'Live from Airwallex: whether the API key works, whether the webhook secret is set, the environment, the wallet balance per currency (available, pending, total; wallet_error when the key cannot read it), the last 24 hours of payments (succeeded, held, failed, refunded), open disputes, the last settlements to the bank, why the day\'s card attempts did not pay (not_paid) and whether Airwallex Issuing answers for the staff cards (issuing). Read only.'),
  read('airwallex_find_payments', 'Find Airwallex payments', 'Live from Airwallex: the payments (succeeded, and holds waiting for capture) in a time window (the last 24 hours by default; hours up to 2160, or from and to; 90 days at most), newest first, optionally only one amount (amount_cents). Each with its id (int_...), amount, status, when, the card brand and last 4 only, the payment link it came from, and whether the site recorded it (and on which booking). Payments no booking knows (an Airwallex payment link or the dashboard) are flagged untied, each with likely_bookings (the same saved card, or the cardholder\'s name and the amount a booking owes): airwallex_record_paid with the booking links them. Read only.',
    { hours: { type: 'number', minimum: 1, maximum: 2160, description: 'The window, in hours back from to (24 by default, 2160 at most)' }, from: { type: 'string', format: 'date-time', description: 'The start of the window (instead of hours)' },
      to: { type: 'string', format: 'date-time', description: 'The end of the window (now by default)' }, amount_cents: { type: 'integer', minimum: 1, description: 'Only payments of exactly this amount, in cents' } }),
  write('airwallex_record_paid', 'Record an Airwallex payment', 'Record on its booking an Airwallex payment that Airwallex shows succeeded but the site never recorded, and never charge, capture or refund. A payment the site started for the booking: recorded exactly as the webhook would. Untied (an Airwallex payment link or the dashboard): linked when its amount is exactly what is open on the booking (the rental and fees, the deposit, or both); the preview says how. Refused when it did not succeed, belongs to another booking, is already recorded (a record that was voided does not count), or is of another amount. as "deposit" records an untied payment as the deposit whatever is open (also after the return, or a part of the deposit; the rest can be waived). A payment taken in another currency is recorded only with cad_amount_cents, the CAD amount an Admin decided. When the coverage is the renter\'s credit card, add same_card: true after checking the card.', ['booking', 'payment_intent'],
    { booking: str('The booking number'), payment_intent: str('The Airwallex payment id (int_...), as airwallex_find_payments lists it'),
      same_card: { type: 'boolean', description: 'The rental\'s coverage is the renter\'s credit card: true once you checked this payment\'s card is that card (the preview shows the card)' },
      as: { type: 'string', enum: ['deposit'], description: 'Record it as the deposit' }, cad_amount_cents: { type: 'integer', minimum: 1, description: 'A payment in another currency: the CAD amount to record, in cents' } }),
  write('create_invoice', 'Make and send an invoice', 'An invoice of its own for a booking, with HST and a card payment page (carmacars.ca/pay/invoice/...): for a charge the booking cannot take any more (it expired, was cancelled or is closed), or one kept apart from it. It goes to the renter by email unless email is false; the renter also finds it on their trips. Give description and amount_cents, or lines. deposit_cents takes that much of the booking\'s held deposit off it, so the renter is asked only for the rest: it comes off once, when the invoice is sent, after the return. draft: true saves it and tells nobody (the result has its id); later send_draft with that id sends it. A payment by card is recorded on it by itself. In a preview the number and link are not real: send only those of the confirmed result. Finance and Admins only.', ['booking'],
    { booking: str('The booking number, any status'), description: str('What it is for (one line)'), amount_cents: cents('The amount before HST'), hst: { type: 'boolean', description: 'Add HST (true by default)' },
      lines: { type: 'array', items: { type: 'object', properties: { description: str('What it is for'), quantity: { type: 'number' }, unit_cents: cents('Price before HST'), hst: { type: 'boolean' } } }, description: 'Several lines, instead of description and amount_cents' },
      due_on: { type: 'string', format: 'date', description: 'Due date (the standard days when left out)' }, notes: str('A note on the invoice'), to_name: str('Someone else to bill (the renter when left out)'), to_email: str('Their email'),
      email: { type: 'boolean', description: 'false: make it without sending; the result has the link' }, deposit_cents: cents('How much of the held deposit to take off'),
      draft: { type: 'boolean', description: 'true: save it as a draft. Nothing is sent and no money moves' }, send_draft: str('The id of a saved draft of this booking: send that one') }, true),
  write('airwallex_payment_link', 'Make a payment link', 'Make the website\'s own payment link (carmacars.ca/pay/..., never the raw Airwallex link) for a booking: card, Apple Pay, Google Pay; one use; open for 3 days. Nothing is sent: the result has the link to send. When it is paid, the payment is recorded on the booking by itself (or a To do says why not).', ['booking', 'amount_cents'],
    { booking: str('The booking number'), amount_cents: { type: 'integer', minimum: 1, description: 'The amount to collect, in cents' }, note: str('What it is for, shown on the payment page (optional)') }),
  write('airwallex_import_payouts', 'Import Airwallex payouts', 'Import the Airwallex settlements paid to the bank in a window of dates (the last 30 days by default, 92 at most) into Payout reconciliation, each with the payments, refunds and fees it holds, matched to the site\'s payments. Nothing moves money; importing again adds only what is new.', [],
    { from: { type: 'string', format: 'date', description: 'The first day (30 days before to by default)' }, to: { type: 'string', format: 'date', description: 'The last day (today by default)' } })
];
TOOLS.push(...AIRWALLEX_TOOLS);

// REQ-1285 (7413): a chauffeur booking billed by card. We drive: no licence, ID or date of birth.
export const CHAUFFEUR_TOOLS: Tool[] = [
  write('chauffeur_booking', 'Bill a chauffeur booking by card', 'A chauffeur booking (we drive the client): no licence, ID or date of birth is needed. Makes the booking (or takes an existing request, CH-...), makes an invoice for the price before HST (HST is added) with a card payment page, and emails it to the client (send_email false: no email, only the link). The booking is confirmed when the invoice is paid; cancelling it voids the unpaid invoice. In a preview the link and number are not real: send only those of the confirmed result. Calling again with the request resends it. Use this, never add_rental, for a chauffeur job.', [],
    { request: str('An existing chauffeur request (CH-... or its id); leave out for a new booking'), vehicle: str('New booking: the chauffeur vehicle by name, for example Rolls-Royce Cullinan'), name: str('New booking: the client\'s name'),
      email: str('The client\'s email'), phone: str('The client\'s phone'), date: date('New booking: the date of the drive (of the pickup)'), start_time: str('New booking: the pickup time, HH:MM, 24 hour (needed)'),
      hours: { type: 'integer', minimum: 2, maximum: 24, description: 'New booking: hours (2 by default, the least)' }, passengers: { type: 'integer', minimum: 1, maximum: 20, description: 'Passengers' },
      pickup_address: str('New booking: where we pick up'), dropoff_address: str('Where we drop off'), occasion: str('For example Wedding'), notes: str('Notes for staff'),
      amount_cents: cents('The agreed price before HST, in cents (needed for a new booking)'), description: str('The line on the invoice (built from the booking when left out)'),
      due_on: date('When it is due (two days before the drive by default)'), send_email: { type: 'boolean', description: 'false: make the link without emailing it' } })
];
TOOLS.push(...CHAUFFEUR_TOOLS);

// REQ-1129 (6761): field staff expense cards (Airwallex Issuing). Nothing here issues a card or moves money; a switch-on only lets a
// card be used up to its limit for a set time, and the card freezes again by itself.
export const STAFF_CARD_TOOLS: Tool[] = [
  read('list_staff_cards', 'Field staff cards', 'Every live field staff expense card: who has one, its state, whether it is on now and why (on a job, switched on by an Admin, or idle), the last purchases, and the people who have no card. Read only.'),
  write('staff_card_switch', 'Switch a field staff card', 'Switch a field person\'s expense card on for a set time with a spend limit (on: true), freeze it now (on: false), or close it for good (close: true). It also freezes by itself at clock-out. Cards must be switched on in Program settings first.', ['person'],
    { person: str('The person\'s email, full name or id'), on: { type: 'boolean', description: 'true: switch on; false (default): freeze' }, minutes: { type: 'integer', minimum: 15, maximum: 1440, description: 'On for this long (240 by default)' },
      limit_cents: { type: 'integer', minimum: 1000, maximum: 500000, description: 'Spend limit in cents (the Program setting by default)' }, close: { type: 'boolean', description: 'true: close the card for good' } }, true)
];
TOOLS.push(...STAFF_CARD_TOOLS);

// r50 (3730): an owner's cars, as the Admin owner and application pages: approve with terms (a fleet supplier's car goes on
// the lease at its requested tier, with the lease agreement and the ServiceOntario forms for e-signing), put a car on the
// fleet lease (owner_agreements, the read, is r50-owners').
export const OWNER_CAR_TOOLS: Tool[] = [
  write('approve_owner_car', 'Approve an owner\'s car', 'Approve an owner\'s application (its cars) with each car\'s terms, exactly as Approve on /admin/applications/<id>. A fleet supplier\'s car goes on the fleet lease at the tier the supplier asked for, which makes the Fleet Supplier Lease Agreement and the ServiceOntario forms for e-signing. cars omitted: each car with the terms the page proposes (the preview shows them). The owner gets the set-up email to review and sign.', ['application'],
    { application: id('The owner\'s application (get_owner lists it under applications)'), cars: { type: 'array', description: 'Optional: per car {vehicle_id, terms, invoices, first_last, delivered_on}, as the application page sends them', items: { type: 'object' } } }),
  write('fleet_lease_car_set', 'Put a car on the fleet lease', 'Put a fleet supplier\'s car on the fleet lease from its delivery date at a tier (Regular or Troubled), as Put on the lease on the owner\'s Fleet lease card; the ServiceOntario forms are made for it. The preview shows the monthly rate.', ['vehicle', 'tier'],
    { vehicle: str('The car\'s id or plate'), tier: { type: 'string', enum: ['regular', 'troubled'], description: 'The lease tier' }, delivered_on: date('The delivery date the lease starts (today by default)'), reason: str('Why (kept in the log)') }),
  write('add_car', 'Add a car for an owner', 'Add a car for an owner (the company fleet too), exactly as Admin > Owners > Add a car for an owner: the VIN is decoded (vPIC) and its check digit checked, a car already with CarmaCars is refused; year, make, model and trim come from the decode unless given. The car goes into onboarding with its photo jobs and default rates. A fleet supplier\'s car needs its tier and is approved on the lease; with terms it is approved at once, else its terms wait for an Admin. The preview shows the car.', ['owner', 'vin'],
    { owner: str('The owner\'s id or email (the company fleet: its owner id)'), vin: str('The 17-character VIN'), year: { type: 'integer', minimum: 1980, maximum: 2100, description: 'Override the decoded year' },
      make: str('Override the decoded make'), model: str('Override the decoded model'), trim: str('Override the decoded trim'), plate: str('The plate'),
      odometer_km: { type: 'integer', minimum: 0, description: 'The odometer, in km' }, colour: str('The colour'), class: str('The rate class (standard by default)'),
      title_status: { type: 'string', enum: ['owned_outright', 'financed', 'leased'], description: 'owned_outright by default' }, finance_party_name: str('The lender or lease company (financed or leased)'),
      tier: { type: 'string', enum: ['regular', 'troubled'], description: 'A fleet supplier\'s car: its lease tier' },
      terms: { type: 'object', description: 'Optional: the car\'s terms as the page sends them (management_mode, insurance_fee_cents, tracker_fee_cents, revenue_share_bps, install_fee_cents, first_last_cents): approved at once' } })
];
TOOLS.push(...OWNER_CAR_TOOLS);

// Release 48 (2923): one open pay link cancelled by its payment intent id, and that intent cancelled at the processor (never
// captured: no money moves). An Admin only; a paid link is refused (giving money back is a refund).
export const PAY_LINK_TOOLS: Tool[] = [
  write('cancel_pay_link', 'Cancel a pay link', 'Cancel one open pay link (a link texted or emailed to a renter, for the rental, the fees, the balance, a later charge or a deposit hold) by its payment intent id (int_..., as airwallex_find_payments lists it), or by its booking (with amount_cents when the booking has more than one open link; when several are open the answer lists each with its id), and cancel its payment intent at Airwallex when it has one. No money moves: an open link was never paid. A paid link is refused (that is a refund), and so is one already cancelled or expired. An Admin only.',
    [], { payment_intent: str('The payment intent id (int_...) of the pay link, or the link\'s own id as the "open pay links" answer lists it'), booking: str('The booking number, for example CC-10482 (instead of payment_intent)'), amount_cents: cents('With booking: the amount of the link, when it has more than one open link') }, true)
];
TOOLS.push(...PAY_LINK_TOOLS);

// Release 48 (3013): the Admin's "Let it go" for a main driver with a licence from outside Ontario (an international or
// another province's licence), on one booking. Previewed, then confirmed; logged in the booking history and api_calls.
export const LICENCE_TOOLS: Tool[] = [
  write('licence_let_go', 'Accept a licence from outside Ontario', 'Let the main driver of one booking keep a licence from outside Ontario (international or another province), as the Admin\'s Let it go on the booking page does: the driver moved to additional driver because of that licence is the main driver again for this booking only, and pickup is no longer blocked by it. An Admin only, with the reason. Refused when the booking has no main driver waiting on an Ontario licence.',
    ['booking', 'reason'], { ...booking, reason: str('Why this driver may keep the licence (5 characters or more)') })
];
LICENCE_TOOLS.push(
  // REQ-1531 (7954)
  write('replace_driver', 'Replace an additional driver', 'Put a new additional driver on a booking in place of one who is not coming, before the pickup (Admin > the booking > Documents > Drivers). Needs the new driver\'s full name as on the licence, date of birth, email and mobile: take them from what the renter already sent, and ask only for what is missing. The old driver\'s fees carry over, so the total stays the same unless the new driver\'s age changes the young driver fee; a higher total is refused until the renter said yes (fee_agreed true). The new driver signs from a link by email, and the licence is checked at the handover: never ask for an upload again. The main driver is not replaced here. Say it is done only after this answers ok.',
    ['booking', 'full_name', 'date_of_birth', 'email', 'mobile'], { ...booking, full_name: str('The new driver\'s full name, as on the licence'), date_of_birth: str('YYYY-MM-DD, from the licence'), email: str('The new driver\'s email: they sign with it'), mobile: str('The new driver\'s mobile'),
      old_driver: str('Who is replaced (full name); needed only with two or more additional drivers'), fee_agreed: { type: 'boolean', description: 'true only when the renter agreed to the higher young driver fee' } })
);
TOOLS.push(...LICENCE_TOOLS);

// REQ-1282 (7401): one uploaded document approved or rejected, as the booking's Documents tab does. Never an agent's key.
export const DOCUMENT_REVIEW_TOOLS: Tool[] = [
  write('review_document', 'Approve or reject an uploaded document', 'Approve or reject one document a renter uploaded (the licence front, the licence back, the selfie or a proof of coverage), as Approve and Reject on the booking\'s Documents tab do. upload is its id from get_id_check; only one with status submitted. The driver is verified once the front, the back and the selfie are all approved. A rejection needs the reason, which the renter is emailed. A person decides: refused to an agent\'s key.',
    ['upload', 'approve'], { upload: id('The upload id, from get_id_check'), approve: { type: 'boolean', description: 'true approves, false rejects' }, reason: str('Why it is rejected (the renter sees it); needed to reject') })
];
TOOLS.push(...DOCUMENT_REVIEW_TOOLS);

// Release 48 FE (3193): the return charges of the rental agreement (10.6 to 10.8, 11.6) and the evidence every fee needs (3190).
const cost = { type: 'object', properties: { label: str('What it was: Tow, Impound, Storage, Lockout, Tire, ...'), amount_cents: cents('The actual cost, before HST'), document_id: id('The receipt or invoice (a document of the booking)') } };
export const EVIDENCE_TOOLS: Tool[] = [
  write('add_return_charge', 'Add a return charge', 'Add a charge of the rental agreement after a rental: non_return ($1,000 by default, not back by the final late notice deadline: 10.6), improper_return ($250: wrong_place, keys_not_returned, unlocked, unsecured or unagreed_drop as reason: 10.7), theft_recovery ($1,500: 10.8), tire or roadside (the actual cost plus the $50 administration fee: 11.6; refused for a mechanical fault that is not the renter\'s). Actual costs go in costs as lines at cost with their receipt. HST is added to the charge; it is company revenue. Every line\'s evidence is checked by itself: what is missing makes it "needs evidence" (a To do says what to capture) and it is not charged until attached or overridden by an Admin. An Admin, Finance or Fleet.',
    ['booking', 'kind', 'note'], { ...booking, kind: { type: 'string', enum: ['non_return', 'improper_return', 'theft_recovery', 'tire', 'roadside'] }, reason: str('improper_return: wrong_place, keys_not_returned, unlocked, unsecured or unagreed_drop'),
      note: str('What happened (the renter sees it)'), costs: { type: 'array', items: cost, description: 'The actual costs, each with its receipt' }, mechanical_fault: { type: 'boolean', description: 'tire or roadside: a mechanical fault that is not the renter\'s (then nothing is charged)' },
      police_report: str('theft_recovery: the police report number') }),
  read('fee_evidence', 'Fee evidence', 'Each fee line of a booking with its evidence: what the registry requires (blocks the charge) and gathers (for the dispute pack), what was found by itself (the return time, Tracker readings, notices, photos, receipts) and what is missing, with the line_item_id to attach evidence to.', booking, ['booking']),
  write('attach_fee_evidence', 'Attach fee evidence', 'Attach evidence to a fee line (line: its line_item_id from fee_evidence): kind receipt, invoice, photo, notice, description, note, police_report or damage_closeup, with document_id (a document of the booking), photo_ids or a note. The evidence is checked again; a fee complete after the Check-out statement goes to Finance to bill.',
    ['line', 'kind'], { line: id('The fee line'), kind: str('receipt, invoice, photo, notice, description, note, police_report or damage_closeup'), document_id: id('A document of the booking'), photo_ids: { type: 'array', items: { type: 'string' } }, note: str('A description or note') }),
  write('override_fee_evidence', 'Charge without evidence', 'An Admin charges a fee that waits for evidence without it, with the reason (10 characters or more), kept on the line and in the booking history.',
    ['line', 'reason'], { line: id('The fee line'), reason: str('Why it is charged without its evidence') })
];
TOOLS.push(...EVIDENCE_TOOLS);

// Release 49 (3610): Check e-Transfer. A Sales rep reported that a renter sent an e-Transfer (with a screenshot); Finance or
// an Admin confirms it (recorded as record_payment does, method e_transfer) or sends it back with the reason. Previewed,
// then confirmed; the database (app.api_call, app.etransfer_decide) checks the role and every rule of the payment.
export const ETRANSFER_TOOLS: Tool[] = [
  write('etransfer_check', 'Check an e-Transfer a rep reported', 'Decide a "Check e-Transfer" report (a Sales rep said the renter of a booking waiting for payment sent an e-Transfer, with a screenshot; list_todos queue finance lists them, task etransfer_check): by its number (report, ET-...) or the booking with the open report. decision received records the reported amount by e-Transfer as record_payment does (the rental and fees, the deposit, or both: the deposit part is what is still owed by e-Transfer unless deposit_cents says otherwise), confirms a booking waiting for payment with nothing open, keeps the screenshot as the payment\'s proof and tells the rep. decision not_received sends it back to the rep with the reason; nothing is recorded. reference: the bank\'s e-Transfer reference (empty: the report number). Finance or an Admin, never the rep who reported it. The preview says what would be recorded, or why it cannot be.',
    ['decision'], { report: str('The report number (ET-...) or id'), ...booking, decision: { type: 'string', enum: ['received', 'not_received'] },
      reason: str('not_received: why (5 characters or more; the rep sees it)'), reference: str('The bank\'s e-Transfer reference (optional)'),
      received_on: { type: 'string', format: 'date', description: 'The day it reached the bank (default today)' },
      deposit_cents: cents('A report covering both: the deposit part (default: the deposit still owed by e-Transfer)') })
];
TOOLS.push(...ETRANSFER_TOOLS);

// Release 50 (3800, 3810): sign first. owner_agreements reads each owner's master agreement, title agreement, cars on
// Schedule A and what is missing, with the link to sign; send_owner_agreement_reminder emails (and notifies in-app and by
// push) what waits on the owner; set_onboarding_method corrects a car's method before its Vehicle Schedule is signed.
// The database (app.api_call) decides; the writes are previewed, then confirmed.
export const OWNER_SIGN_TOOLS: Tool[] = [
  read('owner_agreements', 'Owner agreements', 'Each owner\'s master agreement (the Fleet Supplier Lease Agreement or the Vehicle Enrollment Agreement) and Title-Holding and Lease Agreement, with their numbers and status (draft, sent, signed), each car on Schedule A (signed or not, approved, delivered, and why it cannot move yet), what is missing and who it waits on, when a reminder was last sent, and the links (the owner\'s signing page and the Admin owner page). By default the owners with something missing; owner_id for one, query to search by name or email, all for every owner. An Admin.',
    { owner_id: id('One owner'), query: str('A name, corporation or email'), all: { type: 'boolean', description: 'Every owner, not only those with something missing' }, limit: { type: 'integer', minimum: 1, maximum: 200, default: 20 }, include_test: { type: 'boolean' } }),
  read('owner_next_step', 'An owner\'s next step', 'Where one owner stands, exactly as their own page says it: for each car the current step, how many are done, whether it waits on the owner or on CarmaCars and since when, the one next action with why, how long it takes, what to bring and the page to send them to, what comes after, the reminders already sent, and any car still waiting for its terms. Read it before you answer an owner. words is the same as a ready reply: no amounts, nothing to ask them that we already hold.',
    { owner: str('The owner\'s id, or their Messages key o:<id>') }, ['owner']),
  write('send_owner_agreement_reminder', 'Remind an owner to sign', 'Send the owner a reminder (email, in-app notice and push) of what still waits for their signature before their cars can be approved, delivered or rented: the master agreement, the Title-Holding and Lease Agreement, a Schedule A confirmation, or the profile values the agreement needs. Refused when nothing waits on the owner, when they have no sign-in yet, or within 10 minutes of the last one. An Admin, customer service or Fleet.',
    ['owner_id'], { owner_id: id('The owner (owner_agreements lists them)') }),
  write('set_onboarding_method', 'Change a car\'s Onboarding Method', 'Correct a car\'s Onboarding Method (transfer, co_registrant, lease_existing_corporation or lease_new_owner_corporation) after its terms are set and before its Vehicle Schedule is signed, with the reason: the schedule entry, the onboarding plan and the government forms follow, and the agreements and Forms A and B are made again when the owner opens them. Refused once the schedule is signed (that needs a new signed schedule) or for a method the car cannot use. An Admin.',
    ['vehicle_id', 'method', 'reason'], { vehicle_id: id('The car'), method: { type: 'string', enum: ['transfer', 'co_registrant', 'lease_existing_corporation', 'lease_new_owner_corporation'] }, reason: str('Why it changes (5 characters or more)') }),
  read('owner_documents_check', 'Owner document check', 'Everything still inconsistent on the owners\' documents, read from the records they are made of, each with what fixes it: a signing officer title that is a name (title_is_name), a profile the agreement misses values of (profile_missing), no corporation number, an Onboarding Method that does not fit how the car is held (method_mismatch), a Co-Registrant schedule to confirm, a first and last month off the rule of two months of the Insurance Fee (first_last_rule), a value the Vehicle Schedule prints empty (schedule_empty), a signed copy being filed again with the CarmaCars countersignature, HST on an Insurance Fee invoice. With counts by issue and by owner; owner_id for one owner. An Admin.',
    { owner_id: id('One owner') })
];
TOOLS.push(...OWNER_SIGN_TOOLS);

/** price_tax: the server takes 'plus' | 'included'. The first wording of the tool said before_tax / after_tax, so those still work. */
const PRICE_TAX_ALIAS: Record<string, string> = { before_tax: 'plus', after_tax: 'included' };
// ---------------------------------------------------------------- r50 (3870): the evidence of a dispute, read only
// Files (a recording, ID images, a signed agreement, photos) come back as links signed with LINK_SIGNING_KEY that serve the
// file for ten minutes without a staff session (/api/connector/file). Getting a recording or ID images is in the audit log.
const KINDS = ['call', 'sms', 'chat', 'email', 'portal'];
export const EVIDENCE_READ_TOOLS: Tool[] = [
  read('list_comms', 'Calls, texts, chats, emails and portal messages', 'Every call, text, website chat message, email and portal message of a renter, oldest first: give booking (CC-...: its renter, plus anything linked to the booking) or renter (their id, user id, email or phone). Calls: id, direction, from and to, the staff member, start, answer, end, duration, outcome, transcript_text or summary, voicemail and has_recording. Texts and chats: direction, body, time and sender. Emails: subject, template, status, time and body. Portal messages: direction, sender, subject, body and time. Optional from and to (ISO 8601), kinds (call, sms, chat, email, portal). Card and ID numbers are taken out. Pages with cursor (next_cursor), up to 200 a page. Read only.',
    { booking: str('A booking number, for example CC-10482'), renter: str('A renter: their renter id, user id, email or phone'), from: when('From'), to: when('To'),
      kinds: { type: 'array', items: { type: 'string', enum: KINDS }, description: 'Only these: call, sms, chat, email, portal (all by default)' },
      limit: { type: 'integer', minimum: 1, maximum: 200, default: 100, description: 'Items a page (up to 200)' }, cursor: str('The next_cursor of the page before') }),
  read('get_call_recording', 'A call\'s recording', 'One call (its id from list_comms): the full transcript (by line when there is one), the summary, and recording.url, a link to the audio that expires in ten minutes (a Quo call kept at Quo: its own links in provider_recordings). Card and ID numbers are taken out of the transcript. Logged in the audit log. Read only.',
    { call: id('The call id from list_comms') }, ['call']),
  read('get_id_check', 'A booking\'s ID check', 'The ID checks of a booking: each pickup check (time, checker, outcome, the name, number, expiry, face and card results, mismatches), each identity verification (status, method, provider, verified when and by whom, face match) and each upload (licence, selfie, ...) with its review, each with a link to the image that expires in ten minutes. Licence and card numbers are left out. A selfie still waiting holds nothing up (field staff match the face at the handover), so never tell the renter to wait for it. Logged in the audit log. Read only.', booking, ['booking']),
  read('get_renter_rewards', 'A renter\'s Rewards tier and Instant Book', 'One renter (their renter id, user id, email or phone): identity status, whether the profile is complete (legal name, date of birth, home address, mobile, email, verified ID), the Rewards tier, points earned in 12 months, whether Gold is held by the profile, holiday_points_on (the day holiday points were last added, for a greeting that names them), and the Instant Book check with its reason. Logged in the audit log. Read only.',
    { renter: str('A renter: their renter id, user id, email or phone') }, ['renter']),
  read('find_promo_code', 'Look up a discount code', 'One discount or prize code (WIN-...): whether the site takes it now (usable, or problem says why not), what it gives, what it applies to, its last day, for_renter when only one renter may use it, and for a prize the lead who won it and the booking it is on. Give renter for a person who has rented before: some codes work once a renter or on a first rental only. No contact details. Logged in the audit log. Read only.',
    { code: str('The whole code, for example WIN-ABCD-1234'), renter: str('Optional: who wants to use it, by renter id, user id, email or phone') }, ['code']),
  read('get_booking_invoice', 'A booking\'s invoice lines', 'Every line of a booking (not voided): its category (base_rate, add_on, fee, damage, pass_through, ...), the fee, quantity, unit amount, amount, HST and total, the stage and whether it is paid; the rate card applied; and the totals: base rate, add-ons, fees, subtotal, HST and total. Read only.', booking, ['booking'])
];
TOOLS.push(...EVIDENCE_READ_TOOLS);

// REQ-999 (6394): every call, text and email tied to its booking. list_unmatched_comms is the Unmatched list (phone
// conversations and emails tied to nobody); link_comms ties one to a booking, a renter or an owner, moves one call or text
// to another booking, or marks it not a customer. The database decides (app.comms_link); the write is previewed, then confirmed.
export const COMMS_LINK_TOOLS: Tool[] = [
  read('list_unmatched_comms', 'Unmatched calls, texts and emails', 'Phone conversations (a number on no renter, owner, lead or staff member: id, number, name, last time, last message, calls and texts) and emails received at the company inboxes (id, from, name, subject, preview, received) from the last days (default 30, up to 90) that are tied to nobody, not automatic and not marked not a customer (job applicants, toll-free business numbers and numbers that only got a sign-in code are left out). With id: that one conversation\'s calls and texts (newest first, up to 200: direction, time, text, voicemail, summary, booking), to read before tying it. Tie each with link_comms. filed (Admins): supplier receipts, payment problems, insurer and automatic emails that filed themselves, and where. Card and ID numbers are taken out. Read only.',
    { days: { type: 'integer', minimum: 1, maximum: 90, default: 30, description: 'How many days back (default 30)' }, id: id('A conversation from this list: its calls and texts') }),
  write('link_comms', 'Tie a call, text or email to a booking', 'kind thread (a phone conversation from list_unmatched_comms, or any conversation): ties the number to the booking\'s renter (or a renter, or an owner) and moves its calls and texts that had no booking, or the old one, to the booking. kind activity (one call or text, its id from list_comms): moves it to another booking. kind email (an email received, its id from list_unmatched_comms or list_comms): ties it to the booking, renter or owner. dismiss true with a reason marks a conversation or an email not a customer (it leaves the list). supplier (a name) with kind email: the sender is a supplier; their receipts go to Vendor invoices to sort now and from then on. Give booking (CC-...), or renter (their id, user id, email or phone), or owner_id. In the audit log.',
    ['kind', 'id'], { kind: { type: 'string', enum: ['thread', 'activity', 'email'] }, id: id('The conversation, call or text, or email'), booking: str('A booking number, for example CC-10482'),
      renter: str('A renter: their renter id, user id, email or phone'), owner_id: id('An owner'), dismiss: { type: 'boolean', description: 'Mark it not a customer (with reason)' },
      reason: str('dismiss: why (spam, a wrong number)'), supplier: str('kind email: the sender is this supplier') })
];
TOOLS.push(...COMMS_LINK_TOOLS);

// REQ-523 (7042): answer a text from the connector. One text from the company's Quo number to one number, as the Admin's own
// reply (the phone inbox's checks and the contact guard); previewed, then confirmed; the phone job sends it through Quo.
export const TEXT_TOOLS: Tool[] = [
  write('send_text', 'Send a text', 'Send one text from the company number to one phone number, as your own reply. by whatsapp sends it on WhatsApp, to somebody we know or who wrote to us (a text when it is not delivered); otherwise it goes the way they last wrote, WhatsApp or text, and goes_by says which. Read the conversation first (list_comms, list_unmatched_comms). Never put a phone number or email address other than our own in it. A number that opted out, phones turned off or a text over 1,600 characters is refused. Optional booking (CC-...) ties it to that booking. In the audit log.',
    ['to', 'body'], { to: str('The phone number, for example 416-555-0100'), body: str('The text, at most 1,600 characters'), by: { type: 'string', enum: ['text', 'whatsapp'], description: 'whatsapp: only when they ask for WhatsApp, or a text did not reach them. Refused: send a text, never both' }, booking: str('A booking number, for example CC-10482'), promise_approved: str('Only for a text that promises free days, a paused or waived charge, a credit or a refund, which is refused otherwise (REQ-1409): who of the owners approved this exact thing, when and in what words. Never from an agent'), why_not_agent: str(WHY_NOT_AGENT) })
];
TOOLS.push(...TEXT_TOOLS);

// Release 50 (4500): the weekly townhall. townhall_status reads it (the next meeting in Toronto time, the call link, this
// week's deck, the active staff on the deck and those missing from it, the reminders, the field-call slots of the hour before);
// the two writes are previewed, then confirmed. The database (app.api_call) decides and logs each call in api_calls.
export const TOWNHALL_TOOLS: Tool[] = [
  read('townhall_status', 'Townhall status', 'The weekly townhall: the next meeting (date and time, Toronto), whether it is cancelled, whether the call link is set and the link, whether this week\'s deck is built (when, its slide count and titles, the notes on it), which active staff are featured on the deck (the "team this week" slide) and which are MISSING from it (every staff member is featured), the reminders scheduled and sent for the next meeting, and the field-call interview slots of the hour before. Read only.'),
  write('townhall_set_call_url', 'Set the townhall link', 'Set the weekly townhall\'s meeting link (https only), as Admin > Settings saves it: the Join button on every staff portal and the check-in reminders open it.',
    ['url'], { url: str('The meeting link, starting with https://') }),
  write('townhall_rebuild_deck', 'Rebuild the townhall deck', 'Rebuild this week\'s townhall deck now from live data, with the function the Sunday-night job uses (app.townhall_build); every slide is made again, adding any staff member missing from the team slide, and the notes already added are kept.',
    [], {})
];
TOOLS.push(...TOWNHALL_TOOLS);

// Release 50 (4701): the site's errors, read only. site_errors groups the browser's and the server's errors (client_errors,
// kind server since 4701) by page and message; site_health is the site checks and the data health problems;
// search_console_issues is what the Search Console sync stored. The database (app.api_call) decides and logs each call.
export const ERROR_TOOLS: Tool[] = [
  read('site_errors', 'Site errors', 'The errors of the last hours (24 by default, up to 720), grouped by page (ids shown as :id) and message: the count, the people, first and last seen, the kinds (server: the server failed the request; crash: the page broke in the browser; network, transition, stale_build, translation, foreign: noise; load_test: caused by our own load test) and the viewers\' roles (admin, staff:sales, field, owner, renter, visitor). Emails, phone numbers, ids and tokens are masked. Read only.',
    { hours: { type: 'integer', minimum: 1, maximum: 720, description: 'How many hours back (24 by default)' },
      kind: { type: 'string', enum: ['real', 'all', 'server', 'crash', 'network', 'transition', 'stale_build', 'translation', 'foreign', 'load_test'], description: 'Which errors (real: server and crash, the default)' },
      path: str('Only pages starting with this path, for example /staff'), limit: { type: 'integer', minimum: 1, maximum: 500, description: 'At most this many groups (100 by default)' } }),
  read('site_health', 'Site health', 'The site checks that are not ok or failed in the last 24 hours (page, status, HTTP code, since when, the advice), how many are ok, and the data health problems of the last run (each with its count and where to fix it). Read only.'),
  read('search_console_issues', 'Search Console issues', 'What the Search Console sync stored: the pages Google reports with an error (server error 5xx, not found 404, soft 404, redirect error, blocked, crawl anomaly) with their state, sitemap and last crawl; the other pages not indexed, counted by state; the sitemaps with errors, warnings, still pending or not read for 7 days; and the last coverage summary. Read only.',
    { limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'At most this many error pages (200 by default)' } })
];
TOOLS.push(...ERROR_TOOLS);

// R51 (5211, REQ-140): the site's visitors week by week, read only. The database (app.api_call) decides and logs each call.
export const VISITOR_TOOLS: Tool[] = [
  read('visitor_weeks', 'Visitors by week', 'The site\'s last 7 and last 30 days (counted back from today), then visitors week by week (weeks start Monday, Toronto), newest first, the current week marked in progress: visits, new and returning visits, unique browsers (null before the kept visits), page views, sign-ups, requests, bookings and contacts. Bots and staff are left out. Read only.',
    { weeks: { type: 'integer', minimum: 1, maximum: 156, description: 'How many weeks back, this week included (12 by default)' } }),
  // REQ-162 (5830): monthly active users in one call
  read('visitor_active_users', 'Monthly active users', 'Unique visitors of the last 30 Toronto days (each browser once, not a sum of weeks; bots and staff left out) and the signed-in users active in the same 30 days, by renters, owners and staff, with the total. Read only.', {})
];
TOOLS.push(...VISITOR_TOOLS);

// Release 50 (4800): self-healing, read only. The incidents the site saw (open, healing, healed or escalated) with what it
// tried and whether the check after each fix found the problem gone, the fix library with each fix's success and failure
// counts, the whitelisted actions and what the heal agent on the server last reported. The database (app.api_call) decides
// and logs each call.
export const HEAL_TOOLS: Tool[] = [
  read('heal_status', 'Self-healing status', 'What the site fixed by itself and what it escalated: the incidents (escalated first, then healing, open, and those healed in the last 7 days), each with its source (uptime, data_health, site_error, gsc, cron, queue, server), what was tried, the result and whether the check after it found the problem gone; the fix library (each playbook\'s signature, whitelisted action, enabled, successes and failures, why it was switched off); the whitelisted actions; the server as the heal agent last reported it (the build, the last deploy, health, disk, certificates); and the search engine crawlers (REQ-785: verified Google and Bing answers in 24 hours by engine with busy, app not answering, page errors, gave up and slow counts, Googlebot by day for 14 days, the pages that failed a crawler). Money is never fixed automatically. Read only.',
    { limit: { type: 'integer', minimum: 1, maximum: 200, description: 'At most this many incidents (40 by default)' } })
];
TOOLS.push(...HEAL_TOOLS);

// r50 hotfix 2 (5160): the searches Google showed the site for, read only, for keyword research through the connector
// (the gsc workflow stores the top 5,000 searches and pages of the last 28 settled days). The database decides and logs.
export const GSC_TOOLS: Tool[] = [
  read('search_console_queries', 'Search Console searches', 'The searches Google showed carmacars.ca for over the last 28 settled days, with clicks, impressions, click rate and average position, and the pages with the most impressions; optionally only those containing a word (contains). Searches only, no person. Read only.',
    { limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'At most this many searches and pages each (200 by default)' }, contains: str('Only searches and pages containing this text, for example "tracker"') })
];
TOOLS.push(...GSC_TOOLS);

// REQ-1188, REQ-1182 (7430): the weekly check of the 30 accident questions, and which AI and search bots read the site
export const AI_ANSWER_TOOLS: Tool[] = [
  read('ai_answers', 'AI answers and AI bots', 'How often AI engines name CarmaCars for the 30 accident questions, by week and engine for 12 weeks (asked, cited), and each AI and search bot\'s visits of the last 7 days: answers, good answers (ok: not an error or a missing page), server errors and the last visit. Read only.'),
  write('record_ai_answers', 'Record an AI answer check', 'Record one run of the 30 accident questions on one engine, as Admin > Settings > Search > AI answers does: cited lists the numbers of the questions whose answer named CarmaCars or linked carmacars.ca (empty when none did). Only after every question 1 to checked was really asked. The same engine and day again replaces the run.',
    ['engine', 'cited', 'checked'], { engine: { type: 'string', enum: ['chatgpt', 'gemini', 'perplexity', 'claude', 'brave'] },
      cited: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 30 }, maxItems: 30, description: 'The question numbers whose answer named us' },
      checked: { type: 'integer', minimum: 1, maximum: 30, description: 'How many questions were asked, from number 1' }, day: date('The day it was run, today by default') })
];
TOOLS.push(...AI_ANSWER_TOOLS);

// REQ-1331, REQ-1332, REQ-1334 (7545): the business listings, the posts for renter searches and the monthly backlink report
export const PRESENCE_TOOLS: Tool[] = [
  read('web_presence', 'Web presence', 'Marketing > Web presence: details (the exact name, address, phone, hours and description every listing must show), targets (each listing, directory and backlink with its status, live address, the last check and due: true when it needs this week\'s check), phrases (the 20 renter searches with their Google position and whether ChatGPT and Google\'s AI name us), the weekly log and the monthly reports. With phrase (1 to 20): also that search\'s LinkedIn, Gamma and Reddit posts in full. Read only.',
    { phrase: { type: 'integer', minimum: 1, maximum: 20, description: 'A renter search\'s number, for its posts' } }),
  write('record_web_presence', 'Record a listing', 'Record what happened with one listing, link or post, as Marketing > Web presence > Record does. A check of a live one, after really opening its page and comparing it with details: same, differs, no_link (our link is gone) or gone (the page is gone); anything but same needs a note saying what is wrong and puts a To do on Admin. Or its state: live (with live_url, only once the page is up), not_live, owner (needs the owner\'s account), declined. It posts and creates nothing on another site.',
    ['id', 'outcome'], { id: str('The target\'s id from web_presence'), outcome: { type: 'string', enum: ['same', 'differs', 'no_link', 'gone', 'live', 'not_live', 'owner', 'declined'] },
      live_url: str('With live: the page\'s address, https'), note: str('What is wrong, or a short note, at most 500 characters') }),
  write('record_phrase_answers', 'Record the renter searches', 'Record one run of the 20 renter searches (web_presence phrases) on one engine: named lists the numbers of the searches whose answer named CarmaCars or linked carmacars.ca (empty when none did). Only after every search 1 to checked was really asked. The same engine and day again replaces the run.',
    ['engine', 'named', 'checked'], { engine: { type: 'string', enum: ['chatgpt', 'google'] },
      named: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 20 }, maxItems: 20, description: 'The search numbers whose answer named us' },
      checked: { type: 'integer', minimum: 1, maximum: 20, description: 'How many searches were asked, from number 1' }, day: date('The day it was run, today by default') })
];
TOOLS.push(...PRESENCE_TOOLS);

// REQ-1562 (8015): letters to the press and to businesses. The site reads the page itself and sends; the switch is an Admin's, on the page.
export const OUTREACH_TOOLS: Tool[] = [
  read('outreach', 'Outreach', 'Marketing > Outreach: kinds (press, rental_company, car_owner, body_shop) with who to look for, wanted (how many more to find) and the counts; stories (the suggested articles for the press); contacts (the businesses already on the list: never add one twice) with their status and why one was held. Read only.'),
  write('outreach_add', 'Add a business to write to', 'Add one business for outreach, after opening its own website. The site then reads page_url itself: the address must be visible there, with no note against such email, and we must not know the business already; else it is held with the reason. The letter is fixed, its first line too: you only choose which one fits. This sends nothing by itself.',
    ['kind', 'organization', 'email', 'page_url', 'opening'], { kind: { type: 'string', enum: ['press', 'rental_company', 'car_owner', 'body_shop'] }, organization: str('Its name as its website shows it'),
      email: str('The address exactly as the page shows it. Never guessed'), page_url: str('The page on the business\'s own website that shows the address, https'),
      opening: { type: 'integer', minimum: 1, maximum: 9, description: 'The number of the line in openings of this kind (from outreach, the first is 1) that is true for this business' }, story: str('For press: the slug of the story that fits their readers'),
      person: str('A name only when the page shows it beside this address'), role: str('What the page says the address is for, for example "News tips"'), city: str('Its city') }),
  write('outreach_record', 'Record an outreach result', 'Record what came of one outreach contact: published (with published_url, after opening the article), declined, close (never write to them) or note.',
    ['id', 'outcome'], { id: str('The contact\'s id from outreach'), outcome: { type: 'string', enum: ['published', 'declined', 'close', 'note'] }, published_url: str('With published: the address of the article, https'), note: str('A short note, at most 500 characters') })
];
TOOLS.push(...OUTREACH_TOOLS);

// Release 50 (5060): Admin > Company documents, Admins only. list_company_documents reads every kind with each document's
// versions, its state and its signers (never a body or a storage path). company_document_upload adds a document or its next
// version: a PDF (pdf_base64, under 15 MB; the web layer checks and stores the bytes) or a text to sign (body_md with
// {{placeholders}}, signers, fields). company_document_fields sets the fill-ins until the first signature. When every
// fill-in is there the text is rendered and each signer is asked to sign in Admin. The database (app.api_call) decides and
// logs each call; the bytes and the body are never logged, only their fingerprint.
export const COMPANY_DOC_KINDS = ['shareholder_agreement', 'articles', 'franchise_agreement', 'insurance_policy', 'lease', 'other'] as const;
export const COMPANY_DOC_TOOLS: Tool[] = [
  read('list_company_documents', 'List company documents', 'CarmaCars\'s own corporate documents in Admin > Company documents (Admins only), by kind (shareholder agreement, articles of incorporation, franchise agreement, insurance policy, lease, other): each document\'s id, title, notes, its latest version (a PDF, or a text to sign: draft, waiting for signatures or signed, with its signers, its placeholders and the fill-ins still missing) and every earlier version. Never the text or the file. Read only.'),
  write('company_document_upload', 'Upload a company document', 'Add a document to Admin > Company documents, or its next version when a document of that kind and title is there already (every version is kept). Give either pdf_base64 (a finished or signed PDF, under 15 MB) or body_md (the text to sign, in Markdown, with fill-ins written as {{name}}) with signers and fields. A text to sign is sent to its signers (an in-app notice and an email) as soon as every fill-in has a value; until then set them with company_document_fields. Only Admins can see it, and only the signers named can sign it, in Admin.',
    ['title', 'kind'],
    { title: str('The document\'s name, 3 to 120 characters, for example "Shareholder Agreement"'), kind: { type: 'string', enum: [...COMPANY_DOC_KINDS], description: 'What it is' },
      pdf_base64: str('The PDF, base64 (under 15 MB). Leave out when giving body_md'), body_md: str('The text to sign, in Markdown (headings, lists, tables, **bold**); fill-ins as {{name}}. Leave out when giving pdf_base64'),
      signers: { type: 'array', minItems: 1, maxItems: 10, description: 'With body_md: who signs, each an active Admin, in order', items: { anyOf: [{ type: 'string', format: 'email' },
        { type: 'object', additionalProperties: false, required: ['email'], properties: { email: { type: 'string', format: 'email' }, role: str('The role printed in the signature block, for example "Principal of Side A, and for Holdco A"'), name: str('The person signing, when two people sign from one shared Admin login (each gets their own name; each gives a personal email when signing)') } }] } },
      fields: { type: 'object', additionalProperties: { type: 'string' }, description: 'With body_md: the fill-ins, placeholder name to value, for example {"holdco_a": "Example Holdings Inc."}' },
      notes: str('Notes kept with the document (for a new version: what changed)') }),
  write('company_document_fields', 'Set a company document\'s fill-ins', 'Set the fill-ins (the {{placeholders}}) of the latest version of a text to sign in Admin > Company documents, until the first signature (after it, a change is a new version through company_document_upload). An empty value removes one. When every fill-in has a value the text is rendered and each signer is asked to sign; a version already sent is withdrawn and sent again.',
    ['document', 'fields'],
    { document: { type: 'string', format: 'uuid', description: 'The document\'s id, from list_company_documents' }, fields: { type: 'object', additionalProperties: { type: 'string' }, description: 'Placeholder name to value' } })
];
TOOLS.push(...COMPANY_DOC_TOOLS);

// r50 hotfix 2 (5120): Insurance replacements end to end, for an Admin, Finance or customer service (money: Finance or an
// Admin), as the Insurance replacements page does them. Each write is run and rolled back for the preview (the preview shows
// the outcome or the refusal), then confirmed. The database (app.api_call) decides and logs each call.
const insBooking = { booking: str('The booking number, for example CC-10482') };
const insLine = { type: 'object', additionalProperties: false, required: ['description'], properties: {
  description: str('What the line is, for example "Replacement rental" or "Winter tire fee"'), quantity: { type: 'number', description: 'Days or quantity' },
  rate_cents: { type: 'integer', description: 'The rate a day or a unit, in cents' }, amount_cents: { type: 'integer', description: 'The amount in cents (empty: quantity times rate)' },
  taxable: { type: 'boolean', description: 'HST applies (true by default)' } } };
const insClaim = { claim_number: str('The claim number'), insurer_id: id('The insurer, from list_insurer_rentals'), insurer_name: str('The insurer\'s name (added when it is new)'),
  adjuster_name: str('The adjuster'), adjuster_email: { type: 'string', format: 'email' }, adjuster_phone: str('The adjuster\'s phone'),
  authorized_days: { type: 'integer', minimum: 0, maximum: 400, description: 'Days the insurer authorized' } };
const insCar = { type: 'object', additionalProperties: false, required: ['year', 'make', 'model'], description: 'A car not in the fleet (it never shows in the fleet, on a calendar or to an owner)',
  properties: { year: { type: 'integer' }, make: str('Make'), model: str('Model'), plate: str('Plate, when known (REQ-601)') } };
// REQ-1206 (7261): what the insurer authorized apart from the car driven; REQ-1207 (7262): the claim's other fields
const insAuthVehicle = { authorized_vehicle: str('The vehicle the insurer authorized when it is not the car driven, for example "2023 Audi Q7 or similar" (empty clears it)'),
  authorized_class: str('The car class the insurer authorized (its rate sheet row; empty: the class of the car driven)') };
const insClaimExtra = { insurer_phone: str('The insurer\'s claims phone (saved on the insurer)'), at_fault: { type: 'string', enum: ['yes', 'no', 'unknown', ''], description: 'The renter at fault (empty clears it)' },
  claim_outcome: { type: 'string', enum: ['repair', 'write_off', ''], description: 'The renter\'s own car: repaired or written off (empty clears it)' },
  rental_budget_cents: cents('The policy\'s rental budget, HST included (Finance, customer service or an Admin)') };
export const INSURANCE_TOOLS: Tool[] = [
  read('list_insurer_rentals', 'Insurance replacements', 'Every rental an insurer pays for (Insurance replacements): booking, claim, insurer, adjuster, renter, car (outside_fleet: typed in), dates, days, stage (upcoming, on_rent, returned, invoiced, negotiating, approved, paid, written_off), off the calendar or not, the invoice with its versions, billed, approved, paid, balance, written off and aging in days; the totals (outstanding, over 30 and 60 days, to invoice) and the insurers with their ids. Filter by query (claim, booking, renter, insurer, adjuster or plate), stage, aging (at least that many days outstanding). Read only.',
    { query: str('Claim, booking, renter, insurer, adjuster or plate'), stage: { type: 'string', enum: ['upcoming', 'on_rent', 'returned', 'invoiced', 'negotiating', 'approved', 'paid', 'written_off'] },
      aging: { type: 'integer', minimum: 1, maximum: 999, description: 'Outstanding at least this many days' }, limit: { type: 'integer', minimum: 1, maximum: 500 } }),
  read('get_insurer_rental', 'One insurance replacement', 'One insurance replacement by booking number: the booking, the claim and adjuster, the renter, the car, the invoice (its status, its working copy: the next version\'s lines, HST, notes, dates and bill-to), what the booking\'s figures give now (from_booking), every version sent (estimate or invoice, as sent, with its PDF at /files/insurer_invoice/<invoice id>:v<version>), the payments and the history, and rates (REQ-975): what the insurer authorized (rate, days, total, day, reference), what is entered and billed (the invoice\'s rental line), the difference with above_authorized, and every authorization. Read only.', insBooking, ['booking']),
  write('insurer_rental_create', 'Add an insurance replacement', 'Add a rental an insurer pays for, as Insurance replacements > Add does. Needed: renter_name, the insurer (insurer_id or insurer_name), claim_number, pickup_at and return_at, and the car: vehicle_id (a car of the fleet) or car {year, make, model, plate when known} (a car not in the fleet). Dates may be in the past: the rental stays open until its return is recorded. A total (total_cents) may be given instead of daily_rate_cents. The renter\'s phone and email are optional (without an email the renter gets nothing). bypass: off the calendar and owner notices (always for a car not in the fleet; false by default for a fleet car). from_booking: a request or an unpaid offer (booking number) to switch to this insurance replacement: the renter, car and dates left out come from it, and it closes without telling the renter (REQ-994). authorized_vehicle and authorized_class: what the insurer authorized when it is not the car driven (REQ-1206). insurer_phone (saved on the insurer), at_fault, rental_budget_cents (REQ-1207). Finance and the Admins are told.',
    ['renter_name', 'claim_number', 'pickup_at', 'return_at'],
    { renter_name: str('The renter\'s full name'), renter_phone: str('Optional'), renter_email: { type: 'string', format: 'email', description: 'Optional' }, ...insClaim,
      pickup_at: when('Pickup'), return_at: when('Return'), vehicle_id: id('A car of the fleet (list_cars)'), car: insCar,
      daily_rate_cents: cents('What the insurer pays a day (empty: its rate sheet)'), total_cents: cents('The rental total instead of a daily rate (a car not in the fleet keeps it to the cent; a fleet car gets it over the days as its rate)'), pays: { type: 'string', enum: ['insurer', 'split'], description: 'insurer: the rental and the fees; split: the rental only' },
      bypass: { type: 'boolean', description: 'Off the calendar and owner notices' }, notes: str('Notes'), draft_id: id('An unfinished rental it finishes'),
      from_booking: str('A request or an unpaid offer (its booking number) this rental replaces: it closes, the renter is told nothing about it'), ...insAuthVehicle, ...insClaimExtra }),
  write('insurer_rental_update', 'Change an insurance replacement', 'Change a rental an insurer pays for: the claim, the insurer, the adjuster, the days authorized, the renter\'s phone and email, the notes, bypass (off the calendar and owner notices; a car not in the fleet is always off), and car {year, make, model, plate} for a car not in the fleet, and the claim status (call_back, email_sent, negotiating, cheque_mailed, paid; empty clears it) with a note, add_note (a note kept with its date and author), cheque_mailed_on (the day the insurer mailed its cheque; empty clears it) and cheque_arrived_on (Finance or an Admin: records the cheque as a payment on the sent invoice, cheque_amount_cents default the balance, cheque_reference; the status becomes paid once the invoice is paid in full; paid never closes the rental), and the authorization (REQ-975): authorized_daily_rate_cents, authorized_on, authorization_reference, authorization_note; a new rate or new days adds a line to the authorization history (record_authorization: true adds one even when they stay). REQ-1206: authorized_vehicle and authorized_class (what the insurer authorized; the invoice, estimate and insurer emails name it; a change adds an authorization line), and vehicle_id: the car of the fleet the renter drives (the rental moves to it from pickup, its owner is paid; a car typed in becomes the vehicle authorized; bypass optional). REQ-1279: driven_from with vehicle_id when the renter changed cars part way: the rental keeps its car until that day and has vehicle_id from it, each owner is credited for their own days, and the vehicle authorized, the rate and the invoice stay; vehicle_id without driven_from takes a recorded change back. REQ-1207: adjuster_id (a saved adjuster), insurer_phone, at_fault, claim_outcome, rental_budget_cents. Only what is given changes.',
    ['booking'], { ...insBooking, ...insClaim, renter_phone: str('The renter\'s phone'), renter_email: { type: 'string', format: 'email' }, notes: str('Notes'), bypass: { type: 'boolean' }, car: insCar,
      claim_status: { type: 'string', enum: ['call_back', 'email_sent', 'negotiating', 'cheque_mailed', 'paid', ''], description: 'Where the claim stands (REQ-605, REQ-859); empty clears it' }, claim_status_note: str('A note with the status (500 characters at most)'),
      add_note: str('A note on the rental (2000 characters at most)'), cheque_mailed_on: { type: 'string', description: 'The day the cheque was mailed (yyyy-mm-dd); empty clears it' }, cheque_arrived_on: { type: 'string', format: 'date', description: 'The day the cheque arrived: records it as a payment (Finance or an Admin)' },
      cheque_amount_cents: cents('The cheque amount (default: the balance of the sent invoice)'), cheque_reference: str('The cheque number'),
      authorized_daily_rate_cents: cents('The rate a day the insurer authorized (REQ-975)'), authorized_through: { type: 'string', format: 'date', description: 'The last day the insurer covers, as they said it: needed with new authorized_days; the renter is told this day (REQ-1496)' },
      authorized_on: { type: 'string', format: 'date', description: 'The day the insurer authorized it (default today; never in the future)' },
      authorization_reference: str('The insurer\'s authorization reference'), authorization_note: str('A note on the authorization'), record_authorization: { type: 'boolean', description: 'Add an authorization line even when the rate and days stay' },
      ...insAuthVehicle, ...insClaimExtra, vehicle_id: id('The car of the fleet the renter drives (list_cars): the rental moves to it, its owner is paid (REQ-1206)'),
      driven_from: str('With vehicle_id: the day the renter got that car (yyyy-mm-dd, counted from the pickup\'s time of day; or a date and time), after the pickup and not in the future. Empty: the car since pickup; after a change recorded on a day, the car before it takes that change back (REQ-1279)'), driven_reason: str('Why the car changed (kept with the change)'),
      adjuster_id: id('A saved adjuster of the insurer: fills the name, email and phone'),
      hold: str('Why nothing may go to the insurer now (5 to 300 characters): every invoice, estimate, fax and adjuster email of this rental is refused until an Admin lifts it on the rental\'s page; this tool cannot lift it (REQ-1549)'),
      car_told: str('Only when the insurer was really told which car was driven: the cars driven exactly as car_check.driven in get_insurer_rental has them, joined with ", ". It lets the invoice go out while the insurer\'s paperwork names another car. An instruction to bill another car is not this (REQ-1545)'),
      car_told_how: str('With car_told: the email or call in which the insurer was told, and who was told'), car_told_on: { type: 'string', format: 'date', description: 'With car_told: the day they were told (default today)' } }),
  write('insurer_rental_extend', 'Extend an insurance replacement', 'Move the return of a rental an insurer pays for when the insurer authorizes it: applied at once (refused when the car is not available and the rental is on the calendar). Nothing is charged to the renter; the invoice\'s next version takes the new figures. Each extension adds a line to the authorization history (REQ-975), with what the insurer authorized with it.',
    ['booking', 'return_at'], { ...insBooking, return_at: when('The new return'), reason: str('Why, for example "Insurer approved 3 more days"'),
      authorized_days: { type: 'integer', minimum: 1, maximum: 400, description: 'The days authorized in all (empty: the days of the new dates when more)' }, daily_rate_cents: cents('The rate a day authorized (empty: unchanged)'),
      authorized_through: { type: 'string', format: 'date', description: 'The last day the insurer covers (empty, with no authorized_days: the day of the new return)' },
      authorized_on: { type: 'string', format: 'date', description: 'The day the insurer authorized it (default today)' }, authorization_reference: str('The insurer\'s authorization reference') }),
  write('insurer_invoice_edit', 'Edit an insurer invoice', 'Edit the next version of the invoice of a rental an insurer pays for (made when there is none): lines [{description, quantity, rate_cents, amount_cents, taxable}] (the winter tire fee and any fee is a line), hst_cents (null: 13% of the taxable lines), notes, period_start, period_end, invoice_date, due_date, claim_number, bill_to {name, attention, email, address}; from_booking: true starts from the booking\'s figures now. A version already sent never changes: the insurer owes it until the next one is sent (insurer_invoice_send).',
    ['booking'], { ...insBooking, lines: { type: 'array', items: insLine, maxItems: 60 }, hst_cents: { type: ['integer', 'null'], minimum: 0 }, notes: str('Printed on the invoice'),
      period_start: { type: 'string', format: 'date' }, period_end: { type: 'string', format: 'date' }, invoice_date: { type: 'string', format: 'date' }, due_date: { type: 'string', format: 'date' },
      claim_number: str('The claim number printed'), bill_to: { type: 'object', additionalProperties: false, properties: { name: str('Bill to'), attention: str('Attention'), email: { type: 'string', format: 'email' }, address: str('Address') } },
      from_booking: { type: 'boolean' } }),
  write('insurer_invoice_send', 'Send an insurer invoice or estimate', 'Send the next version of the invoice of a rental an insurer pays for, as many times as needed: kind invoice (what the insurer owes from then on) or estimate (bills nothing). email true (default): emailed as Blind Spot Car Rental to the bill-to email, else the adjuster\'s, else the insurer\'s billing email, with a link to that version\'s PDF; false: recorded as sent another way. Finance or an Admin.',
    ['booking'], { ...insBooking, kind: { type: 'string', enum: ['invoice', 'estimate'] }, email: { type: 'boolean' } }),
  write('insurer_money', 'Record an insurer\'s approval, payment or write-off', 'On the sent invoice of a rental an insurer pays for: action payment (amount_cents, method cheque, e_transfer or direct_deposit, reference, received_on), approved (amount_cents the adjuster approved, note), negotiating (note: what is disputed; negotiating false ends it), write_off (reason: what is left unpaid is written off) or undo_write_off (reason: the invoice is owed again). A payment never emails the insurer (no receipt to any insurer: REQ-1009). settle_draft true: the insurer paid an invoice never sent; the draft becomes the invoice, marked as sent another way (nothing emailed), then the payment is recorded (REQ-1009). Finance or an Admin.',
    ['booking', 'action'], { ...insBooking, action: { type: 'string', enum: ['payment', 'approved', 'negotiating', 'write_off', 'undo_write_off'] }, amount_cents: { type: 'integer', minimum: 0 },
      method: { type: 'string', enum: ['cheque', 'e_transfer', 'direct_deposit'] }, reference: str('Cheque or transfer number'), received_on: { type: 'string', format: 'date' },
      note: str('A note (negotiating: what is disputed)'), reason: str('Why it is written off'), negotiating: { type: 'boolean' },
      settle_draft: { type: 'boolean', description: 'The invoice was never sent: freeze the draft as the invoice without emailing it, then record the payment' },
      client_id: str('Optional: any id of 8 to 120 characters for this one request; the same id again records nothing more and returns the first result') }),
  // REQ-1495 (7901): the customer service agent after each call with an insurer; the database looks every quote up in the transcript
  write('insurer_call_record', 'Record a call or an email of an insurer', 'After a call with an insurer (get_call_recording) or an email from one: give call or email, and one entry in claims for each claim talked about, with only what the insurer clearly said and its exact words from the transcript or the email in quotes. The database looks each quote up in what the insurer said, then saves the days, rate and fees on the rental and its draft invoice, with the call or email as the source. A quote that is not there, a sent invoice, a newer authorization, a rate we refused or anything in unclear goes on one To do. Nothing is sent to the insurer or the renter by this tool.',
    ['claims'], { call: { type: 'string', format: 'uuid', description: 'The call id' }, email: { type: 'string', format: 'uuid', description: 'The email id, in place of call (REQ-1545)' }, unclear: str('Something on the call that belongs to no claim of ours and needs a person'),
      claims: { type: 'array', maxItems: 20, description: 'Empty when no claim of ours was talked about', items: { type: 'object', additionalProperties: false, required: ['booking'], properties: { ...insBooking,
        daily_rate_cents: cents('The rate a day the insurer authorized'), vlf_cents: cents('The licence fee (VLF) a day'), winter_cents: cents('Winter tires a day'), ldw_cents: cents('LDW or CDW a day'),
        through: { type: 'string', format: 'date', description: 'The last day the insurer authorized. The transcript writes a spoken date month first, and its year can be wrong: 01/05/2026 said on Dec 31, 2026 is 2027-01-05' }, days: { type: 'integer', minimum: 1, maximum: 200, description: 'The days in all, only when a number of days was said' },
        delivery_covered: { type: 'boolean', description: 'false: the insurer does not pay for delivery' }, at_fault: { type: 'string', enum: ['yes', 'no', 'unknown'], description: 'Only when they spoke about fault' },
        stated_total_cents: cents('The total with HST, when one was agreed on the call'),
        quotes: { type: 'object', additionalProperties: false, description: 'The exact words from the transcript for each figure given', properties: { rate: str('For daily_rate_cents'), vlf: str('For vlf_cents'), winter: str('For winter_cents'),
          ldw: str('For ldw_cents'), through: str('For through'), days: str('For days'), delivery: str('Our question and their answer about delivery'), at_fault: str('For at_fault') } },
        note: str('What else they said about this claim, for the rental\'s notes'), call_back: str('Who has to be called back, the extension, and what to ask'), unclear: str('What was unclear or conflicts with our records, as one question'), settled: { type: 'boolean', description: 'true: the insurer settled on this call what an earlier call left open, and no figure changes' } } } } })
];
TOOLS.push(...INSURANCE_TOOLS);

/** REQ-1071: whether a call asks to confirm. The database reads confirm as text, so "true", "yes" and 1 confirm too: anything
 *  but a plain no counts, or an agent held to previews could confirm. */
export function asksConfirm(args: unknown): boolean {
  const c = (args as { confirm?: unknown } | null | undefined)?.confirm;
  return !(c === undefined || c === null || c === false || c === 'false');
}

export function normalizeToolArgs(args: unknown, tool?: string): unknown {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args;
  let a = args as Record<string, unknown>;
  const t = typeof a.price_tax === 'string' ? PRICE_TAX_ALIAS[a.price_tax.trim().toLowerCase()] : undefined;
  if (t) a = { ...a, price_tax: t };
  // REQ-1289: price fields (and, on send_offer, the car) given at the top level go where the database reads them
  if (tool === 'send_offer' || tool === 'revise_offer') {
    const keys: string[] = [...OFFER_PRICE_KEYS, ...(tool === 'send_offer' ? ['vehicle_id'] : [])].filter((k) => k in a);
    if (keys.length) {
      const changes = { ...(a.changes as Record<string, unknown> | undefined), ...Object.fromEntries(keys.map((k) => [k, a[k]])) };
      a = { ...Object.fromEntries(Object.entries(a).filter(([k]) => !keys.includes(k))), changes };
    }
  }
  return a;
}

// r50 hotfix2 (5112): one Program or Site setting by its key, as Admin > Settings saves it; secrets and bank details refused
export const SETTING_TOOLS: Tool[] = [
  write('set_setting', 'Change one setting', 'Change one of the Program settings the connector may change: offer_expiry_hours, instant_book_repeat_enabled, manual_rental_past_max_days (5112), field_default_person (REQ-1360: the user id of the person every field job goes to, or null), validated exactly as Admin > Settings saves it; it changes from today as a dated row. Every other setting is refused, and the payment settings (e_transfer_email, direct deposit, card_*, card_provider) and secrets always: an Admin changes those in Admin > Settings.', ['key', 'value'],
    { key: str('The setting\'s key: offer_expiry_hours, instant_book_repeat_enabled, manual_rental_past_max_days or field_default_person'), value: { description: 'The new value: text, a number, true or false, or null' } })
];
TOOLS.push(...SETTING_TOOLS);

// r50 hotfix2 (5115): a car that went out before it was paid (CC-10673). Each runs the screen's database action.
const COVERAGE = { type: 'integer', enum: [1, 2, 3], description: '1 the renter\'s own insurance with OPCF 27 (the renter uploads the policy and the OPCF 27), 2 credit card coverage, 3 the Protection Plan' };
const PAST_PICKUP = { at: { type: 'string', format: 'date-time', description: 'The real pickup time (now or in the past)' }, odometer_km: { type: 'integer', minimum: 0 }, fuel_pct: { type: 'integer', minimum: 0, maximum: 100 } };
export const RENTAL_TOOLS: Tool[] = [
  write('add_rental', 'Add a rental', 'Add a rental agreed by phone or at the counter (Bookings > Add a rental): renter_id (or renter {full_name, email, mobile, date_of_birth, licence_number}), vehicle_id, pickup_at, return_at, coverage_option, payment {mode: link, other_way or unpaid, method, reference, amount_cents}, deposit {method}, and the price fields of the form. A pickup already passed with the return ahead is recorded on trip from that pickup in the same step; anything the handover checks that is missing becomes a To do.',
    ['vehicle_id', 'pickup_at', 'return_at'], { renter_id: id('A renter on file'), renter: { type: 'object' }, vehicle_id: id('The car'), pickup_at: { type: 'string', format: 'date-time' },
      return_at: { type: 'string', format: 'date-time' }, coverage_option: COVERAGE, payment: { type: 'object' }, deposit: { type: 'object' }, note: str('A note on the booking') }),
  write('change_coverage', 'Change the coverage', 'Change a booking\'s coverage (the Protection Plan, the renter\'s own insurance with OPCF 27, or card coverage) on a request, an offer, a confirmed booking or a rental in progress, with a reason the renter reads. The price difference becomes a balance or a refund for approval; no money moves by itself.',
    ['booking', 'to', 'reason'], { ...booking, to: COVERAGE, reason: str('Why it changes (the renter reads it)'), notify: { type: 'boolean', description: 'Tell the renter (default true)' } }),
  write('confirm_pay_later', 'Confirm, pay later', 'Confirm a booking waiting for payment with the rental and the deposit still owed (no card processor now; the renter pays later by e-Transfer or cash). Admins only; the reason (10 characters or more) is kept in the history and Finance gets a To do to collect.',
    ['booking', 'reason'], { ...booking, reason: str('Why it is confirmed before payment') }),
  write('start_rental_pay_later', 'Car already out: record the pickup', 'For a car that already went out before payment: an open offer is booked, the booking is confirmed pay later, and the pickup is recorded at the real time given, in one step. Admins only.',
    ['booking', 'reason', 'at'], { ...booking, reason: str('Why it started before payment'), ...PAST_PICKUP }),
  // 5195: a car's status, as the Admin car page changes it
  write('set_car_status', 'Change a car\'s status', 'Change a car\'s status (available, cleaning, out of service, ...) to one the Admin car page offers from its current status, with the reason (kept in the audit log). Admins only. Cleaning never stops a booking or a handover.',
    ['vehicle_id', 'status', 'reason'], { vehicle_id: id('The car'), status: str('The new status, for example available'), reason: str('Why it changes') }),
  // 6563 (REQ-1041): a car's plate (the call of 5212, REQ-141)
  write('set_car_plate', 'Set a car\'s plate', 'Set or correct the plate on file for a car of ours (2 to 8 letters or digits as on the ownership permit; spaces dropped, upper case; not a placeholder such as TBD). Refused when another car in the fleet has it. Closes the car\'s "Plate needed" To do and lets it be published and handed over. Admins only; logged before and after.',
    ['vehicle_id', 'plate'], { vehicle_id: id('The car'), plate: str('The plate, as on the ownership permit') }),
  // 7976 (REQ-1541): who supplies a car, as the Admin car page changes it
  write('set_car_supply', 'Change who supplies a car', 'Change who supplies a car (the Admin car page, Change who supplies it): company (ours), partner (a partner rental company, by name, number or id) or program_owner (with owner_id). Refused while the car has an open booking, a signed owner schedule or owner invoices. Bookings already made keep their split. Admins only; logged before and after.',
    ['vehicle_id', 'supply_type'], { vehicle_id: id('The car'), supply_type: { type: 'string', enum: ['company', 'partner', 'program_owner'] }, partner: str('The partner\'s business name or partner number (for a partner car)'),
      partner_id: id('The partner, when the name is not enough'), owner_id: id('The owner (for a program owner\'s car)'),
      commission_bps: { type: 'integer', minimum: 0, maximum: 10000, description: 'This car\'s own commission, 2000 is 20%. Empty: the partner\'s' } })
];
TOOLS.push(...RENTAL_TOOLS);

// r50 hotfix2 (5245, REQ-149): a renter's phone, email and legal name, as the Admin renter page corrects them
export const RENTER_TOOLS: Tool[] = [
  write('update_renter', 'Change a renter\'s phone or email', 'Change a renter\'s phone, email or legal name, as the Admin renter page does. Name the renter one way: booking (number), renter_id or renter_email. changes: phone (null or empty clears it: the bookings stay, texts to the renter are not sent), email (a valid email not on file with another person; it is cleared only for a renter with no sign-in), legal_name. Only what is given changes. Admins only; logged before and after.',
    ['changes'], { booking: str('The booking number, for example CC-10482'), renter_id: id('The renter'), renter_email: { type: 'string', format: 'email', description: 'The renter\'s email on file' },
      changes: { type: 'object', additionalProperties: false, minProperties: 1, properties: { phone: { type: ['string', 'null'], description: 'The new phone with its area code; null clears it' },
        email: { type: ['string', 'null'], format: 'email' }, legal_name: str('The full legal name') } } })
];
TOOLS.push(...RENTER_TOOLS);

// r50 hotfix2 (5350, REQ-038, REQ-127, REQ-037): e-Transfers received (bank emails, Interac texts to the Quo line) and the
// dispute pack. The database (app.api_call) runs each; writes are previewed, then confirmed. Nothing here records money: an
// e-Transfer whose booking is certain is recorded by the site itself (7548, REQ-1354).
export const MONEY_5350_TOOLS: Tool[] = [
  read('etransfer_receipts', 'e-Transfers received', 'Every e-Transfer the bank email or an Interac text to the Quo line showed (newest first, 100 at most): receipt_number (ER-...), source, sender_name, amount_cents, memo (the e-Transfer message), bank_reference, verified (the email is proven to be from Interac), status (recorded: on its booking, by the site itself when the booking is certain; matched: a Check e-Transfer waits for Finance; unmatched: the site looks again every minute, then its AI and the Finance agent look, and only then a To do asks for etransfer_receipt_match; ignored), booking_number, report_number and match_how. Optional status. Finance or an Admin. Read only.',
    { status: { type: 'string', enum: ['matched', 'unmatched', 'recorded', 'ignored'] } }),
  write('etransfer_receipt_match', 'Match an e-Transfer received', 'An e-Transfer received with no booking found (etransfer_receipts status unmatched): decision match with booking (it becomes a Check e-Transfer for etransfer_check; covers rental, deposit or both, worked out from what is owed when left out). The Finance agent\'s match, with reason = the proof it read, is checked by the site and recorded at once. Or decision ignore with reason (not a booking payment). A notice already set aside (status ignored): ignore again corrects its reason, match ties it to a booking, reopen with reason puts it back on the list with a Match To do. A person\'s match records no payment. Finance or an Admin.',
    ['receipt', 'decision'], { receipt: str('The receipt number (ER-...) or id'), decision: { type: 'string', enum: ['match', 'ignore', 'reopen'] }, ...booking,
      covers: { type: 'string', enum: ['rental', 'deposit', 'both'] }, reason: str('ignore: what it is; reopen: why it goes back (5 characters or more); match by an agent: the proof (10 or more)') }),
  read('dispute_pack', 'Dispute pack', 'The dispute evidence pack of a booking: the latest pack (status, due_at, built_at, submitted_at, document_id), the other IDs on it (a partner, a second driver), and the checklist (the renter\'s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted). An Admin or Finance. Read only.', booking, ['booking']),
  write('dispute_pack_prepare', 'Prepare a dispute pack', 'Build the dispute evidence pack of a booking (or keep the one waiting) with its evidence deadline (due_at), and give the Admins the To do "Submit the dispute pack" due then; alerts follow 5, 2 and 1 days before. The owner submits it in the Airwallex dashboard. An Admin or Finance.',
    ['booking', 'due_at'], { ...booking, due_at: { type: 'string', format: 'date-time', description: 'The evidence deadline' } }),
  write('dispute_pack_mark_submitted', 'Mark a dispute pack submitted', 'After the owner submitted the built pack in the Airwallex dashboard: marks it submitted and closes the To do. Admins only.', ['booking'], { ...booking }),
  // REQ-811 (7313)
  write('airwallex_dispute_submit', 'Send dispute evidence to Airwallex', 'Send the built dispute pack of a booking to Airwallex on the card dispute itself: the renter\'s licence and selfie and the condition report photos as files, the agreement, dates and amounts as text. Then the pack is marked submitted and the dispute shows evidence submitted. Airwallex takes one answer per dispute. Refused when the pack is not built, already submitted, or the disputed payment was not taken through Airwallex. Admins, and the Finance agent when the file is complete (licence front and back and selfie of the renter, signed agreement). No money moves.', ['booking'], { ...booking })
];
TOOLS.push(...MONEY_5350_TOOLS);

// 5620 (REQ-733, REQ-735): a pickup or a return past its checks with an Admin override (the booking page's Override and record),
// including a car whose owner has not signed its Schedule A and a rental agreement not signed
export const OVERRIDE_HANDOVER_TOOLS: Tool[] = [
  write('override_handover', 'Record a pickup or a return with an override', 'Record a pickup or a return that happened past the checks that refuse it (the booking page\'s Override and record): the car\'s owner has not signed its agreement or Schedule A, the rental agreement or the check-in report is not signed, the deposit is not taken, the coverage is not confirmed, and so on. The preview lists every check passed. kind pickup (the car is still out) or return; for a trip already over use record_past_trip. Logged in the booking history and the audit log with the reason; the Admins get an alert. Admins only.',
    ['booking', 'kind', 'reason'], { ...booking, kind: { type: 'string', enum: ['pickup', 'return'] }, at: when('When it happened (not in the future)'),
      odometer_km: { type: 'integer', minimum: 0 }, fuel_pct: { type: 'integer', minimum: 0, maximum: 100 }, reason: str('Why it is recorded past its checks (5 characters or more)'),
      return_confirmed: { type: 'boolean', description: 'A return only: true when a person said the car is here and the time is right' } })
];
TOOLS.push(...OVERRIDE_HANDOVER_TOOLS);

// r50 hotfix2 (5575, REQ-575, REQ-726): waive all or part of a deposit at any time, as the Money tab's Waive the deposit does
export const DEPOSIT_WAIVE_TOOLS: Tool[] = [
  write('waive_deposit', 'Waive a deposit', 'Waive all or part of what is still owed on a booking\'s deposit, at any stage (a request, waiting for payment, confirmed, on the road, returned), with the reason. amount_cents empty: all that is still owed. What is owed is worked out for the way the deposit is paid (an e-Transfer or cash deposit is the 2x rule; a card deposit while card payments are off is paid by e-Transfer). Nothing taken and all of it waived: the whole-deposit waiver, the car may go out without one. Otherwise the deposit asked for this booking is lowered by the amount. Refused on a cancelled, no-show, expired or declined booking. Nothing is sent to the renter; logged in the booking history and the audit log. Admins only.',
    ['booking', 'reason'], { ...booking, amount_cents: cents('The amount to waive; empty: all that is still owed'), reason: str('Why it is waived (5 characters or more)') }),
  // 5576: staff ask on the Money tab; an Admin approves or declines
  write('waive_deposit_decide', 'Approve or decline a deposit waiver staff asked for', 'The deposit waiver a staff member asked for on a booking (one open request a booking): approve true waives it as asked (the amount, or all still owed) with their reason; approve false declines it with reason. The staff member who asked gets an alert. Nothing is sent to the renter. Admins only.',
    ['booking', 'approve'], { ...booking, approve: { type: 'boolean' }, reason: str('Decline: why (5 characters or more); approve: an optional note') })
];
TOOLS.push(...DEPOSIT_WAIVE_TOOLS);

// REQ-1018 (6520): vendor invoices CarmaCars paid, sorted to the car and its owner. A program owner is charged on our own DRAFT
// owner invoice with the markup (Program setting, 15% by default; government fees, tolls and fines and a shareholder's car at
// cost). Owners never see the vendor's invoice; nothing is sent to an owner.
export const MAX_VENDOR_FILE_BYTES = 8 * 1024 * 1024;
export const VENDOR_TOOLS: Tool[] = [
  write('submit_vendor_invoice', 'Send in a vendor invoice we paid', 'A vendor invoice or receipt CarmaCars paid (a shop, parts, tires, towing, ServiceOntario, ...): the file plus the amount. It is matched to the car by vin, plate (on the invoice date) or car (make, model, year, colour, written as on the invoice), logged as a company expense on the car, and, for a program owner\'s car, charged to the owner on the car\'s DRAFT "Car costs" owner invoice: the amount before HST plus the markup, HST on it. The owner line says description and the date, never the vendor. Partner cars (01 Motors, Sauga City) and company cars get no owner charge. When no single car matches, it waits in Expenses > Vendor invoices to sort (list_vendor_invoices) with the likely cars. The same file or the same vendor and invoice number twice is refused. expense_id instead of a file sorts an expense already logged (add_expense, list_expenses) to its owner the same way. Nothing is emailed; an Admin issues the draft invoice when ready.',
    ['amount_cents'], { file_base64: str('The invoice, base64 (PDF, JPEG or PNG, under 8 MB)'), amount_cents: cents('The amount before HST, in cents, as on the invoice'), hst_cents: cents('The HST on the invoice, in cents (0 if none)'),
      vendor: str('Who was paid (kept for us only)'), invoice_number: str('The vendor\'s invoice or receipt number'), invoice_on: date('The invoice date'),
      description: str('What was done, in words the owner reads on our invoice (for example "Front brake pads and rotors"); the vendor\'s name is taken out'),
      category: str('An expense category code (maint_brakes, maint_tires, maint_oil, maint_service, maint_registration, field_towing, field_parts, ...); other by default'),
      plate: str('The plate on the invoice'), vin: str('The VIN on the invoice (all 17 characters, or the end of it)'), car: str('The car as written (for example "2021 Tucson grey")'), vehicle_id: id('The car, when you know it'),
      charge_owner: { type: 'boolean', description: 'false: CarmaCars keeps the cost, no owner charge. Default: a program owner\'s car is charged' },
      markup_pct: { type: 'number', minimum: 0, maximum: 100, description: 'The markup for this one, in percent; leave out for the setting (15% by default, government fees at cost)' },
      expense_id: id('An expense already logged, instead of a file and amount') }),
  read('list_vendor_invoices', 'Vendor invoices', 'Vendor invoices sent in: status review (no single car found, or the amount missing: the likely cars are listed), filed (with the car, the owner, the markup, our charge and the draft owner invoice), discarded, or all. Newest first.',
    { status: { type: 'string', enum: ['review', 'filed', 'discarded', 'all'], description: 'review by default' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }),
  write('sort_vendor_invoice', 'Sort a vendor invoice', 'File a vendor invoice on its car (vehicle_id or plate), with the amounts, the category, the markup or no owner charge; or set it aside (discard with the reason). A filed one moves to the other car while the owner\'s invoice is still a draft (refused once issued: void it first).',
    ['id'], { id: id('The vendor invoice (list_vendor_invoices)'), vehicle_id: id('The car'), plate: str('Or the car\'s plate'), amount_cents: cents('The amount before HST'), hst_cents: cents('The HST'),
      category: str('An expense category code'), description: str('What was done (the owner reads it)'), invoice_on: date('The invoice date'),
      charge_owner: { type: 'boolean', description: 'false: no owner charge' }, markup_pct: { type: 'number', minimum: 0, maximum: 100, description: 'The markup in percent' },
      discard: { type: 'boolean', description: 'Set it aside (not a cost of ours, sent twice)' }, reason: str('Why it is set aside') }, true)
];
TOOLS.push(...VENDOR_TOOLS);

// REQ-1340 (7555): Admin > Money > Company > Supplier quotes. A thread that reads supplier chats or emails adds what it read here;
// every price it adds is unverified until an Admin confirms it on the page (no tool confirms).
const payAnswer = (what: string) => ({ type: 'string', enum: ['yes', 'no', 'no_answer', 'not_asked'], description: `${what}: the supplier's own answer. no_answer: asked, no reply yet` });
const PLATFORM = { type: 'string', enum: ['alibaba', 'made_in_china', 'direct', 'other'], description: 'Where the supplier is' };
const payFields = { alipay: payAnswer('Takes Alipay'), credit_card: payAnswer('Takes a credit card'), other_payment: str('Other payment methods, for example T/T') };
export const SUPPLIER_QUOTE_TOOLS: Tool[] = [
  read('list_supplier_quotes', 'Supplier quotes', 'Every product with its supplier quotes side by side, as Admin > Supplier quotes shows them. items: title, requested (we asked for it, or a supplier offered it), needs_quote (we asked for it and have no price yet: chase these first), quotes (supplier, platform, unit_price in the currency quoted, price_terms, moq, shipping, lead_time, samples, link, verified, best: the lowest confirmed EXW price in its currency, leaving out a quote whose MOQ is above the quantity we want (an MOQ or a quantity nobody gave leaves nothing out: say so); gaps: each missing field as "not asked" or "no answer"). suppliers: contacts, alipay and credit_card answers, next_action. Read only.'),
  read('list_supplier_quote_emails', 'Emailed quotes', 'Emails on file from the last 90 days that read like a supplier\'s quote and belong to no customer, with how many quotes each already gave. With id: that email\'s text. Attachments are not on file. Read only.', { id: id('One email, to read its text') }),
  write('save_sourcing_item', 'Add or change a product to source', 'Add a product to compare quotes for, or change one (id, or the same title). requested true: we asked for it, so it shows as a gap until it has a price. closed true: bought or dropped, no longer a gap.', [],
    { id: id('The product, to change it'), title: str('The product\'s name'), requested: { type: 'boolean', description: 'We asked for it' }, spec: str('What it must be: size, material, print'), quantity: { type: 'integer', minimum: 1, description: 'How many we want' }, closed: { type: 'boolean', description: 'Bought or dropped' } }),
  write('save_supplier', 'Add or change a supplier', 'Add a supplier, or change one (id, or the same name and platform). Record alipay and credit_card only as the supplier answered.', [],
    { id: id('The supplier, to change it'), name: str('The supplier\'s name'), platform: PLATFORM, url: str('Its page (https)'), contact_name: str('The person there'), contact_email: str('Their email'), contact_phone: str('Their phone'), ...payFields,
      next_action: str('What we do next with this supplier'), next_action_on: date('When'), notes: str('Notes') }),
  write('save_supplier_quote', 'Add or change a supplier quote', 'Add one supplier\'s price for one product, exactly as quoted: never convert a currency and never fill in what the supplier did not say. Name the product (item_id, or item: a new name becomes a product nobody asked for unless requested is true) and the supplier (supplier_id, or supplier with platform; new names are added). One quote for each quantity price. List in asked the empty fields we asked about, so they show "no answer" instead of "not asked"; a supplier asked with no price yet is a quote with asked: ["unit_price"]. It stays unverified until an Admin confirms it on the page; changing a price, currency, terms or MOQ takes a confirmation away.', [],
    { id: id('The quote, to change it'), item_id: id('The product'), item: str('Or the product\'s name'), requested: { type: 'boolean', description: 'For a new product: we asked for it' }, supplier_id: id('The supplier'), supplier: str('Or the supplier\'s name'), platform: PLATFORM,
      unit_price: { type: 'number', exclusiveMinimum: 0, description: 'The price of one unit, as quoted (up to 4 decimals)' }, currency: str('The currency quoted, three letters (USD, CNY, CAD)'),
      price_terms: { type: 'string', enum: ['exw', 'fob', 'cif', 'ddp', 'other'], description: 'Only exw prices are compared with each other' }, moq: { type: 'integer', minimum: 1, description: 'The smallest order at this price' },
      shipping: str('The shipping cost and method, in their words'), lead_time: str('For example 15 to 20 days'), samples: str('What they say about samples'), link: str('The chat or product page (https)'), quoted_on: date('When they quoted'),
      asked: { type: 'array', items: { type: 'string', enum: ['unit_price', 'price_terms', 'moq', 'shipping', 'lead_time', 'samples'] }, description: 'Empty fields we asked about' }, ...payFields,
      inbound_email_id: id('The email it came from (list_supplier_quote_emails)'), source_text: str('The supplier\'s message, so a person can check the price'), notes: str('Notes') })
];
TOOLS.push(...SUPPLIER_QUOTE_TOOLS);

// REQ-1348 (7553): a wrong field job put right from the connector, by the rules of the Field jobs screen
export const FIELD_JOB_TOOLS: Tool[] = [
  write('cancel_field_job', 'Cancel a field job', 'Cancel a field job (id from list_field_jobs) with the reason. The preview names the job, its booking, its time, who holds it now and who is told. Whoever holds it gets the message that it is cancelled. The booking does not change. A job that is done, already cancelled or started is refused.', ['id', 'reason'],
    { id: id('The job (list_field_jobs)'), reason: str('Why it is cancelled') }),
  write('unassign_field_job', 'Take a field job off a person', 'Take a field job (id from list_field_jobs) off the person who holds it: the job stays, with nobody on it (assign_field_job gives it to someone). The preview names the job, its booking, its time, who holds it now and who is told. They are told only with tell: true. A job that nobody holds, or that is done, cancelled or started, is refused.', ['id'],
    { id: id('The job (list_field_jobs)'), reason: str('Why'), tell: { type: 'boolean', description: 'Send them the message that the job was taken off them (default false, as on the Field jobs screen)' } })
];
TOOLS.push(...FIELD_JOB_TOOLS);

// REQ-1040 (6560), REQ-1219 (7296): a notice with grounds is disputed first; one without is paid (Admin To do) and charged at once.
// list_tolls rows carry dispute_stage and flow (the steps, the next step and every direct link); this writes the stages, as the notice page does.
export const TICKET_TOOLS: Tool[] = [
  write('dispute_ticket', 'Record a ticket dispute', 'Record a step of the dispute of a toll, parking or traffic ticket (id from list_tolls; its flow lists the links and flow.grounds the grounds, if any). A notice is disputed when it has grounds (dispute_stage to_file); one at not_disputed is paid and charged by itself, and can still be disputed. stage filed (default): you filed the dispute with the issuer; give the grounds in reason and the issuer\'s reference. stage won: the issuer cancelled it, give the decision in note (the notice closes, nobody pays). stage lost: the issuer kept it, give the decision in note (an Admin To do opens to pay it; the renter is then charged from the deposit first). Nothing is paid or charged here.',
    ['id'], { id: id('The toll or ticket (list_tolls)'), stage: { type: 'string', enum: ['filed', 'won', 'lost'] }, reason: str('filed: the grounds given to the issuer'), reference: str('filed: the number the issuer gave'), note: str('won or lost: what the issuer decided') }),
  // REQ-1230 (7342): the 407 statement (or a ticket) the finance agent downloaded goes in here, as on the Read a notice screen
  write('read_toll_notice', 'Read a toll statement or notice', 'Store a toll statement or a ticket notice (PDF, CSV, JPEG or PNG, under 15 MB) and read it as the Read a notice screen does: a CSV with the issuer\'s saved columns, a PDF from its text. Every trip or ticket already logged without a copy gets this file attached (the hourly job then charges its renter); new lines are matched and confirmed by themselves within the hour when they pass their checks. A scan or a photo is stored for a person to read. The agent on the server gives file (the name of a file its browser downloaded) instead of file_base64.',
    ['file_name'], { file_base64: str('The file, base64'), file: str('On the agents\' server: the name of a file in the browser\'s downloads (no folder)'), file_name: str('The file name, with its extension (.pdf, .csv, ...)') }),
  // REQ-1231 (7410): the deposit check sweep without the portal: what is left to check, and what each place showed
  read('ticket_sweep', 'Ticket sweep: what is left to check', 'The newest deposit check sweep (Mon, Wed, Fri): places_left (each ticket place with its search page url, lookup plate or unknown, and plates_left), the plates with their bookings and times, not_searched (places that need the ticket number, so only the mailed notice shows a ticket), the company RIN, the 407 account link, tolls_checked_until (407 trips are on file up to this day; deposits of later returns are held) and the results so far. finished: true when nothing is left. view coverage instead gives, for every rental returned in the last 120 days, what was checked for tolls and tickets, up to which day, and what is open and why (Finance and Admins).',
    { view: { type: 'string', enum: ['sweep', 'coverage'], description: 'sweep (default): what is left to check. coverage: what was checked for each rental' } }),
  write('record_ticket_check', 'Record a ticket check', 'Record what one ticket place showed on the newest deposit check sweep (ticket_sweep). result none_found: every plate in plates was searched there and has no ticket. ticket: one plate with notice_number, amount_cents and occurred_at; it is logged in Tolls and tickets once, never twice, and matched to its booking. Give searched true for each ticket found by searching the plate on the page (record every one it shows); a ticket known from its mailed notice is logged without it, and the plate still has to be searched there. number_needed: the page needs a ticket or notice number, so a plate cannot be searched. blocked: the page is down or asks for a sign-in or a robot check. The last two need a note; number_needed leaves the place out of every later sweep, blocked only out of this one. The sweep To do closes by itself when no place is left. Place 407 with result complete: the 407 account was read and every trip it shows is on file; give checked_through, trips, newest_trip_on, plates (every plate the account lists for that whole time: a car that is not in them stays held) and a note (refused while they differ from what is on file; count them on the account, never guess; an Admin can give difference, the reason they differ). plates: an Admin adds plates that were on the account in a time already checked, with since (the day they were put on it) or all_along, and a note. void: an Admin takes the last 407 check back. Deposits of cars that came back by that day are then no longer held for tolls. Nothing is paid or charged here.',
    ['place', 'result'], { place: str('The place key (ticket_sweep), or 407'), result: { type: 'string', enum: ['none_found', 'ticket', 'number_needed', 'blocked', 'complete', 'plates', 'void'] },
      since: date('407 plates: the day they were put on the account'), all_along: { type: 'boolean', description: '407 plates: they were on the account from the start' },
      trips: { type: 'integer', minimum: 0, description: '407: how many trips the account shows from the day after tolls_checked_until to checked_through' },
      checked_through: date('407: the last day whose trips were read, three days ago at the latest'), newest_trip_on: date('407: the day of the newest trip the account shows'), difference: str('407, an Admin only: why the account and the trips on file differ, such as a trip of a plate that is not ours'),
      plates: { type: 'array', items: { type: 'string' }, maxItems: 100, description: 'none_found: the plates searched; ticket: its one plate; 407: every plate the account lists' }, note: str('What the page showed or asked for'),
      searched: { type: 'boolean', description: 'ticket: true when it was found by searching the plate on the page; leave out for a mailed notice' },
      notice_number: str('ticket: its number'), amount_cents: cents('ticket: the amount owed'), occurred_at: str('ticket: when it happened, Toronto time (2026-12-20T14:05)'), due_on: date('ticket: when it is due'),
      kind: { type: 'string', enum: ['parking', 'ticket', 'camera_offence', 'fine'], description: 'ticket: parking by default' } }),
  // REQ-1232 (7342): a person paid the issuer: the payment recorded, as "Paid the authority" (refused for agent keys and once paid)
  write('record_ticket_paid', 'Record that a toll or ticket was paid', 'Record that CarmaCars paid the issuer for this toll or ticket (id from list_tolls), with the issuer\'s payment reference, as "Paid the authority" on the notice page. Only after the issuer\'s page shows the payment done. A notice still in dispute, a notice already recorded as paid, and an agent\'s key are refused. When every notice of a pay To do is recorded, the To do closes by itself.',
    ['id', 'reference'], { id: id('The toll or ticket (list_tolls)'), reference: str('The confirmation or receipt number the issuer showed'), paid_at: { type: 'string', format: 'date-time', description: 'When it was paid; now by default' } })
];
TOOLS.push(...TICKET_TOOLS);

// REQ-1217 (7293): answer a customer, owner or lead in Messages from the connector, the way they last wrote (the role agents'
// reply path; the server runner has no browser). message_thread reads one conversation; reply_message answers it, previewed then confirmed.
export const MESSAGE_TOOLS: Tool[] = [
  read('message_thread', 'Read a conversation', 'One conversation of Messages, oldest first: a renter (r:<id>), an owner (o:<id>), a lead (l:<id>), an unknown number (p:<id>), a live chat (c:<id>, or its number LC-...) the WhatsApp, Instagram or Messenger message behind an Answer To do (s:<To do id>), or an email from someone who is no renter, owner or lead (e:<inbound email id>, from list_unmatched_comms; an automatic email in its filed list too, to read only); a booking number (CC-...) opens its renter. Every email, portal message, WhatsApp, text, call and chat message with who sent it, plus the context (bookings, status) and reply_by, the way an answer goes. A lead\'s conversation holds every lead, email, text and call of the same email or phone with our answers; same_person names their renter conversation.',
    { convo: str('The conversation key (r:..., o:..., l:..., p:..., c:..., s:..., e:...), a chat number (LC-...) or a booking (CC-...)') }, ['convo']),
  write('reply_message', 'Answer a conversation', 'Answer one conversation of Messages as your own reply. by auto (default) answers the way the person last wrote: a live chat in the chat (and by text, or by email with the chat, when the visitor has left the site), a text or a call by text, an email or portal message in their portal (a renter also gets it by email), a lead with no phone or whose last message was an email by email, an email from an unknown sender (e:<inbound email id>) by email, a WhatsApp, Instagram or Messenger message (s:<To do id>) on that channel within 24 hours of their last message (it closes the To do). by chat, sms, whatsapp, portal or email (a lead) chooses; a text goes on WhatsApp by itself when their last message came from there (goes_by says which). No phone number or email address in the body (REQ-613); at most 1,600 characters. Read the conversation first (message_thread).',
    ['convo', 'body'], { convo: str('The conversation key, a chat number (LC-...) or a booking (CC-...)'), body: str('The answer, at most 1,600 characters'),
      by: { type: 'string', enum: ['auto', 'chat', 'sms', 'whatsapp', 'portal', 'email'], description: 'auto by default' }, subject: str('portal only: the subject line'), booking: str('Optional: the booking it is about (CC-...)'), promise_approved: str('Only for a message that promises free days, a paused or waived charge, a credit or a refund, which is refused otherwise (REQ-1409): who of the owners approved this exact thing, when and in what words. Never from an agent'), why_not_agent: str(WHY_NOT_AGENT) })
];
TOOLS.push(...MESSAGE_TOOLS);

// REQ-1330 (7562): the field agent (and any Admin) schedules the detail of a returned car; assign_field_job then gives it to a person on shift
export const FIELD_TOOLS: Tool[] = [
  write('schedule_detail', 'Schedule a detail', 'Make the detail job of a car, with nobody on it yet: give it to a person on shift with assign_field_job. Give the booking the car came back from (its To do closes) or the car. Refused when the car already has an open detail job, when it is with a renter at that time, and for a time that has passed or is over 14 days ahead.',
    ['scheduled_at'], { booking: str('The booking the car came back from (CC-...)'), vehicle_id: id('The car, when there is no booking'), scheduled_at: when('When the detail starts'), instructions: str('What to look after, if anything') })
];
TOOLS.push(...FIELD_TOOLS);

// REQ-1284 (7411): the owner's one-time exception to "money out is only prepared": the held November 2026 run, once
export const PAYOUT_RELEASE_TOOLS: Tool[] = [
  write('payout_run_release_once', 'Approve the held November payout run, once', 'Approve the held November 2026 payout run, as Approve this run on Owner money does, after settling its expenses marked Check at the amount once. Only when the owner approved this run and its total in their own words. The preview lists every payee and amount, the expenses with their receipt ids, and what a payee still waits on. Refused when the total is not total_cents, when anything changed since the preview, when a payout outside the run waits to be sent, when the run is not held, and after it was used once. It sets no amount, payee or bank account. The money is then sent by itself and cannot be called back. Admins only; no agent.',
    ['total_cents', 'approval'], { total_cents: cents('The total the owner approved, in cents'), approval: str('Who approved it, when and where') }, true)
];
TOOLS.push(...PAYOUT_RELEASE_TOOLS);

// REQ-1363 (7581): one payout approved through a key an Admin allows to send payouts. It is the site's own Approve (the Sunday call
// rule too, unless program_settings.api_payout_window is any_day); the payouts job sends it. The database refuses every other key, an agent's always.
export const PAYOUT_ISSUE_TOOLS: Tool[] = [
  write('issue_payout', 'Issue one payout', 'Approve one payout waiting on Owner money > Payouts, as its Approve button does; the site then sends it to the payee\'s bank account on file by itself (an owner\'s or a partner\'s must be verified; a staff member\'s is paid as entered, and the preview says bank_verified true or false). Only with a key an Admin allowed to send payouts (Settings > API access). Refused: outside the Admin call window (unless Settings > Program allows any day), a statement that is not approved or that a brought forward line already pays, a payee with no bank account that can be paid or something still to do, a payee other than its statement names, an amount that is not the payout\'s, a payout already approved, sent, paid, failed or replaced by another, a run on hold, and over the daily limit of all the person\'s keys together. The preview names the payee, the amount and the end of the account. It cannot be called back.',
    ['payout_id', 'amount_cents', 'reason'], { payout_id: id('The payout (list_payouts)'), amount_cents: cents('The exact amount of the payout'), reason: str('Why it goes now (5 to 500 characters)') }, true)
];
TOOLS.push(...PAYOUT_ISSUE_TOOLS);
