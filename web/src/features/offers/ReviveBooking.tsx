import { Act, type Field } from '@/features/admin/Act';

// Revive (REQ-579, migration 5531): an expired booking comes back on the SAME booking number in one step, for a renter
// who paid or took the car but could not finish signing. The same price and dates (also when the pickup has passed), booked
// now, and the money received recorded; the renter gets the Sign and pay link. Admins only: it records payments.
export function ReviveBooking({ booking, refresh, testId = 'revive-booking' }: { booking: string; refresh: string[]; testId?: string }) {
  const fields: Field[] = [
    { name: 'reason', label: 'Why', type: 'text', required: true, placeholder: 'Paid by e-Transfer, could not sign on the phone' },
    { name: 'rental_paid_cents', label: 'Rental received', type: 'money', hint: 'Empty: nothing received yet.' },
    { name: 'deposit_paid_cents', label: 'Deposit received', type: 'money', hint: 'Empty: nothing received yet.' },
    { name: 'method', label: 'Paid by', type: 'select', value: 'e_transfer', options: [['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['card_terminal', 'Card terminal'], ['bank_transfer', 'Bank transfer'], ['cheque', 'Cheque'], ['other', 'Other']] },
    { name: 'received_on', label: 'Received on', type: 'date' },
    { name: 'reference', label: 'Reference', type: 'text' },
    { name: 'silent', label: 'Revive in silence (REQ-860)', type: 'bool', hint: 'The renter is not emailed or texted and gets no Sign and pay link; the signature is overridden by you. Use when they already paid, signed or had the car. Then record the trip or handover.' },
    { name: 'signature_override_reason', label: 'Silent only: why the signature is overridden', type: 'text', placeholder: 'Renter already had the car' },
    { name: 'overlap_reason', label: 'Car taken by another booking? Why both had it (Admin override)', type: 'text', hint: 'Only when the car is taken for these dates and both bookings really had it: the overlap is allowed, kept and shown on both bookings. Empty: a taken car refuses the revive.' },
  ];
  return <Act ops action="booking_revive" payload={{ booking }} label="Revive" title="Revive this booking (same number)" fields={fields} refresh={refresh}
    done="Revived on the same number: the renter has the Sign and pay link, and the payments are recorded." testId={testId} />;
}
