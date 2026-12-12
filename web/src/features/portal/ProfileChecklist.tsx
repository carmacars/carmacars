import { missingAction, missingSummary, type ProfileMissing } from './profile-missing';

// REQ-1105: what is missing from the profile, a bar, and one action for each item (the phone app has the same in profile-checklist.tsx).
export function ProfileChecklist({ m }: { m: ProfileMissing }) {
  const s = missingSummary(m);
  return (
    <section className="pt-card profile-missing" aria-labelledby="pt-missing" data-testid="profile-missing" data-complete={m.complete || undefined}>
      <h2 className="d4" id="pt-missing">{m.complete ? 'Profile complete' : 'Finish your profile'}</h2>
      <p className="small" data-testid="profile-missing-line">{s.line}</p>
      <div className="profile-missing__bar" role="progressbar" aria-valuemin={0} aria-valuemax={s.total} aria-valuenow={s.done} aria-label="Profile progress"><span style={{ width: `${s.percent}%` }} /></div>
      <ul className="profile-missing__list">
        {m.items.map((i) => {
          const a = missingAction(i, m.requests);
          return (
            <li key={i.key} className={i.done ? 'is-done' : 'is-open'} data-testid={`profile-missing-${i.key}`}>
              <span className="profile-missing__mark" aria-hidden="true">{i.done ? '✓' : ''}</span>
              <span className="profile-missing__label">{i.label}<span className="vh">{i.done ? ', done' : ', missing'}</span></span>
              {!i.done && (a.href ? <a className="btn btn--sm btn--ghost" href={a.href}>{a.text}</a> : <span className="small muted">{a.text}</span>)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
