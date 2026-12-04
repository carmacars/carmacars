'use client';
import { useId, useRef, useState } from 'react';
import { Act, type Field } from '@/features/admin/Act';
import { HandoverOneScreen } from './HandoverOneScreen';
import { RETURNED_REASON } from './returned';

// r32 one-tap return: "Returned" on every overdue and due-today booking on rent (Today, Bookings > Now, the booking page,
// the late return panel, the staff and field boards).
// REQ-713 (Dec 4): the dialog had only the time, km and fuel, so staff could not add photos (BR-451, BR-452). It now opens
// the one-screen check-out: photos and PDF scans from the camera roll or Files, the dashboard reading, a note, and the
// button that reuses the check-in photos (REQ-684). "Mark returned now, photos later" stays below it for a car that is
// back with no time for photos: it records through the 0195 record-now path and Fleet gets the task for the photos.
const fields = (): Field[] => [
  { name: 'at', label: 'Returned at', type: 'datetime', value: new Date().toISOString(), required: true, hint: 'Now, or earlier. Late return charges follow this time.' },
  { name: 'odometer_km', label: 'Odometer (km), if known', type: 'number', min: 0 },
  { name: 'fuel_pct', label: 'Fuel or charge (%), if known', type: 'number', min: 0, max: 100 }];

export function ReturnedButton({ booking, number, refresh = [], variant = 'primary', testId }: {
  booking: string; number: string; refresh?: string[]; variant?: 'primary' | 'ghost'; testId?: string;
}) {
  const id = testId ?? `returned-${number}`;
  const t = useId().replace(/:/g, '');
  const dlg = useRef<HTMLDialogElement>(null);
  // the form mounts when the dialog opens, so each opening starts empty
  const [open, setOpen] = useState(false);
  return (<>
    <button className={`btn btn--sm ${variant === 'primary' ? 'btn--primary' : 'btn--ghost'}`} type="button" aria-haspopup="dialog" data-testid={id}
      onClick={() => { setOpen(true); dlg.current?.showModal(); }}>Returned</button>
    <dialog ref={dlg} className="ad-dialog" aria-labelledby={`${t}-h`} onClose={() => setOpen(false)} data-testid={`${id}-dialog`}>
      <h2 className="d4" id={`${t}-h`}>Check out {number} (return)</h2>
      {open && <HandoverOneScreen booking={booking} number={number} kind="return" who="staff" refresh={refresh} />}
      <details data-testid={`${id}-later`}><summary className="small link">No time for photos: mark returned now, add them later</summary>
        <Act ops inline action="handover_record_now" payload={{ booking, kind: 'return', reason: RETURNED_REASON }} label="Mark returned"
          fields={fields()} refresh={refresh} done="Returned. Fleet has a task to add the photos and readings; the deposit can be settled." testId={id} /></details>
      <div className="row"><button className="btn btn--ghost btn--sm" type="button" onClick={() => dlg.current?.close()}>Close</button></div>
    </dialog>
  </>);
}
