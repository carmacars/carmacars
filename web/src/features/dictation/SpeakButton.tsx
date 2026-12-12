'use client';
import '@/features/bug-report/bug-report.css';
import { useDictation, supportsRecording } from '@/features/bug-report/dictate';
import { joinSpoken } from '@/features/bug-report/dictate-core';

// 6415: one "Speak instead of typing" button for any text box (Abbas, Dec 11: "The speak instead of typing should be for all of
// these fields"). It is the bug report's dictation (REQ-745) made reusable: the words are added to the end of what is typed.
// Where the browser cannot record, nothing is shown and the box works as before.
const MicIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="18" height="18"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

export function SpeakButton({ value, onText, max = 1000, testId = 'speak' }: { value: string; onText: (next: string) => void; max?: number; testId?: string }) {
  const dict = useDictation((t) => onText(joinSpoken(value, t, max)));
  if (typeof window !== 'undefined' && !supportsRecording()) return null;
  return (
    <span className="speak" data-testid={testId}>
      {dict.state === 'listening'
        ? <button type="button" className="btn btn--sm br-mic br-mic--on" onClick={dict.stop} aria-pressed="true" data-testid={`${testId}-stop`}><MicIcon />Stop speaking</button>
        : <button type="button" className="btn btn--sm br-mic" onClick={dict.start} disabled={dict.state === 'transcribing'} data-testid={`${testId}-start`}><MicIcon />{dict.state === 'transcribing' ? 'Turning your voice into text…' : 'Speak instead of typing'}</button>}
      {dict.state === 'listening' && <span className="small muted" role="status" aria-live="polite">{dict.interim ? `Hearing: ${dict.interim}` : 'Listening. Press Stop speaking when done.'}</span>}
      {dict.note ? <span className="small err" role="alert">{dict.note}</span> : null}
    </span>
  );
}
