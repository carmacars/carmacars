'use client';
import './bug-report.css';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { installBugRing, bugRingEntries } from './install';
import { capturePage, captureScreen } from './capture';
import { describeOverlays, topOverlay, type Overlay } from './overlay';
import { useDictation, supportsRecording } from './dictate';
import { joinSpoken } from './dictate-core';
import { MAX_SHOTS, MAX_SHOT_BYTES, MIN_HAPPENED, SEVERITIES, type Severity } from './logs';

// Release 37 (2340): "Report a bug" in the frame of the Admin portal and every staff portal (office and field). Pressing it
// takes a picture of the page first (masked: capture.ts), then opens the form: what happened (30 characters at least), what
// was expected, the steps, how bad it is, and more pictures (choose or paste). The page, the browser, the build and the
// last 50 errors and failed calls (install.ts, redacted) go with it. The Admins see it in Admin > Bug reports; the
// reporter sees its status in My bug reports.
type Pic = { blob: Blob; url: string; auto: boolean };

const MicIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="18" height="18"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

export function BugReportButton({ portal, mineHref }: { portal: 'admin' | 'staff' | 'field'; mineHref: string }) {
  const pathname = usePathname();
  const dlg = useRef<HTMLDialogElement>(null);
  const idp = useId();
  const [busy, setBusy] = useState<'capture' | 'send' | null>(null);
  const [pics, setPics] = useState<Pic[]>([]);
  const [happened, setHappened] = useState('');
  const [expected, setExpected] = useState('');
  const [steps, setSteps] = useState('');
  const [severity, setSeverity] = useState<Severity | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const [canScreen, setCanScreen] = useState(false);
  // REQ-744: speak the description (the clip goes with the report)
  const dict = useDictation((t) => setHappened((h) => joinSpoken(h, t)));
  const [canSpeak, setCanSpeak] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setCanSpeak(supportsRecording()); }, []);
  // r50 (3900): while a pop-up, drawer or sheet is open (a native modal dialog makes everything outside it inert, and others can
  // cover the header), a copy of the button is shown inside that pop-up (or above it), so a bug can always be reported
  const [over, setOver] = useState<Overlay | null>(null);
  // r50 hotfix2: on a phone the copy sits inside the pop-up, in its flow after its content, never floating over a sheet's
  // fields or buttons (it covered the full width of "Stop blocking the calendar")
  const [narrow, setNarrow] = useState(false);
  const [mounted, setMounted] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<string>('');
  useEffect(() => {
    let raf = 0;
    const check = () => { raf = 0; const o = topOverlay(trigger.current, dlg.current); setOver((was) => (was?.el === o?.el && was?.mode === o?.mode ? was : o)); setNarrow(window.matchMedia('(max-width: 48rem)').matches); };
    const later = () => { if (!raf) raf = requestAnimationFrame(check); };
    const mo = new MutationObserver(later);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'aria-modal', 'hidden', 'class', 'inert'] });
    window.addEventListener('resize', later);
    later();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    return () => { mo.disconnect(); window.removeEventListener('resize', later); if (raf) cancelAnimationFrame(raf); };
  }, []);
  const live = useRef<Pic[]>([]);
  useEffect(() => { live.current = pics; }, [pics]);
  useEffect(() => { installBugRing(); return () => live.current.forEach((p) => URL.revokeObjectURL(p.url)); }, []);
  const drop = (i: number) => setPics((x) => { const gone = x[i]; if (gone) URL.revokeObjectURL(gone.url); return x.filter((_, j) => j !== i); });
  const fieldPortal = portal === 'field' || pathname?.startsWith('/staff/field');

  const add = (blob: Blob | null, auto = false) => {
    if (!blob) return;
    if (!/^image\/(png|jpeg|webp)$/.test(blob.type)) { setError('Pictures must be PNG, JPEG or WebP images.'); return; }
    if (blob.size > MAX_SHOT_BYTES) { setError('Each picture must be under 5 MB.'); return; }
    setPics((p) => (p.length >= MAX_SHOTS ? p : [...p, { blob, url: URL.createObjectURL(blob), auto }]));
  };

  async function open() {
    setError(null); setSent(null);
    // the pop-ups open now go with the report (their title and test id); the picture shows them as they are
    popup.current = describeOverlays(dlg.current);
    setBusy('capture');
    const shot = await capturePage();
    setBusy(null);
    setCanScreen(!!navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);
    pics.forEach((p) => URL.revokeObjectURL(p.url));
    setPics([]);
    if (shot) add(shot, true);
    dlg.current?.showModal();
  }

  const closeForm = () => { if (dict.state === 'listening') dict.stop(); dlg.current?.close(); };

  async function grabScreen() {
    dlg.current?.close();
    const shot = await captureScreen();
    dlg.current?.showModal();
    if (shot) add(shot); else setError('The screen was not captured. Choose a picture instead.');
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (dict.state !== 'idle') { setError('Wait until the recording has finished turning into text.'); return; }
    if (happened.trim().length < MIN_HAPPENED) { setError(`Describe what happened in at least ${MIN_HAPPENED} characters.`); return; }
    if (!severity) { setError('Choose how bad it is.'); return; }
    setBusy('send'); setError(null);
    const fd = new FormData();
    fd.set('report', JSON.stringify({
      happened, expected, steps, severity, portal: fieldPortal ? 'field' : portal, page: window.location.pathname + window.location.search, auto_shot: pics[0]?.auto === true,
      logs: bugRingEntries(), voice: dict.clip ? { seconds: dict.clip.seconds, transcribed: dict.clip.transcribed } : undefined,
      context: { viewport: `${window.innerWidth}x${window.innerHeight}`, screen: `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}`, dpr: window.devicePixelRatio,
        device: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'phone or tablet' : 'computer', browser: navigator.userAgent,
        platform: (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform, language: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, online: navigator.onLine, title: document.title, tab: new URLSearchParams(window.location.search).get('tab') ?? '',
        capture: pics[0]?.auto ? 'page' : pics.length ? 'upload' : 'none', popup: popup.current }
    }));
    pics.forEach((p, i) => fd.append('shot', p.blob, `shot-${i + 1}.${p.blob.type.split('/')[1]}`));
    if (dict.clip) fd.set('voice', dict.clip.blob, `voice.${dict.clip.blob.type.includes('mp4') ? 'm4a' : dict.clip.blob.type.includes('ogg') ? 'ogg' : 'webm'}`);
    try {
      const res = await fetch('/api/bug-report', { method: 'POST', body: fd });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; data?: { number?: string } };
      if (!res.ok || !j.ok) { setError(j.message ?? 'The report was not sent. Try again.'); return; }
      setSent(j.data?.number ?? 'your report');
      setHappened(''); setExpected(''); setSteps(''); setSeverity(''); dict.discard(); pics.forEach((p) => URL.revokeObjectURL(p.url)); setPics([]);
    } catch { setError('The report was not sent (no connection). Try again.'); } finally { setBusy(null); }
  }

  const bug = <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 9a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z" /><path d="M12 9v9M4 13h4M16 13h4M5 7l3 2M19 7l-3 2M5 19l3-2M19 19l-3-2M10 5l-1-2M14 5l1-2" /></svg>;
  return (
    <>
      {over && createPortal(
        <button type="button" className={narrow ? 'btn btn--quiet btn--sm br-inline' : 'btn btn--sm br-float'} title="Report a bug" onClick={open} disabled={busy === 'capture'} data-testid="bug-report-float" data-bug-report-ui>
          {bug}<span>{busy === 'capture' ? 'Capturing…' : 'Report a bug'}</span>
        </button>, over.mode === 'inside' || narrow ? over.el : document.body)}
      <button ref={trigger} type="button" className="btn btn--quiet btn--sm hd-act" title="Report a bug" onClick={open} disabled={busy === 'capture'} data-testid="bug-report-open" data-bug-report-ui>
        {bug}
        <span className="hd-lbl">{busy === 'capture' ? 'Capturing…' : 'Report a bug'}</span>
      </button>
      {/* r50 (3900): the form lives at the end of the page, never inside a part another pop-up makes inert */}
      {mounted ? createPortal(
      <dialog ref={dlg} className="ad-dialog ad-dialog--wide br-dialog" aria-labelledby={`${idp}-t`} data-testid="bug-report-dialog" data-bug-report-ui
        onPaste={(e) => { for (const it of Array.from(e.clipboardData.items)) if (it.kind === 'file') add(it.getAsFile()); }}>
        {sent ? (
          <div className="stack">
            <h2 id={`${idp}-t`}>Thank you: {sent} is sent</h2>
            <p>The Admins see it with the page, your browser and its last errors. {severity === 'blocks_work' ? 'They are alerted now.' : ''} You can follow its status in My bug reports.</p>
            <p className="br-actions"><a className="btn btn--sm" href={mineHref} data-testid="bug-report-mine">My bug reports</a><button type="button" className="btn btn--sm btn--primary" onClick={() => dlg.current?.close()}>Close</button></p>
          </div>
        ) : (
          <form className="stack" onSubmit={send} data-testid="bug-report-form">
            <h2 id={`${idp}-t`}>Report a bug</h2>
            <p className="small muted">This page, your browser and its recent errors are attached. Passwords and card fields are hidden in the picture.</p>
            <label className="field"><span>What happened? <b aria-hidden="true">*</b></span>
              <textarea className="input ad-textarea" required minLength={MIN_HAPPENED} maxLength={4000} rows={4} value={happened} onChange={(e) => setHappened(e.target.value)} data-testid="bug-report-happened"
                placeholder="What you did, what you saw (an error message, a wrong number, a button that does nothing)" />
              <span className="small muted">{happened.trim().length < MIN_HAPPENED ? `${MIN_HAPPENED - happened.trim().length} more characters` : 'Thank you'}</span></label>
            {canSpeak ? (
              <div className="br-voice" data-testid="bug-report-voice">
                {dict.state === 'listening'
                  ? <button type="button" className="btn btn--sm br-mic br-mic--on" onClick={dict.stop} aria-pressed="true" data-testid="bug-report-mic-stop"><MicIcon />Stop speaking</button>
                  : <button type="button" className="btn btn--sm br-mic" onClick={dict.start} disabled={dict.state === 'transcribing'} data-testid="bug-report-mic"><MicIcon />{dict.state === 'transcribing' ? 'Turning your voice into text…' : dict.clip ? 'Speak again' : 'Speak instead of typing'}</button>}
                <span className="small muted" role="status" aria-live="polite">{dict.state === 'listening' ? (dict.interim ? `Hearing: ${dict.interim}` : 'Listening. Say what happened, then press Stop speaking.') : 'Your words are added above. You can fix them before you send.'}</span>
                {dict.clip ? (
                  <div className="br-clip">
                    <audio controls src={dict.clip.url} preload="metadata" data-testid="bug-report-clip" />
                    <button type="button" className="btn btn--quiet btn--sm" onClick={dict.discard}>Remove recording</button>
                    <span className="small muted">The recording is sent with the report so an Admin can listen.</span>
                  </div>
                ) : null}
                {dict.note ? <p className="small err" role="alert" data-testid="bug-report-voice-note">{dict.note}</p> : null}
              </div>
            ) : null}
            <label className="field"><span>What did you expect?</span>
              <textarea className="input ad-textarea" rows={2} maxLength={2000} value={expected} onChange={(e) => setExpected(e.target.value)} data-testid="bug-report-expected" /></label>
            <label className="field"><span>Steps to make it happen again (optional)</span>
              <textarea className="input ad-textarea" rows={3} maxLength={4000} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={'1. Open ...\n2. Press ...'} data-testid="bug-report-steps" /></label>
            <fieldset className="field br-sev"><legend>How bad is it? <b aria-hidden="true">*</b></legend>
              {SEVERITIES.map(([k, l]) => (
                <label key={k} className="br-sev__opt"><input type="radio" name="severity" value={k} checked={severity === k} onChange={() => setSeverity(k)} required data-testid={`bug-report-sev-${k}`} /> {l}</label>
              ))}
            </fieldset>
            <div className="field"><span>Pictures ({pics.length} of {MAX_SHOTS})</span>
              <ul className="br-pics">{pics.map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <li key={p.url}><img src={p.url} alt={p.auto ? 'Picture of this page' : `Picture ${i + 1}`} /><button type="button" className="btn btn--quiet btn--sm" onClick={() => drop(i)}>Remove</button></li>
              ))}</ul>
              <p className="br-actions">
                <label className="btn btn--sm">Add a picture<input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { Array.from(e.target.files ?? []).forEach((f) => add(f)); e.target.value = ''; }} data-testid="bug-report-file" /></label>
                {canScreen ? <button type="button" className="btn btn--sm btn--quiet" onClick={grabScreen}>Capture my screen</button> : null}
                <span className="small muted">or paste one here</span>
              </p>
            </div>
            {error ? <p className="err" role="alert" data-testid="bug-report-error">{error}</p> : null}
            <p className="br-actions">
              <button type="button" className="btn btn--sm btn--quiet" onClick={closeForm}>Cancel</button>
              <a className="btn btn--sm btn--quiet" href={mineHref}>My bug reports</a>
              <button type="submit" className="btn btn--sm btn--primary" disabled={busy === 'send'} data-testid="bug-report-send">{busy === 'send' ? 'Sending…' : 'Send report'}</button>
            </p>
          </form>
        )}
      </dialog>, document.body) : null}
    </>
  );
}
