// Each task opens the screen where its work is done (05-va.md section 1.3), or the task sheet itself.
export interface Task { id: string; task_type: string; title: string; detail?: string | null; queue: string; priority: string; status: string; due_at: string | null; created_at: string;
  booking_number?: string | null; booking_id?: string | null; vehicle_id?: string | null; vehicle_name?: string | null; plate?: string | null; assigned_to?: string | null; assignee_name?: string | null;
  procedure_no?: number | null; escalated?: boolean; bucket?: string; overdue?: boolean; renter_first_name?: string | null; related_table?: string | null; related_id?: string | null; waiting_reason?: string | null }

const BOOKING_REVIEW = ['booking_request', 'request_open_to_sales', 'offer_change_requested', 'offer_change', 'offer_expired', 'reoffer_booking', 'chase_offer', 'offer_approved_paid'];
const VERIFY = ['verify_renter', 'chase_verification', 'protection_plan_request', 'coverage_review'];
const CHANGES = ['review_extension', 'booking_change_approval'];
const MONEY = ['etransfer_check', 'refund_cancellation', 'take_deposit', 'release_deposit', 'settle_holdback', 'price_findings', 'charge_question'];
const FLEET = ['field_jobs_no_shift', 'schedule_handover', 'schedule_detail', 'late_return', 'job_unacknowledged', 'vehicle_swap', 'incident', 'breakdown'];

export function taskHref(t: Task): string {
  const n = t.booking_number ? encodeURIComponent(t.booking_number) : null;
  // a visitor who asked for a person: straight to that chat (0078)
  if (['live_chat_waiting', 'chat_request', 'chat_contact', 'visitor_follow_up'].includes(t.task_type)) return t.related_table === 'chat_conversations' && t.related_id ? `/staff/visitors?view=chat&id=${t.related_id}` : '/staff/visitors?view=chat';
  // REQ-1299: a request waiting for its offer opens at the offer form, not a screen above it
  if (n && ['booking_request', 'request_open_to_sales'].includes(t.task_type)) return `/staff/bookings/${n}?tab=review&task=${t.id}#rv-send`;
  if (n && BOOKING_REVIEW.includes(t.task_type)) return `/staff/bookings/${n}?task=${t.id}`;
  if (n && VERIFY.includes(t.task_type)) return `/staff/verify/${n}?task=${t.id}`;
  if (n && CHANGES.includes(t.task_type)) return `/staff/bookings/${n}?tab=changes&task=${t.id}`;
  if (n && MONEY.includes(t.task_type)) return `/staff/bookings/${n}?tab=money&task=${t.id}`;
  if (n && t.task_type === 'review_photos') return `/staff/review/${n}?task=${t.id}`;
  if (t.task_type === 'renter_message' && n) return `/staff/bookings/${n}?tab=messages&task=${t.id}`;
  if (['opening_checks', 'closing_checks'].includes(t.task_type)) return `/staff/checks?kind=${t.task_type === 'closing_checks' ? 'closing' : 'opening'}`;
  if (FLEET.includes(t.task_type)) return n ? `/staff/bookings/${n}?task=${t.id}` : `/staff/fleet?task=${t.id}`;
  // REQ-1186 (the owner Dec 18: "maybe just implement like a mass registration upload tool"): the bulk permit upload
  if (t.task_type === 'registration_needed') return '/staff/ownership-documents';
  if (t.task_type === 'web_presence_work') return '/staff/marketing/presence';
  if (t.task_type === 'seo_week') return '/admin/settings/search';
  if (t.task_type === 'match_toll') return '/staff/tolls';
  if (['reconcile', 'unmatched_payment'].includes(t.task_type)) return '/staff/money?tab=reconciliation';
  if (['debit_failed', 'arrears', 'collect_upfront', 'review_statements', 'fleet_report'].includes(t.task_type)) return '/staff/money';
  if (['review_listing', 'list_vehicle'].includes(t.task_type)) return '/staff/listings';
  if (t.task_type === 'chauffeur_request') return '/staff/chauffeur';
  if (t.task_type === 'listing_similarity') return '/staff/similar-cars';
  if (t.task_type === 'owner_form_review') return '/staff/owner-forms';
  if (t.task_type === 'account_link_review') return '/staff/renters';
  // an unfinished owner application (0344): the lead is the Sales person's, on My sales
  if (t.task_type === 'owner_unfinished_application') return '/staff/my-sales#owners';
  // r35 (0950): a task about a lead (a new owner program enquiry, a website enquiry, a game lead, an expired offer) opens that lead
  if (t.related_table === 'leads' && t.related_id) return `/staff/sales-leads/${t.related_id}`;
  // REQ-152: /staff/leads was merged: owners onboarding are on the Owner pipeline, enquiries on Leads
  if (['owner_intake', 'check_owner_document'].includes(t.task_type)) return '/staff/owner-pipeline';
  if (['enquiry', 'lost_property'].includes(t.task_type)) return '/staff/sales-leads';
  if (['turo_expiry', 'safety_certificate_window', 'plate_renewal', 'book_registry'].includes(t.task_type)) return '/staff/fleet#expiry';
  // maintenance (0089): the car's Maintenance with the record pop-up open
  if (['maintenance_due', 'maintenance_backfill'].includes(t.task_type) && t.vehicle_id) return `/staff/vehicles/${t.vehicle_id}?tab=maintenance&record=1`;
  if (t.task_type === 'maintenance_bill' && t.vehicle_id) return `/staff/vehicles/${t.vehicle_id}?tab=maintenance`;
  return `/staff/tasks/${t.id}`;
}

