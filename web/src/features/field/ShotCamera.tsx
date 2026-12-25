'use client';
import { useRef, useState } from 'react';
import { FdIcon } from './icons';
import { useRearCamera } from './use-rear-camera';
import './shot-camera.css';

// REQ-1300: the check-in and check-out photos with the camera left open, one tap a photo. The phone's own camera took three
// taps a photo (open, shoot, use it). REQ-1371: no shot list: take everything, the site sorts them into angles. Every photo
// goes to the upload queue: kept on the phone, sent when there is signal.
export function ShotCamera({ count, take }: { count: number; take: (f: File) => void }) {
  const { video, on, open: start, close, shoot: picture } = useRearCamera();
  const dlg = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setNote(null);
    const why = await start();
    if (why) { setNote(`${why} Or add the photos below.`); return; }
    dlg.current?.showModal();
  };
  const shoot = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const b = await picture(2048, 0.85);
      if (b) take(new File([b], 'photo.jpg', { type: 'image/jpeg' }));
    } finally { setBusy(false); }
  };
  return (<>
    <button type="button" className="btn btn--primary fd-wide" onClick={() => void open()} data-testid="shots-camera"><FdIcon name="camera" />Take photos</button>
    {note && <p className="alert alert--error" role="alert"><span>{note}</span></p>}
    <dialog ref={dlg} className="fd-cam-dlg" aria-label="Camera" onClose={close}>
      {on && <div className="fd-cam-dlg__in">
        <video ref={video} playsInline muted aria-label="What the camera sees" />
        <div className="fd-cam-dlg__head" aria-live="polite">
          <p><b data-testid="shots-now">{count} taken</b></p>
          <p className="small">All sides, inside, the dashboard and any damage.</p>
        </div>
        <div className="fd-cam-dlg__bar">
          <button type="button" className="btn btn--ghost" onClick={() => dlg.current?.close()} data-testid="shots-close">Done</button>
          <button type="button" className="fd-cam-dlg__shoot" disabled={busy} onClick={() => void shoot()} data-testid="shots-shoot"><span className="vh">Take this photo</span></button>
        </div>
      </div>}
    </dialog>
  </>);
}
