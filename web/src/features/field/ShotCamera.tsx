'use client';
import { useEffect, useRef, useState } from 'react';
import { FdIcon } from './icons';
import { useRearCamera } from './use-rear-camera';
import './shot-camera.css';

export interface ShotToTake { seq: number; shot: string; guide: string | null }

// REQ-1300: the photo set of a check-in or check-out with the camera left open. The phone's own camera took three taps a photo
// (open, shoot, use it), about 57 for the 19 photos of a check-in; here it is one tap a photo, and the next shot's name comes up by
// itself. Every photo goes to the same queue: kept on the phone, sent when there is signal.
export function ShotCamera({ todo, taken, total, take, tip }: { todo: ShotToTake[]; taken: number; total: number; take: (s: ShotToTake, f: File) => Promise<void>; tip: string | null }) {
  const { video, on, open: start, close, shoot: picture } = useRearCamera();
  const dlg = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const [last, setLast] = useState<ShotToTake | null>(null);
  const [redo, setRedo] = useState<ShotToTake | null>(null);
  const [busy, setBusy] = useState(false);
  const now = redo ?? todo[0] ?? null;
  // the last photo is taken: the camera closes by itself
  useEffect(() => { if (on && !now) { close(); dlg.current?.close(); } }, [on, now, close]);
  const open = async () => {
    setNote(null);
    const why = await start();
    if (why) { setNote(`${why} Or take each photo with the phone's camera below.`); return; }
    dlg.current?.showModal();
  };
  const shoot = async () => {
    if (!now || busy) return;
    setBusy(true);
    try {
      const b = await picture(2048, 0.85);
      if (!b) return;
      await take(now, new File([b], `${now.shot}.jpg`, { type: 'image/jpeg' }));
      setLast(now); setRedo(null);
    } finally { setBusy(false); }
  };
  return (<>
    <button type="button" className="btn btn--primary fd-wide" onClick={() => void open()} data-testid="shots-camera"><FdIcon name="camera" />Take the photos ({taken ? `${total - taken} left` : total})</button>
    {note && <p className="alert alert--error" role="alert"><span>{note}</span></p>}
    <dialog ref={dlg} className="fd-cam-dlg" aria-label="Camera" onClose={close}>
      {on && <div className="fd-cam-dlg__in">
        <video ref={video} playsInline muted aria-label="What the camera sees" />
        <div className="fd-cam-dlg__head" aria-live="polite">
          <p><b data-testid="shots-now">{now ? now.shot.replace(/_/g, ' ') : ''}</b><span>{redo ? 'Again' : `${taken + 1} of ${total}`}</span></p>
          {now?.guide && <p className="small">{now.guide}</p>}
          {tip && <p className="fd-cam-dlg__tip" role="status">{tip}</p>}
        </div>
        <div className="fd-cam-dlg__bar">
          <button type="button" className="btn btn--ghost" onClick={() => dlg.current?.close()} data-testid="shots-close">Close</button>
          <button type="button" className="fd-cam-dlg__shoot" disabled={busy} onClick={() => void shoot()} data-testid="shots-shoot"><span className="vh">Take this photo</span></button>
          <button type="button" className="btn btn--ghost" disabled={!last || !!redo} onClick={() => setRedo(last)} data-testid="shots-redo">Redo last</button>
        </div>
      </div>}
    </dialog>
  </>);
}
