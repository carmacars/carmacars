// r35a (1303): the rideshare and delivery platforms a renter can make documents for, and the letters' facts.
export type RidesharePlatform = 'uber' | 'lyft' | 'doordash' | 'uber_eats' | 'instacart' | 'other';
export const RIDESHARE_PLATFORMS: ReadonlyArray<readonly [RidesharePlatform, string]> = [
  ['uber', 'Uber'], ['lyft', 'Lyft'], ['doordash', 'DoorDash'], ['uber_eats', 'Uber Eats'], ['instacart', 'Instacart'], ['other', 'Other']];

export interface RideshareFacts {
  open: boolean; booking_id: string; booking_number: string; status: string; pickup_at: string; return_at: string; issued_at: string;
  company: { legal_name: string | null; trade_name: string | null; address: string | null; phone: string | null; email: string | null };
  car: { year: number | null; make: string | null; model: string | null; colour: string | null; plate: string | null; vin: string | null };
  renter: string | null; drivers: string[];
  coverage: { kind: 'own_policy' | 'card' | 'plan' | 'none'; confirmed: boolean; insurer_name: string | null; policy_expiry: string | null; card_brand: string | null; card_last4: string | null;
    plan_provider: string | null } | null;
  coverage_card: { short: string | null; proof_words: string } | null;
  fleet_policy: { insurer_name: string; policy_number: string; effective_on: string; expires_on: string; named_insured: string | null } | null;
  agreement_document_id: string | null;
  requests: Array<{ id: string; platforms: RidesharePlatform[]; other_platform: string | null; created_at: string; labels: string[];
    status: 'waiting' | 'ready'; ready_at: string | null; files: RideshareFile[] }>;
}
/** A file staff uploaded for a request (6545): the insurance slip, the safety certificate or another document. */
export interface RideshareFile { id: string; kind: 'insurance_slip' | 'safety_certificate' | 'other'; label: string; document_id: string; created_at: string }
export const RIDESHARE_FILE_KINDS: ReadonlyArray<readonly [RideshareFile['kind'], string]> = [['insurance_slip', 'Insurance slip (pink slip)'], ['safety_certificate', 'Safety certificate'], ['other', 'Other document']];

// REQ-1024: the agreement copy and the two letters are made at once; the insurance slip and the safety certificate are made by hand.
// One place for the words, for the site and the app.
export const RIDESHARE_WAIT = '2 to 12 hours';
export const RIDESHARE_WAIT_NOTE = `The agreement copy and the letters are ready now. Our team makes the insurance slip and the safety certificate by hand, which takes ${RIDESHARE_WAIT}. We email you when they are ready.`;
export const RIDESHARE_MADE_NOTE = `Your request is in. The letters are below. The insurance slip and the safety certificate take ${RIDESHARE_WAIT}: we email you when they are ready.`;

export type LetterKind = 'coverage' | 'vehicle';

/** The car in words: "2023 Toyota Corolla, white". */
export function carWords(c: RideshareFacts['car']): string {
  return [[c.year, c.make, c.model].filter(Boolean).join(' '), c.colour].filter(Boolean).join(', ');
}

/** Which platforms the renter can still pick ("other" needs its name). */
export function rideshareProblem(picked: RidesharePlatform[], other: string): string | null {
  if (!picked.length) return 'Pick at least one platform.';
  if (picked.includes('other') && other.trim().length < 2) return 'Name the other platform.';
  return null;
}