// The same task on the Admin's side (migration 0078): Admin > Tasks and Admin > Today open the screen where the work is
// done, never the task sheet.
export function adminTaskHref(t: Pick<Task, 'task_type' | 'booking_number' | 'vehicle_id' | 'related_table' | 'related_id'> & { owner_id?: string | null; invoice_number?: string | null }): string {
  const n = t.booking_number ? encodeURIComponent(t.booking_number) : null;
  const rel = (table: string) => (t.related_table === table && t.related_id ? t.related_id : null);
  if (['live_chat_waiting', 'chat_request', 'chat_contact', 'visitor_follow_up'].includes(t.task_type)) return rel('chat_conversations') ? `/admin/visitors?view=chat&id=${rel('chat_conversations')}` : '/admin/visitors?view=chat';
  // r35 (0950): a task about a lead opens that lead
  if (rel('leads')) return `/admin/sales-leads/${rel('leads')}`;
  if (n && BOOKING_REVIEW.includes(t.task_type)) return `/admin/bookings/${n}?tab=review`;
  if (n && (VERIFY.includes(t.task_type) || t.task_type === 'live_rental_agreement')) return `/admin/bookings/${n}?tab=documents`;
  if (n && CHANGES.includes(t.task_type)) return `/admin/bookings/${n}?tab=changes`;
  if (n && [...MONEY, 'approve_refund', 'approve_deposit_release'].includes(t.task_type)) return `/admin/bookings/${n}?tab=money`;
  // the renter wrote on the booking: its Messages tab, where the Admin answers by email (0187)
  if (n && t.task_type === 'renter_message') return `/admin/bookings/${n}?tab=messages`;
  if (['debit_failed', 'arrears', 'collect_upfront', 'owner_overpayment'].includes(t.task_type)) return t.invoice_number ? `/admin/invoices/${encodeURIComponent(t.invoice_number)}` : t.owner_id ? `/admin/owners/${t.owner_id}?tab=invoices` : '/admin/invoices';
  if (['owner_intake', 'onboarding_disclosure'].includes(t.task_type)) return t.owner_id ? `/admin/owners/${t.owner_id}` : '/admin/applications';
  if (['first_last_decide', 'owner_invoice_skipped', 'check_owner_document'].includes(t.task_type)) return t.owner_id ? `/admin/owners/${t.owner_id}${t.task_type === 'check_owner_document' ? '' : '?tab=terms'}` : '/admin/owner-forms';
  if (['live_rental_insurance', 'insurer_confirmation', 'list_vehicle', 'review_listing', 'book_registry', 'turo_expiry', 'safety_certificate_window', 'plate_renewal'].includes(t.task_type) && t.vehicle_id)
    return `/admin/vehicles/${t.vehicle_id}${['list_vehicle', 'review_listing', 'live_rental_insurance', 'insurer_confirmation'].includes(t.task_type) ? '?tab=listing' : ''}`;
  if (t.task_type === 'chauffeur_request') return '/admin/requests?tab=chauffeur';
  // REQ-1338: what staff ask for opens where Approve and Decline are
  if (t.task_type === 'commission_request') return '/admin/commission-requests';
  if (t.task_type === 'owner_recruit_request') return '/admin/money/commissions?tab=owners';
  if (t.task_type === 'staff_card_problem') return '/admin/field-jobs';
  if (t.task_type === 'subscription_cancel') return '/admin/expenses';
  if (t.task_type === 'verify_staff_payout') return '/admin/settings/staff#pay-check';
  if (rel('owner_applications')) return `/admin/applications/${rel('owner_applications')}`;
  // r50 (5020): a resignation's offboarding To do opens Staff and roles, where the Resigning badge and its actions are
  if (t.task_type === 'staff_offboarding') return '/admin/settings/staff';
  // REQ-552 (5851): past insurer rentals to attribute to a referral partner: the partner's page lists them, then Attribute
  if (t.task_type === 'referral_partner_past') return rel('referral_partners') ? `/admin/referral-partners/${rel('referral_partners')}` : '/admin/referral-partners';
  if (t.task_type === 'registration_needed') return '/admin/ownership-documents';
  if (t.task_type === 'listing_similarity') return '/admin/similar-cars';
  if (t.task_type.startsWith('web_presence_')) return `/admin/marketing/presence${t.task_type === 'web_presence_month' ? '?tab=report' : ''}`;
  if (t.task_type === 'match_toll') return '/admin/tolls';
  if (['reconcile', 'unmatched_payment'].includes(t.task_type)) return '/admin/reconciliation';
  if (['review_statements', 'fleet_report'].includes(t.task_type)) return '/admin/statements';
  if (t.task_type === 'fleet_minimum') return '/admin/overview';
  if (t.task_type === 'insurer_car_differs') return '/admin/insurance-replacements'; // REQ-1545: one To do lists every rental
  if (t.task_type === 'partner_car_check') return '/admin'; // REQ-1521: To do has It's free and It's taken
  if (n) return `/admin/bookings/${n}`;
  if (t.vehicle_id) return `/admin/vehicles/${t.vehicle_id}`;
  if (t.owner_id) return `/admin/owners/${t.owner_id}`;
  if (t.task_type === 'name_change_approve') return '/admin'; // To do: its pop-up has Approve and Decline
  return '/admin/tasks';
}
