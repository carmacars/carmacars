'use client';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card } from '@/features/admin/ui';
import { staffDo, staffRead } from '@/server/actions/staff-tools';
import { photoUrl } from '@/lib/photo';
import { CarPicker } from '@/features/car-picker/CarPicker';

// REQ-144 (7602): what each of the car's own photos shows, said by a person (no AI sorts photos). The site leads with the side
// or front view, so a wrong label put a steering wheel first. The photos stand in the site's order; choosing a view files the
// photo there and the order follows. Admin, Fleet and customer service, on the car's Listing tab.
// REQ-1388 (7760): an Admin also hides a photo from the site and shows it again, or moves it to the car it belongs to.
type Views = { photos: Array<{ id: string; path: string; shot: string; public: boolean; hidden: boolean }>; views: Array<{ code: string; label: string }>;
  admin: boolean; cars: Array<{ id: string; label: string }> | null };

export function PhotoViews({ vehicle }: { vehicle: string }) {
  const router = useRouter();
  const [d, setD] = useState<Views | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [moving, setMoving] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const load = useCallback(async () => { const r = await staffRead<Views>('photo_views', { vehicle }); if (r.ok) setD(r.data); return r; }, [vehicle]);
  useEffect(() => { let on = true; void staffRead<Views>('photo_views', { vehicle }).then((r) => { if (on && r.ok) setD(r.data); }); return () => { on = false; }; }, [vehicle]);
  if (!d?.photos.length) return null;
  const act = (action: string, p: Record<string, unknown>, done: string) => start(async () => {
    const r = await staffDo<{ made_again?: boolean }>(action, p);
    if (r.ok) { setMoving(null); setTo(''); await load(); router.refresh(); }
    setMsg(r.ok ? { ok: true, text: r.data.made_again ? `${done} It is being made again for that car.` : done } : { ok: false, text: r.message });
  });
  return (
    <Card title="What each photo shows" testId="photo-views">
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <ul className="adm-photos">{d.photos.map((p, i) => (
        <li key={p.id} className={i === 0 ? 'is-cover' : ''}>
          {/* eslint-disable-next-line @next/next/no-img-element -- photos come pre-sized from the pipeline */}
          <img src={photoUrl(p.path)} alt={`Photo ${i + 1}`} loading="lazy" width={300} height={200} />
          <label className="label" htmlFor={`pv-${p.id}`}>{i === 0 ? 'First photo' : `Photo ${i + 1}`}{p.hidden ? ' (hidden)' : p.public ? '' : ' (not on the site)'}</label>
          <select className="select" id={`pv-${p.id}`} value={p.shot} disabled={pending} onChange={(e) => act('photo_view_set', { photo: p.id, shot: e.target.value }, 'Saved. The photos are in their new order.')}>
            {!d.views.some((v) => v.code === p.shot) && <option value={p.shot}>{p.shot.replace(/_/g, ' ')}</option>}
            {d.views.map((v) => <option key={v.code} value={v.code}>{v.label}</option>)}
          </select>
          {d.admin && <span className="row">
            <button className="btn btn--quiet btn--sm" type="button" disabled={pending} data-testid={`photo-hide-${i}`}
              onClick={() => act('photo_hide', { photo: p.id, hidden: !p.hidden }, p.hidden ? 'Shown again.' : 'Hidden from the site. The photo is kept.')}>{p.hidden ? 'Show on the site' : 'Hide from the site'}</button>
            <button className="btn btn--quiet btn--sm" type="button" disabled={pending} aria-expanded={moving === p.id} data-testid={`photo-move-${i}`}
              onClick={() => { setTo(''); setMoving(moving === p.id ? null : p.id); }}>Move to another car</button>
          </span>}
          {moving === p.id && <>
            <CarPicker cars={d.cars ?? []} value={to} onChange={setTo} label="The car it belongs to" testId="photo-move-car" compact />
            <button className="btn btn--primary btn--sm" type="button" disabled={pending || !to} data-testid="photo-move-yes"
              onClick={() => act('photo_move', { photo: p.id, vehicle: to }, 'Moved.')}>Move the photo</button>
          </>}
        </li>))}</ul>
    </Card>
  );
}
