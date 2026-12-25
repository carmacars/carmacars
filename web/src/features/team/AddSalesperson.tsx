'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { inviteSalesperson } from '@/server/actions/team-invite';

// REQ-555: a manager adds a salesperson under themselves. They get an invitation email, the academy and onboarding like any hire.
export function AddSalesperson() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState({ full_name: '', email: '', phone: '', city: '', work_mode: 'in_person' as 'in_person' | 'remote' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const submit = () => start(async () => {
    const r = await inviteSalesperson(f);
    if (r.ok) { setErrs({}); setMsg({ ok: true, text: `Invitation sent to ${r.data.email}. They join your team.` }); setF({ ...f, full_name: '', email: '', phone: '', city: '' }); router.refresh(); }
    else { setErrs((r as { fieldErrors?: Record<string, string> }).fieldErrors ?? {}); setMsg({ ok: false, text: r.message }); }
  });
  const err = (k: string) => errs[k] ? <p className="error" role="alert">{errs[k]}</p> : null;
  return (
    <form className="adm-form" data-testid="team-add-salesperson" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="adm-fields">
        <div className="field adm-field"><label className="label" htmlFor="as-n">Name</label><input className="input" id="as-n" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} aria-invalid={!!errs.full_name || undefined} />{err('full_name')}</div>
        <div className="field adm-field"><label className="label" htmlFor="as-e">Email</label><input className="input" id="as-e" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-invalid={!!errs.email || undefined} />{err('email')}</div>
        <div className="field adm-field"><label className="label" htmlFor="as-p">Phone (optional)</label><input className="input" id="as-p" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        <div className="field adm-field"><label className="label" htmlFor="as-c">City (optional)</label><input className="input" id="as-c" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></div>
        <div className="field adm-field"><label className="label" htmlFor="as-m">Sales work</label>
          <select className="select" id="as-m" value={f.work_mode} onChange={(e) => setF({ ...f, work_mode: e.target.value as 'in_person' | 'remote' })}><option value="in_person">In person</option><option value="remote">Remote</option></select></div>
      </div>
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Inviting' : 'Invite'}</button>{msg && <span className={msg.ok ? 'small' : 'adm-err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}</div>
    </form>
  );
}
