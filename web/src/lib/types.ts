// Shapes of what the public database functions return (0022, 0025, 0027). The functions are the
// contract; these types describe their JSON.

export interface Photo { path: string; variants?: { width: number; path: string; format?: string }[] | null; alt: string; width?: number; height?: number; shot?: string; label?: string; is_cover?: boolean;
  /** A sample photo (migration 0054): the car has no real photo yet; the page says "Sample photo". */
  sample?: boolean;
  /** r50 (3701): the car has no passed studio render yet: one neutral "Photos coming soon" photo in the studio's plate */
  placeholder?: boolean;
  /** r48 AN (3150): an AI render of the photo standard (renders come first in the gallery, the car's real photos after) */
  generated?: boolean;
  /** 5080: a real car's cutout (transparent) over a sample photo: the room it stands in (the same for every car) */
  plate?: string;
  /** r48 AN (3150): one of the car's own photos (after the renders) */
  real?: boolean;
  /** REQ-144 (5360): a live render whose car faces the other way from the sample car: shown mirrored until its redo passes */
  mirror?: boolean;
  /** REQ-144 (5360): the car's box in the render (fractions), so the car is shown at the sample car's size (lib/car-fit.ts) */
  box?: { x: number; y: number; w: number; h: number } | null;
  /** r48 AN (3150): the cover's side cutout (rembg, 3080): the card's car drives off its frame on hover */
  cutout?: { path: string; width: number | null; height: number | null; facing: 'left' | 'right';
    /** r50 (5030): 'matte' = a PNG in the render's frame whose alpha is the car, with the plate cropped like the render and the
     *  car's box (fractions); the cards' drive-off uses only a matte */
    kind?: 'cutout' | 'matte'; plate?: string | null; box?: { x: number; y: number; w: number; h: number } | null } | null }

export interface CarRow {
  vehicle_id: string; slug: string; path: string; canonical_path: string; headline: string | null;
  /** null when the year is not confirmed yet (0093: a partner's car; the page says "Year confirmed when you book") */
  year: number | null; make: string; model: string; trim: string | null; colour: string | null; fuel: string;
  /** r48 AN (3151): the model family the filters group by (app.car_identity); the model as typed beside it */
  model_family?: string | null;
  class: string; classes: string[]; body_style: string | null; seats: number | null; transmission: string | null;
  doors: number | null; drivetrain: string | null; luggage: string | null; home_area: string | null;
  allows_18_to_20: boolean; is_featured: boolean; taking_requests: boolean; model_hub_path: string; is_sample?: boolean;
  /** r50 hotfix2 (5114): a renter with a complete profile may book it at once (never a sample car or an owner kept off it) */
  instant_book?: boolean;
  /** 0079: the public car code (CC-7F3A) a renter quotes to staff; never the fleet number. */
  car_code?: string | null;
  daily_rate_cents: number; weekend_rate_cents: number; weekly_rate_cents: number; monthly_rate_cents: number;
  km_allowance_per_day: number; overage_cents_per_km: number; deposit_cents: number;
  delivery_fee_cents: number; pickup_fee_cents: number; cover: Photo | null; published_at: string | null; updated_at: string | null;
  /** 0093: the 3+ day rate and the 7+ day rate a day (a car priced in tiers), else null */
  multi_day_rate_cents?: number | null; long_term_rate_cents?: number | null;
  /** 0093: "Insurance included: no personal auto policy needed" and "No credit card needed: debit accepted" */
  insurance_included?: boolean; no_credit_card?: boolean;
  /** 0093: the model year is not confirmed yet; guideline rates (a partner's, confirmed after review) */
  year_approximate?: boolean; guideline_rates?: boolean;
  /** 0352: the website's fleet read (public.fleet) in the Trending order: the place, pinned by an Admin, and the Hot badge */
  trend_rank?: number; pinned?: boolean; hot?: boolean;
  /** demand steering (2000): this car draws more than its share of the requests; pages show similar cars first */
  popular?: boolean;
  /** r48 (3040): the cover is a sample photo: real cars' studio covers shown in turn over it (lib/studio-covers.ts) */
  studio?: Photo[];
  /** r50 (3701): how many studio renders the car's gallery has (0 with the placeholder): the card's photo count */
  rendered?: number;
}

export interface CarPage extends CarRow {
  description: string | null; features: string[]; faq: { question: string; answer: string }[];
  specs: Record<string, unknown>; seo_title: string | null; seo_description: string | null; indexable: boolean; photos: Photo[];
  // 0061: the written copy (features/seo/copy.ts) and the car's own published reviews
  copy?: { seo_title: string; meta_description: string; h1: string; intro: string; highlights: string[]; good_for: string[]; included: string[];
    pickup_delivery: string; requirements: string[]; faq: { question: string; answer: string }[] } | null;
  /** 0073: the copy fields a person wrote and locked (only those override the search text built from the car). */
  copy_locked?: string[];
  /** 0074: what tells this car apart from another of the same year, make and model (its colour or a short code); null when none. */
  seo_mark?: string | null;
  reviews?: { count: number; average: number | null; min_for_rating: number;
    items: Array<{ rating: number; title: string | null; body: string | null; name: string | null; month: string; reply: string | null; rewarded?: boolean }> };
}

