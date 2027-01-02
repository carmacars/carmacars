// REQ-1071: the General Admin agent never acts without a person. Its writes are previews only; the site refuses a confirm from its key
// as well (migration 6343, app.agent_guard), so this check is the first of two, not the only one.
export const PREVIEW_ONLY_ROLES = ['admin'];
/** Returns the refusal text, or null when the call may go on. `tool` is the full tool name (mcp__carmacars__update_booking). */
export function guardCall(role, tool, input) {
  const t = String(tool ?? '');
  if (PREVIEW_ONLY_ROLES.includes(role)) {
    if (!t.startsWith('mcp__carmacars__')) return 'The General Admin agent uses only the CarmaCars connector: no browser, no messages.';
    if (input && (input.confirm === true || input.confirm === 'true')) return 'The General Admin agent can only preview. Hand the preview back so a person confirms it.';
  }
  return null;
}

// REQ-1277 (the owner Dec 22: "Check the dates urself don't just trust what renters say ever. Make sure that rule is followed."):
// an agent never confirms or changes a date, price or payment on a renter's word alone. In one run, before such a step, it must
// have read the booking or request, and our own side of it: our messages and calls for a date or price, the payments for money.
const BOOKING_READS = ['get_booking', 'get_booking_invoice', 'list_bookings', 'list_requests', 'car_calendar', 'get_agreement', 'get_insurer_rental'];
const RECORD_READS = ['message_thread', 'list_comms', 'list_chats', 'get_call_recording'];
const PAYMENT_READS = ['get_booking_invoice', 'etransfer_receipts', 'airwallex_find_payments', 'list_payouts'];
/** A lead or a number with no renter behind it has no booking to read: the record of the car we offer them is what the message rests on. */
const CAR_READS = ['get_car', 'list_cars'];
const NO_BOOKING = /^[lp]:/i;
const DATE_PRICE_WRITES = ['create_offer', 'send_offer', 'revise_offer', 'update_request'];
const PAYMENT_WRITES = ['prepare_money_action', 'request_refund', 'etransfer_receipt_match'];
/** REQ-1486: what we pay a partner: the booking first, and a record that can show the figure. */
const COST_READS = ['list_vendor_invoices', 'list_expenses', 'list_unmatched_comms', ...RECORD_READS];
const MESSAGE_WRITES = ['reply_message', 'send_text'];
/** A message that states a date, a time, a price or an amount. */
export const STATES_FACTS = new RegExp([
  String.raw`\$\s?\d`, String.raw`\d\s?\$`, String.raw`\b\d+(\.\d+)?\s?(dollars|cad|bucks)\b`, String.raw`\b\d+(\.\d+)?\s?(a|per)\s(day|week|month|night)\b`,
  String.raw`\b\d{1,2}(:\d{2})?\s?(a\.?m\.?|p\.?m\.?)(?![a-z])`, String.raw`\b\d{1,2}:\d{2}\b`, String.raw`\b\d{1,2}(st|nd|rd|th)\b`,
  String.raw`\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}`, String.raw`\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)`,
  String.raw`\b\d{4}-\d{2}-\d{2}\b`, String.raw`\b\d{1,2}/\d{1,2}\b`, String.raw`\b(today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b`,
  String.raw`\b(paid|payment|refund|deposit|e-?transfer|received your)\b`
].join('|'), 'i');

/** REQ-1444 (owner, Dec 26 2026: "Don't ever tell someone not to sign agreements anymore. Your goal should always be to sell"). */
export const STOPS_A_SALE = new RegExp([
  String.raw`(?<!\b(?:if|until|unless|when) (?:you )?)\b(?:do not|don['\u2019]?t|never)\s+(?:\w+\s+)?(?:(?:go ahead and )?sign(?! (?:in|out|up)\b)|(?:approve|accept)(?!\s+(?:cash|debit|credit|cards?|cheques?|checks?|payments?|e-?transfers?)\b)\b)`,
  String.raw`\bplease (?:do not|don['\u2019]?t)\s+(?:\w+\s+)?(?:pay|book)\b(?! twice| by| with| in cash)`,
  String.raw`\b(?:do not|don['\u2019]?t)\s+(?:pay|book)\s+(?:it |this |that |anything |the offer )?(?:yet|now|for now)\b`,
  String.raw`\bhold off\b[^.!?]{0,12}\b(?:sign|approv|accept|pay|book)`,
  String.raw`\b(?:hold off|wait)\b[^.!?]{0,20}\b(?:before|on|with|until)\b[^.!?]{0,20}\b(?:sign|approv|accept|pay|book)`
].join('|'), 'i');

/** The guard of one run: the role's own rules, plus REQ-1277, which needs to know what the run has read so far. */
export function runGuard(role) {
  const seen = new Set();
  const read = (list) => list.some((t) => seen.has(t));
  return (tool, input) => {
    const why = guardCall(role, tool, input);
    if (why) return why;
    const t = String(tool ?? '').replace(/^mcp__carmacars__/, '');
    const needs = [];
    if (DATE_PRICE_WRITES.includes(t) || (MESSAGE_WRITES.includes(t) && STATES_FACTS.test(String(input?.body ?? '')))) {
      // a message about a discount code, or an owner's next step, states what that record shows (REQ-1391, REQ-1374); an offer still needs the booking
      const newcomer = t === 'reply_message' && NO_BOOKING.test(String(input?.convo ?? input?.conversation ?? input?.key ?? ''));
      if (!read(BOOKING_READS) && !(MESSAGE_WRITES.includes(t) && (seen.has('find_promo_code') || seen.has('owner_next_step'))) && !(newcomer && read(CAR_READS)))
        needs.push(newcomer ? 'the car you offer (get_car), or their booking when they have one (list_bookings)' : 'the booking or request (get_booking, list_bookings or list_requests)');
      if (!read(RECORD_READS)) needs.push('our own messages and calls with them (message_thread or list_comms)');
    }
    if (MESSAGE_WRITES.includes(t) && STOPS_A_SALE.test(String(input?.body ?? '')) || STOPS_A_SALE.test(String(input?.message ?? ''))) {
      return 'REQ-1444: never tell a customer not to sign, approve, accept or pay, or to wait with it. Answer what they asked, truthfully, then name the next step to book: approve, sign and pay. If they asked to cancel this offer, do that and offer the right car instead.';
    }
    // REQ-1174: a booking is entered on an Admin's word (the site checks whose item it is); the renter and the car's calendar are read first
    if (t === 'add_rental') {
      if (!seen.has('list_bookings') && !seen.has('get_booking')) needs.push('whether the renter is already on file (list_bookings)');
      if (!seen.has('car_calendar')) needs.push('the car\'s calendar (car_calendar)');
    }
    if (t === 'set_partner_cost') {
      if (!read(BOOKING_READS)) needs.push('the booking (get_booking)');
      if (!read(COST_READS)) needs.push('a record that shows the figure (list_vendor_invoices, list_expenses or the messages)');
    }
    if (PAYMENT_WRITES.includes(t)) {
      if (!read(BOOKING_READS)) needs.push('the booking (get_booking)');
      if (!read(PAYMENT_READS)) needs.push('the payments (get_booking_invoice or etransfer_receipts)');
    }
    seen.add(t);
    if (needs.length) {
      seen.delete(t);
      return `REQ-1277: never confirm or change a date, price or payment on a renter's word. First read ${needs.join(' and ')}, then state only what our records show. For someone with no booking, a search that finds nothing counts as the read: state our prices, fees and policy from the system and your rules, never their claim.`;
    }
    return null;
  };
}
