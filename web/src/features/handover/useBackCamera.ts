'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { backCamera } from '@/features/vin/barcode';

// The back camera kept open in the page for several photos (the field Camera tab, REQ-953; the guided check-in, REQ-955). A
// photo is drawn from the picture on screen, so nothing goes to the phone's camera roll.
export function useBackCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const gone = useRef(false);
  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setOn(false); }, []);
  useEffect(() => { gone.current = false; return () => { gone.current = true; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; }; }, []);
  useEffect(() => {
    if (on && video.current && stream.current) { video.current.srcObject = stream.current; void video.current.play().catch(() => undefined); }
  }, [on]);
  const open = useCallback(async () => {
    setProblem(null);
    if (stream.current) return;
    if (!navigator.mediaDevices?.getUserMedia) { setProblem('This browser has no camera access here.'); return; }
    try {
      const s = await backCamera();
      if (gone.current) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current = s; setOn(true);
    } catch { setProblem('The camera is blocked. Allow it for this site in the browser, then try again.'); }
  }, []);
  /** The picture on screen as a JPEG of up to 1600 px; null while the camera is still starting. */
  const grab = useCallback(async (): Promise<Blob | null> => {
    const v = video.current;
    if (!v?.videoWidth) return null;
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  }, []);
  return { video, on, problem, open, stop, grab };
}
