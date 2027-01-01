// REQ-NOTBOOKING: the one wording for "a request is not a booking" (owner, Dec 6: renters' number one objection is
// thinking a request is a booking at a final price). Used by the car page, the request form, the confirmation page and
// the renter portal; the email, the text and the chat say the same in their own files. Keep the three points in step.
export const REQUEST_TITLE = 'This is a request, not a booking';
export const REQUEST_POINTS = [
  'Nothing is booked and nothing is charged yet.',
  'The price shown is an estimate. Your final price may be higher or lower.',
  'A salesperson will contact you and send an offer to accept.',
] as const;
// REQ-1442: an insurance replacement: no estimate, no offer price (the email says the same, renter_request_received)
export const REQUEST_POINTS_INSURER = [
  'Nothing is booked and nothing is charged yet.',
  'Your insurer sets the rate. We confirm it with them.',
  'A salesperson will contact you.',
] as const;
export const REQUEST_NEXT_INSURER = [
  ['We call your insurer', 'We confirm your claim and the rental your insurer approves.'],
  ['We confirm the car with you', 'Once your insurer approves it, we send you the rental agreement to sign.'],
] as const;
export const REQUEST_ONE_LINE = 'The price is an estimate and may go up or down. A salesperson sends you an offer to accept. Nothing is booked until you accept it.';
export const REQUEST_NEXT = [
  ['We review your request', 'We check the car, the dates and the price.'],
  ['A salesperson sends you an offer', 'It shows your final price, which may be higher or lower than the estimate, and anything we changed.'],
  ['You accept the offer', 'Only then is the car booked. You sign and pay at that point.'],
] as const;
