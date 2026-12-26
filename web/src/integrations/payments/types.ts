// The payments module (docs/architecture.md section 4). Card numbers never reach the app: the browser confirms a payment in
// the processor's own frame (Airwallex's Drop-in) and only processor ids come back. The words (PaymentIntent, its statuses)
// are Stripe's, kept as the shared vocabulary of the adapters and the database after Stripe was removed (REQ-689).
// Booking payments are authorized first (manual capture) and captured only after the database has
// confirmed the booking (docs/blueprint/02-booking-and-renter.md section 2, step 9).

export interface IntentCard {
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  funding: 'credit' | 'debit' | 'prepaid' | 'unknown';
  name: string | null;
  fingerprint: string | null;
  /** The issuing country (ISO two letters), when the processor gives it. */
  country?: string | null;
}

export type IntentStatus =
  | 'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing'
  | 'requires_capture' | 'canceled' | 'succeeded';

export interface Intent {
  /** Refunded on it so far, when the processor says (REQ-1446). */
  refundedCents?: number;
  id: string;
  status: IntentStatus;
  amountCents: number;
  amountCapturableCents: number;
  currency: string;
  clientSecret: string | null;
  metadata: Record<string, string>;
  customerId: string | null;
  paymentMethodId: string | null;
  chargeId: string | null;
  card: IntentCard | null;
  /** The processor's decline message, in plain words, when the last attempt failed. */
  lastError: string | null;
  /** The processor's code for that failure (insufficient_funds, account_closed, ...): a returned debit is retried only for insufficient funds (0053). */
  lastErrorCode?: string | null;
  /** card, or eft_debit (REQ-792: the owner's pre-authorized bank debit at Airwallex); acss_debit and card_present are past Stripe payments, read only. */
  methodType: 'card' | 'eft_debit' | 'acss_debit' | 'card_present' | null;
  /** When an uncaptured card hold lapses (seconds since 1970), when the processor says (0201). */
  captureBefore?: number | null;
  /** 0541: the bank gave an extended authorization (payment_method_details.card.extended_authorization.status enabled) */
  extendedAuth?: boolean;
  /** The bank account of a pre-authorized debit (never the full number). */
  bank: { name: string | null; last4: string } | null;
  /** The pre-authorized debit mandate the owner accepted, kept for the monthly debit. */
  mandateId: string | null;
}

/** An owner invoice paid on the pay page by card: automatic capture. */
export interface InvoiceIntentRequest {
  invoiceId: string;
  invoiceNumber: string;
  ownerId: string;
  amountCents: number;
  customerId: string;
  description: string;
  idempotencyKey: string;
}

/** Add-ons bought after booking with no card on file (migration 0079): one card payment, captured at once. */
export interface AddonIntentRequest {
  bookingId: string;
  bookingNumber: string;
  amountCents: number;
  customerId: string;
  description: string;
  idempotencyKey: string;
}
/** A gift card bought on /gift-cards (migration 3600): one card payment, captured at once, the card not saved. */
export interface GiftIntentRequest {
  giftCardId: string;
  amountCents: number;
  customerId: string;
  description: string;
  idempotencyKey: string;
}
export interface BookingIntentRequest {
  bookingId: string;
  bookingNumber: string;
  offerVersion: number;
  amountCents: number;
  customerId: string;
  description: string;
  idempotencyKey: string;
}

export interface OffSessionChargeRequest {
  customerId: string;
  paymentMethodId: string;
  amountCents: number;
  /** 0261: manual places a hold (the deposit on the pickup day), captured later; automatic (the default) charges */
  capture?: 'automatic' | 'manual';
  /** 0541: a deposit hold only (capture manual): ask for an extended authorization (up to about 30 days) if available,
   *  falling back to a standard hold when the processor refuses it. Never for a rental charge. */
  extendedHold?: boolean;
  description: string;
  metadata: Record<string, string>;
  idempotencyKey: string;
}

/** A card payment staff start from a booking (0129): the renter enters the card in the processor's frame, on their phone (a pay
 *  link) or on the staff device handed to them. manual: a deposit hold (captured later or released). */
export interface StaffIntentRequest {
  amountCents: number;
  customerId: string;
  capture: 'automatic' | 'manual';
  /** r42: a deposit hold only (capture manual): ask for an extended authorization (up to about 30 days) if available,
   *  falling back to a standard hold when the processor refuses it. Never for a payment, a balance or a later charge. */
  extendedHold?: boolean;
  description: string;
  metadata: Record<string, string>;
  idempotencyKey: string;
  /** REQ-1309: who pays when there is no saved customer (an invoice to anyone): name, email, phone for the processor's checks */
  payer?: Record<string, unknown> | null;
}
/** Saving a card for later (a SetupIntent), shaped as an Intent of 0 (status succeeded once the card is saved). */
export interface CardSetupRequest {
  customerId: string;
  description: string;
  metadata: Record<string, string>;
  idempotencyKey: string;
}

