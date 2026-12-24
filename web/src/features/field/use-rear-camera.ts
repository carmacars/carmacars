'use client';
import { useEffect, useRef, useState } from 'react';

// The phone's rear camera kept open in the page (REQ-953; REQ-1300 shares it): the Camera tab and the check-in and check-out
// photos. A shot is one tap: it is cut from the live picture, never saved to the phone's camera roll.
export function useRearCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [on, setOn] = useState(false);
  const off = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => off, []);
  // the video element is on the page once `on` is: the stream goes to it then
  useEffect(() => { if (on && video.current && stream.current) { video.current.srcObject = stream.current; void video.current.play().catch(() => undefined); } }, [on]);
  /** Opens it; the reason in words when it cannot. */
  async function open(): Promise<string | null> {
    if (!navigator.mediaDevices?.getUserMedia) return 'This browser has no camera access here.';
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
      setOn(true);
      return null;
    } catch { return 'The camera is blocked. Allow it for this site in the browser, then try again.'; }
  }
  const close = () => { off(); setOn(false); };
  /** The picture on the screen now, as a JPEG no longer than maxEdge; null while the camera is still starting. */
  function shoot(maxEdge: number, quality = 0.85): Promise<Blob | null> {
    const v = video.current;
    if (!v || !v.videoWidth) return Promise.resolve(null);
    const c = document.createElement('canvas');
    const k = Math.min(1, maxEdge / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  }
  return { video, on, open, close, shoot };
}
