import { Act, type Field } from '@/features/admin/Act';

// Mark picked up: the record-now path of 0195 at the booked pickup time (photos, km and fuel later; Fleet gets the task).
// Its guards stay: the deposit taken or waived by an Admin, the renter's signature or an Admin's override, the agreement's
// claim check, every driver verified and the coverage confirmed. A refusal is shown as the database words it.
const markFields = (at: string): Field[] => [
  { name: 'at', label: 'Picked up at', type: 'datetime', value: at, required: true, hint: 'The booked pickup time. Change it if the car left at another time.' },
  { name: 'odometer_km', label: 'Odometer (km), if known', type: 'number' },
  { name: 'fuel_pct', label: 'Fuel or charge (%), if known', type: 'number' },
  { name: 'reason', label: 'Why it was not recorded', type: 'text', required: true, wide: true, value: 'Picked up; not recorded at the time' },
  { name: 'deposit_pending_reason', label: 'Deposit not taken yet: the car went owing it, because', type: 'text', wide: true, hint: 'Leave empty when the deposit is taken. The renter is asked for it each morning.' },
  { name: 'deposit_waiver_reason', label: 'Admin: deposit not taken, waive it because', type: 'text', wide: true, hint: 'Only when the deposit is not taken. An Admin only.' },
  { name: 'signature_override_reason', label: 'Admin: no renter signature on the check-in report, because', type: 'text', wide: true, hint: 'An Admin only. Recorded on the booking.' }];

export function MarkPickedUp({ booking, number, at, refresh }: { booking: string; number: string; at: string; refresh: string[] }) {
  return <Act ops action="handover_record_now" payload={{ booking, kind: 'pickup' }} label="Mark picked up" variant="primary" title={`Mark ${number} picked up`}
    fields={markFields(at)} refresh={refresh} done="Marked picked up. Fleet has a task to add the photos and readings." testId={`bn-mark-${number}`} />;
}