export interface SiteSettings {
  brand_name: string; tagline: string | null; site_url: string; city: string; region: string; service_area: string;
  logo: { alt: string; dark: string | null; light: string | null; width: number | null; height: number | null; wordmark: string };
  favicon: string | null; og_image: string | null; phone: string | null; phone_display: string | null; whatsapp: string | null;
  whatsapp_display: string | null; roadside_phone: string | null; roadside_phone_display: string | null;
  public_email: string | null; owners_email: string | null; street_address: string | null; mailing_address: string | null;
  opening_hours_text: string | null; reply_wording: string | null; social_links: Record<string, string>;
  google_place_id: string | null; hst_number: string | null; listing_time_promise: string | null; featured_mode: string;
  seo: { title_suffix: string | null; default_title: string | null; default_description: string | null };
  airport_delivery: boolean | null; delivery_area_text: string | null;
  // 0061: search engine verification and the business name, address and phone for the structured data
  google_site_verification?: string | null; bing_site_verification?: string | null;
  business?: { name: string; street: string | null; city: string | null; region: string | null; postal_code: string | null; country: string; latitude: number | null; longitude: number | null };
  // the opening hours as data (0025): every day, or the days with their times
  opening_hours?: { days: number[]; open: string; close: string; always_open: boolean } | null;
}

export interface Fee { label: string; unit: string; amount_cents: number | null; cap_cents: number | null; percent_bps: number | null; grace_minutes: number | null }

export interface SiteFacts {
  hst_bps: number; max_rental_days: number; weekly_from_days: number; min_renter_age: number; standard_min_age: number;
  booking_min_notice_minutes: number; turnaround_buffer_minutes: number; take_deposit_lead_minutes: number;
  deposit_hold_max_days: number; deposit_release_business_days: number; deposit_holdback_days: number; refund_business_days: number;
  offer_expiry_hours: number; verification_due_hours_before_pickup: number; accepted_licence_classes: string[];
  other_licence_for_review: boolean; max_additional_drivers: number; max_baby_seats: number; request_note_max_chars: number;
  deductible_cents: number; non_refundable_discount_bps: number; damage_late_report_hours: number; incident_report_hours: number;
  payout_day: number; billing_day: number; notice_period_days: number; exit_notice_months?: number; kickback_bps: number; install_fee_cents: number;
  delivery_per_km_cents: number; delivery_min_cents?: number | null; delivery_max_cents?: number | null; privacy_officer_name: string | null; privacy_officer_email: string | null;
  company_email: string | null; incident_line_phone: string | null;
  /** r35 UX (1108): add-ons not returned */ unreturned?: { ev_charger_cents: number; phone_mount_cents: number; child_seat_cents: number; booster_seat_cents: number; other_times: number | string; other_min_cents: number };
  /** 7462: when the deposit is taken and what each way to pay means (Program settings) */ deposit_timing?: 'pickup_day' | 'handover'; deposit_auto_hour?: number; card_payments?: boolean;
  debit_deposit_multiplier?: number; offline_deposit_multiplier?: number; debit_deposit_fee_bps?: number;
  late_fee_hourly_bps?: number; late_fee_hourly_min_cents?: number; extension_discount_bps?: number; extension_short_discount_bps?: number; booking_buffer_minutes?: number;
  young_driver_bands: { code: string; from_age: number; to_age: number }[];
  fees: Record<string, Fee>; deposit_tiers_cents: number[]; km_choices: number[];
  email_aliases: Record<string, string>; airports: { code: string; name: string; surcharge_cents: number | null }[];
  cancellation: { grace_hours: number; grace_bps: number; early_hours: number; early_bps: number; late_hours: number; mid_bps: number; late_bps: number };
  /** 0280: the phone number box settings (no personal data) */
  phone_gate?: import('@/features/phone-gate/rules').GateRules;
}

export interface ContentBlock { key: string; page: string; kind: 'text' | 'rich_text' | 'faq' | 'list'; body: string | null; data: Record<string, unknown> }
export interface FaqItem { question: string; answer: string }
export interface SlotPhoto { alt: string; wide: { path: string; width: number; height: number }; tall: { path: string; width: number; height: number };
  /** REQ-108: a licensed stock photo's credit (Site content, the block's data), shown under the photo */
  credit?: { author: string; licence: string; source_url: string; licence_url?: string | null; source_name?: string | null } | null }
export interface CookieWording { version: string; title: string; text: string; accept: string; necessary: string; prefs: string; save: string; groups: { code: string; name: string; always: boolean; text: string }[];
  /** Notice and opt out (0075): where analytics start on with a notice, the notice and its labels. */
  notice?: string; ok?: string; optout?: string; notice_seconds?: number; implied_regions?: string[]; implied_exceptions?: string[] }
