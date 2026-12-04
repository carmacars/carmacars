import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_RECORD_SECONDS, pickRecorderType } from './dictate-core';

// REQ-745: speak the description of a bug report. Only the words are kept: the recording is used to make them and then thrown
// away (Abbas, Dec 4: submit the transcription, never the clip). Where the browser has its own speech recognition (Chrome, Edge, Android) the words appear while the
// person speaks; where it has none (Safari, iOS, Firefox) or it fails, the clip is turned into text by the server's own
// speech model when they stop (POST /api/bug-report/transcribe). No paid service is used.
type RecResult = { isFinal: boolean; 0: { transcript: string } };
type Rec = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<RecResult> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
type RecCtor = new () => Rec;
const recognitionCtor = (): RecCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export type DictState = 'idle' | 'listening' | 'transcribing';

export function supportsRecording(): boolean {
  return typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<DictState>('idle');
  const [interim, setInterim] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);
  const mr = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heard = useRef(false);
  const live = useRef(false);
  const started = useRef(0);
  const chunks = useRef<Blob[]>([]);
  const cb = useRef(onText);
  useEffect(() => { cb.current = onText; }, [onText]);

  const release = useCallback(() => {
    live.current = false;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    try { rec.current?.abort(); } catch { /* already stopped */ }
    rec.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);
  useEffect(() => () => { release(); try { if (mr.current?.state === 'recording') mr.current.stop(); } catch { /* gone */ } }, [release]);

  const stop = useCallback(() => {
    live.current = false;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    try { rec.current?.stop(); } catch { /* already stopped */ }
    if (mr.current && mr.current.state === 'recording') mr.current.stop(); else { release(); setState('idle'); }
  }, [release]);

  const start = useCallback(async () => {
    setNote(null); setInterim('');
    if (!supportsRecording()) { setNote('This browser cannot use the microphone. Type the report.'); return; }
    let s: MediaStream;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { setNote('The microphone is blocked. Allow it for this site in the browser, then press the microphone again.'); return; }
    stream.current = s;
    heard.current = false; chunks.current = []; started.current = Date.now(); live.current = true;
    const type = pickRecorderType((t) => MediaRecorder.isTypeSupported(t));
    let m: MediaRecorder;
    try { m = new MediaRecorder(s, type ? { mimeType: type, audioBitsPerSecond: 64_000 } : { audioBitsPerSecond: 64_000 }); }
    catch { release(); setNote('This browser cannot record. Type the report.'); return; }
    mr.current = m;
    m.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    m.onstop = async () => {
      const seconds = Math.max(1, Math.round((Date.now() - started.current) / 1000));
      const blob = new Blob(chunks.current, { type: m.mimeType || type || 'audio/webm' });
      release(); setInterim('');
      if (!blob.size) { setState('idle'); setNote('Nothing was recorded. Try again.'); return; }
      if (!heard.current) {
        setState('transcribing');
        try {
          const fd = new FormData();
          fd.set('audio', blob, `voice.${blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'}`);
          fd.set('seconds', String(seconds));
          const res = await fetch('/api/bug-report/transcribe', { method: 'POST', body: fd });
          const j = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; message?: string };
          if (res.ok && j.ok && j.text) cb.current(j.text);
          else setNote(j.ok && !j.text ? 'No words were heard. Speak closer to the microphone, or type the report.' : `${j.message ?? 'The recording could not be turned into text.'} Type the report instead.`);
        } catch { setNote('The recording could not be turned into text (no connection). Type the report instead.'); }
      }
      setState('idle');
    };
    m.start(1000);
    const R = recognitionCtor();
    if (R) {
      const r = new R();
      r.lang = 'en-CA'; r.continuous = true; r.interimResults = true;
      r.onresult = (e) => {
        let live_ = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i]!;
          if (res.isFinal) { const t = res[0].transcript.trim(); if (t) { heard.current = true; cb.current(t); } } else live_ += res[0].transcript;
        }
        setInterim(live_);
      };
      // a refused or failed recognition falls back to the server when they stop; the recording carries on
      r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') { rec.current = null; } };
      // Chrome ends recognition after a pause: start it again while they are still speaking
      r.onend = () => { if (live.current && rec.current === r) { try { r.start(); } catch { /* busy */ } } };
      rec.current = r;
      try { r.start(); } catch { rec.current = null; }
    }
    setState('listening');
    timer.current = setTimeout(stop, MAX_RECORD_SECONDS * 1000);
  }, [release, stop]);

  const discard = useCallback(() => setNote(null), []);
  return { state, interim, note, start, stop, discard };
}
