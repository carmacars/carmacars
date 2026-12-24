'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { opsAct } from '@/server/actions/ops';
import { CopyLink } from '@/features/portal/CopyLink';

// REQ-989 (6433): Admin makes a partner invite link. The link is shown once here (only its fingerprint is kept); with an email
// address it is also emailed to the partner. One use, it expires after the days chosen.
export function InviteLinkMaker({ partnerId, email, refresh }: { partnerId?: string; email?: string | null; refresh: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState('');
  const [to, setTo] = useState(email ?? '');
  const [days, setDays] = useState('7');
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; emailed: boolean } | null>(null);
  const make = () => start(async () => {
    setErr(null);
    const r = await opsAct<{ path: string; emailed: boolean }>('partner_invite_create', { partner_id: partnerId ?? null, business_name: partnerId ? null : name, email: to || null, days: Number(days) }, refresh);
    if (!r.ok) { setErr(r.message ?? 'The link was not made.'); return; }
    setLink({ url: `${window.location.origin}${r.data.path}`, emailed: r.data.emailed });
    router.refresh();
  });
  if (link) return (
    <div className="stack-sm" data-testid="partner-invite-made">
      <p className="small">{link.emailed ? 'The link is emailed to the partner. ' : ''}Copy it now: it is shown only once.</p>
      <p className="small" style={{ overflowWrap: 'anywhere' }}><code>{link.url}</code></p>
      <div className="row"><CopyLink url={link.url} label="Copy the link" testId="partner-invite-copy" /><button type="button" className="btn btn--quiet btn--sm" onClick={() => setLink(null)}>Make another</button></div>
    </div>
  );
  return (
    <form className="adm-form" noValidate onSubmit={(e) => { e.preventDefault(); make(); }} data-testid="partner-invite-form">
      <div className="adm-fields">
        {!partnerId && <div className="field"><label className="label" htmlFor="pi-name">Company name</label><input id="pi-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required /></div>}
        <div className="field"><label className="label" htmlFor="pi-email">Email it to (optional)</label><input id="pi-email" className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="field"><label className="label" htmlFor="pi-days">Link works for (days)</label><input id="pi-days" className="input" type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} /></div>
      </div>
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending} aria-busy={pending || undefined} data-testid="partner-invite-submit">{pending ? 'Working' : 'Make the invite link'}</button></div>
    </form>
  );
}
