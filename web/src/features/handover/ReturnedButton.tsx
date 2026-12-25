'use client';
import { useId, useRef, useState } from 'react';
import { HandoverOneScreen } from './HandoverOneScreen';
import { handoverBookingId } from '@/server/actions/self-handover';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// r32 one-tap return: "Returned" on every overdue and due-today booking on rent (Today, Bookings > Now, the booking page,
// the late return panel, the staff and field boards).
// REQ-713 (Dec 4): the dialog had only the time, km and fuel, so staff could not add photos (BR-451, BR-452). It opens the
// one-screen check-out: photos and PDF scans from the camera roll or Files, the dashboard reading, a note, and the button
// that reuses the check-in photos (REQ-684). REQ-558: "No photos now" under it records the return with the skip written
// down and Fleet gets the task for the photos (the 0195 record-now path).
export function ReturnedButton({ booking, number, refresh = [], variant = 'primary', testId }: {
  booking: string; number: string; refresh?: string[]; variant?: 'primary' | 'ghost'; testId?: string;
}) {
  const id = testId ?? `returned-${number}`;
  const t = useId().replace(/:/g, '');
  const dlg = useRef<HTMLDialogElement>(null);
  // the form mounts when the dialog opens, so each opening starts empty
  const [open, setOpen] = useState(false);
  // Today and the due list only know the number; the photo upload needs the booking's id
  const [uid, setUid] = useState<string | null>(UUID.test(booking) ? booking : null);
  const [bad, setBad] = useState('');
  const show = () => {
    setOpen(true); dlg.current?.showModal();
    if (!uid) void handoverBookingId(number).then((r) => (r.ok ? setUid(r.data.id) : setBad(r.message)));
  };
  return (<>
    <button className={`btn btn--sm ${variant === 'primary' ? 'btn--primary' : 'btn--ghost'}`} type="button" aria-haspopup="dialog" data-testid={id}
      onClick={show}>Returned</button>
    <dialog ref={dlg} className="adm-dialog" aria-labelledby={`${t}-h`} onClose={() => setOpen(false)} data-testid={`${id}-dialog`}>
      <h2 className="d4" id={`${t}-h`}>Check out {number} (return)</h2>
      {open && bad && <p className="small adm-late" role="alert">{bad}</p>}
      {open && uid && <HandoverOneScreen booking={uid} number={number} kind="return" who="staff" refresh={refresh} />}
      <div className="row"><button className="btn btn--ghost btn--sm" type="button" onClick={() => dlg.current?.close()}>Close</button></div>
    </dialog>
  </>);
}
