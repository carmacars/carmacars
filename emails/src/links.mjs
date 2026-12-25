// Every link an email may contain. Nothing else is allowed in an href (emails/check.mjs enforces it).
//
// Two kinds:
//   1. A path on carmacars.ca, listed in PATHS below. A path may carry merge variables for ids.
//   2. A pure merge variable, for links the server signs or tokenises (verify, reset, unsubscribe,
//      one-time offer link, signed file links). Those are declared per email in `variables`.
//
// The web team must serve every path in PATHS. Paths that need sign-in should send the person to
// sign-in and then back to the same path.

export const SITE = 'https://carmacars.ca';

export const PATHS = {
  // Public site
  home: '/',
  cars: '/cars',
  terms: '/terms',
  privacy: '/privacy',
  cancellation_policy: '/terms#cancellation',
  list_your_car: '/list-your-car',
  trackers: '/trackers',
  gift_cards: '/gift-cards',
  careers: '/careers',

  // Renter portal
  account: '/account',
  account_rewards: '/account/rewards',
  account_trackers: '/account/trackers',
  account_gift_cards: '/account/gift-cards',
  booking: '/account/bookings/{{booking_number}}',
  booking_messages: '/account/bookings/{{booking_number}}#messages',
  booking_offer: '/account/bookings/{{booking_number}}/offer',
  booking_request: '/account/bookings/{{booking_number}}/request',
  booking_agreement: '/account/bookings/{{booking_number}}/agreement',
  booking_sign: '/account/bookings/{{booking_number}}/sign',
  booking_rideshare: '/account/bookings/{{booking_number}}/rideshare',
  booking_verify: '/account/bookings/{{booking_number}}/verify',
  booking_pickup: '/account/bookings/{{booking_number}}/pickup',
  booking_condition_report: '/account/bookings/{{booking_number}}/condition-report',
  booking_return: '/account/bookings/{{booking_number}}/return',
  booking_extend: '/account/bookings/{{booking_number}}/extend',
  booking_change: '/account/bookings/{{booking_number}}/change',
  // r50 (4000): pick a time for the monthly check-in visit
  booking_checkin: '/account/bookings/{{booking_number}}/check-in',
  booking_statement: '/account/bookings/{{booking_number}}/statement',
  booking_pay: '/account/bookings/{{booking_number}}/pay',
  booking_incident: '/account/bookings/{{booking_number}}/incident',
  booking_review: '/account/bookings/{{booking_number}}/review',
  booking_tip: '/account/bookings/{{booking_number}}/tip',
  agreement_version_sign: '/sign/agreement/{{sign_token}}',

  // Owner portal
  owner: '/owner',
  owner_application: '/owner/application',
  owner_agreements: '/owner/agreements',
  owner_billing: '/owner/billing',
  owner_banking: '/owner/banking',
  owner_documents: '/owner/documents',
  owner_vehicle: '/owner/vehicles/{{vehicle_id}}',
  owner_vehicle_onboarding: '/owner/vehicles/{{vehicle_id}}/onboarding',
  owner_vehicle_calendar: '/owner/vehicles/{{vehicle_id}}/calendar',
  owner_vehicle_exit: '/owner/vehicles/{{vehicle_id}}/exit',
  owner_booking: '/owner/bookings/{{booking_number}}',
  owner_invoice: '/owner/invoices/{{invoice_number}}',
  owner_invoices: '/owner/invoices',
  owner_review: '/owner/review',
  owner_schedule_sign: '/owner/sign/schedule/{{change_id}}',
  owner_statement: '/owner/statements/{{statement_number}}',
  owner_claim: '/owner/claims/{{incident_number}}',
  owner_cosign: '/sign/owner/{{token}}',
  // REQ-1339 (7552): a PDF sent for signature, one link per signer
  pdf_sign: '/sign/document/{{token}}',
  owner_partner: '/owner/partner',
  owner_rewards: '/owner/rewards',
  owner_vehicles: '/owner/vehicles',

  // Admin portal
  admin: '/admin',
  admin_gift_cards: '/admin/money?tab=gift',
  admin_approvals: '/admin/approvals',
  admin_statements: '/admin/statements',
  admin_payouts: '/admin/payouts',
  admin_dispute: '/admin/disputes/{{dispute_id}}',
  admin_incident: '/admin/incidents/{{incident_number}}',
  admin_fleet: '/admin/fleet',
  admin_jobs: '/admin/jobs',
  admin_settings_program: '/admin/settings/program',
  admin_company_document: '/admin/company-documents/{{company_document_id}}',
  admin_company_document_file: '/admin/company-documents/file/{{company_document_version_id}}',
  admin_weekly: '/admin/reports/weekly',
  admin_reports: '/admin/reports',
  admin_debits: '/admin/debits',
  admin_finance_unmatched: '/admin/finance?tab=unmatched',
  admin_usage: '/admin/settings/usage',
  admin_seo: '/admin/marketing/seo',

  // Staff portal (one portal since 0197)
  va_cs: '/staff',
  va_cs_booking: '/staff/bookings/{{booking_number}}',
  va_cs_identity: '/staff/verify/{{booking_number}}',
  va_cs_reviews: '/staff',
  va_finance: '/staff',
  va_finance_booking: '/staff/bookings/{{booking_number}}',
  va_finance_booking_money: '/staff/bookings/{{booking_number}}?tab=money',
  va_finance_toll: '/staff/tolls?ticket={{toll_ticket_id}}',
  va_finance_invoice: '/staff/money',
  va_finance_gift_cards: '/staff/money?tab=gift',
  va_finance_insurer_invoice: '/staff/insurance-replacements?q={{invoice_number}}',
  insurer_rental: '/staff/insurance-replacements/{{booking_number}}',
  va_finance_bank: '/staff/finance?tab=bank',
  va_fleet: '/staff/fleet',
  va_fleet_checkins: '/staff/check-ins',
  investor_library: '/investor/documents?tab=library',
  va_fleet_booking: '/staff/bookings/{{booking_number}}',
  va_fleet_listing: '/staff/listings/{{vehicle_id}}',
  va_fleet_expiries: '/staff/fleet#expiry',
  va_fleet_vehicle: '/staff/vehicles/{{vehicle_id}}',
  va_fleet_tracking: '/staff/fleet/map',
  va_fleet_owner: '/staff/owners/{{owner_id}}',
  va_sales: '/staff',
  va_sales_booking_money: '/staff/bookings/{{booking_number}}?tab=money',
  va_sales_application: '/staff/leads?application={{application_id}}',
  va_similar_cars: '/staff/similar-cars',
  va_owner_forms: '/staff/owner-forms',

  // Field work, in the staff portal
  field: '/staff/field',
  field_job: '/staff/field/jobs/{{job_id}}',
  // r50 (3720): field expenses, whose money: Finance's list, and the field staff member's own shifts and money owed
  va_finance_field_spending: '/staff/field-spending',
  field_shifts: '/staff/field/shifts',
  staff_rewards: '/staff/rewards',
};

export function url(name) {
  if (!Object.prototype.hasOwnProperty.call(PATHS, name)) throw new Error('Unknown link: ' + name + '. Add it to src/links.mjs.');
  return SITE + PATHS[name];
}

// All absolute URLs, for the checker.
export function allUrls() {
  return Object.values(PATHS).map((p) => SITE + p);
}