/** A refund of a card payment (all or part), sent once whatever happens: the idempotency key is the refund's. */
export interface RefundRequest {
  paymentIntentId: string | null;
  chargeId: string | null;
  amountCents: number;
  idempotencyKey: string;
  metadata: Record<string, string>;
}
export interface Refund {
  id: string;
  /** succeeded, pending (the bank has not confirmed yet), failed or canceled */
  status: 'succeeded' | 'pending' | 'failed' | 'canceled' | 'requires_action';
  amountCents: number;
  failureReason: string | null;
}

/** REQ-792: an owner sets up the pre-authorized debit of their fees: a Canadian bank account the processor keeps for later
 *  debits (a payment consent). The numbers pass through the server once, to the processor, and are never stored or logged. */
export interface DebitSetupRequest {
  ownerId: string;
  customerId: string;
  accountHolder: string;
  ownerEmail: string;
  business: boolean;
  institution: string;
  transit: string;
  account: string;
  /** Where Airwallex sends the owner back to: Account > Banking. */
  returnUrl: string;
  idempotencyKey: string;
}
export interface DebitConsent {
  id: string;
  customerId: string | null;
  /** pending: the bank account is being verified (small deposits); verified: usable; failed: verification refused; disabled: cancelled */
  status: 'pending' | 'verified' | 'failed' | 'disabled';
  bank: { name: string | null; last4: string } | null;
  /** What the owner does next, in plain words (the small deposits to confirm), or null. */
  next: string | null;
  lastError: string | null;
}
/** One debit of an owner invoice against a verified consent (merchant initiated). */
export interface DebitChargeRequest {
  customerId: string;
  consentId: string;
  amountCents: number;
  description: string;
  metadata: Record<string, string>;
  idempotencyKey: string;
}

export interface PaymentsAdapter {
  /** airwallex (REQ-741), off (no card payments: the e-Transfer fallback), fake (local work and tests) */
  readonly name: 'airwallex' | 'fake' | 'off';
  /** The renter as a processor customer, so the card can be saved for later charges. */
  createCustomer(r: { email: string; name: string; renterId?: string; ownerId?: string; idempotencyKey: string }): Promise<{ id: string }>;
  /** An owner invoice paid by card. */
  createInvoiceIntent(r: InvoiceIntentRequest): Promise<Intent>;
  /** A card-only PaymentIntent with manual capture that saves the card for off-session use. */
  createBookingIntent(r: BookingIntentRequest): Promise<Intent>;
  /** A card PaymentIntent for the add-ons a renter owes (0079): captured at once, the card not saved. */
  createAddonIntent(r: AddonIntentRequest): Promise<Intent>;
  /** A card PaymentIntent for a gift card (3600): captured at once, the card not saved, no HST (it is charged on redemption). */
  createGiftIntent(r: GiftIntentRequest): Promise<Intent>;
  retrieveIntent(id: string): Promise<Intent>;
  /** Captures an authorization; amountCents captures part of it (the rest is released). */
  captureIntent(id: string, idempotencyKey: string, amountCents?: number): Promise<Intent>;
  /** A card payment or deposit hold started by staff (0129). */
  createStaffIntent(r: StaffIntentRequest): Promise<Intent>;
  /** r42: a deposit hold not confirmed yet stops asking for an extended authorization (the processor refused it as the renter
   *  confirmed the card): the same intent and client secret, so the pay page tries again at once. */
  standardHold(id: string, idempotencyKey: string): Promise<Intent>;
  /** Save a card for later charges, no money (0129). */
  createCardSetup(r: CardSetupRequest): Promise<Intent>;
  retrieveCardSetup(id: string): Promise<Intent>;
  /** Voids an authorization: nothing is charged. `onlyOpen` refuses one the renter's card has just gone through on (held or being checked). */
  cancelIntent(id: string, idempotencyKey: string, onlyOpen?: boolean): Promise<Intent>;
  /** Charges the saved Card on File (extensions, later charges). */
  chargeOffSession(r: OffSessionChargeRequest): Promise<Intent>;
  /** REQ-946: the payment an earlier chargeOffSession of this request made, or null when it made none. Moves nothing; throws when it cannot say. */
  findOffSession(r: OffSessionChargeRequest): Promise<Intent | null>;
  /** Refunds a card payment; a repeated call with the same key returns the same refund. */
  refund(r: RefundRequest): Promise<Refund>;
  /** REQ-792: saves an owner's bank account for the pre-authorized debit (verification by small deposits). */
  createDebitConsent(r: DebitSetupRequest): Promise<DebitConsent>;
  retrieveDebitConsent(id: string): Promise<DebitConsent>;
  /** REQ-792: debits an owner invoice from a verified consent. The result may be pending for days (the bank's clearing). */
  chargeDebit(r: DebitChargeRequest): Promise<Intent>;
}
