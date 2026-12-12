'use client';
import { SpeakButton } from '@/features/dictation/SpeakButton';

// 6415: at a check-out the staff member says what they found: dirt, a smell, smoke, pet hair (Abbas, Dec 11: "Need to be able to
// report scent and dirt and smoke during check out"). It is written on the check-out report and drafts the cleaning fee like the
// field checklist's cleanliness answer; the evidence photos are asked for there.
export interface Found { dirt: boolean; scent: boolean; smoke: boolean; pet: boolean; note: string }
export const noneFound = (): Found => ({ dirt: false, scent: false, smoke: false, pet: false, note: '' });
export const anyFound = (f: Found) => f.dirt || f.scent || f.smoke || f.pet;
const CHOICES: Array<[Exclude<keyof Found, 'note'>, string]> = [['dirt', 'Dirt or mess'], ['scent', 'A smell'], ['smoke', 'Smoke'], ['pet', 'Pet hair']];

export function ConditionFound({ value, onChange, testId }: { value: Found; onChange: (f: Found) => void; testId: string }) {
  return (
    <fieldset className="stack" data-testid={testId}>
      <legend className="label">What did you find inside the car?</legend>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-3)' }}>
        {CHOICES.map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} data-testid={`${testId}-${k}`} /> {l}</label>)}
      </div>
      {anyFound(value) && <div className="field">
        <label className="label" htmlFor={`${testId}-note`}>Describe it (where, how strong)</label>
        <textarea className="textarea" id={`${testId}-note`} maxLength={300} value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} data-testid={`${testId}-note`} />
        <SpeakButton value={value.note} onText={(note) => onChange({ ...value, note })} max={300} testId={`${testId}-speak`} />
        <p className="small muted">Fleet and Finance review the cleaning fee. Take photos of it above first: the fee is not charged without them.</p>
      </div>}
      {!anyFound(value) && <p className="small muted">Leave all unticked when the car is clean.</p>}
    </fieldset>
  );
}
