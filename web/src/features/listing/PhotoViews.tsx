'use client';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card } from '@/features/admin/ui';
import { staffDo, staffRead } from '@/server/actions/staff-tools';
import { photoUrl } from '@/lib/photo';

// REQ-144 (7602): what each of the car's own photos shows, said by a person (no AI sorts photos). The site leads with the side
// or front view, so a wrong label put a steering wheel first. The photos stand in the site's order; choosing a view files the
// photo there and the order follows. Admin, Fleet and customer service, on the car's Listing tab.
type Views = { photos: Array<{ id: string; path: string; shot: string; public: boolean }>; views: Array<{ code: string; label: string }> };

export function PhotoViews({ vehicle }: { vehicle: string }) {
  const router = useRouter();
  const [d, setD] = useState<Views | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const load = useCallback(async () => { const r = await staffRead<Views>('photo_views', { vehicle }); if (r.ok) setD(r.data); return r; }, [vehicle]);
  useEffect(() => { let on = true; void staffRead<Views>('photo_views', { vehicle }).then((r) => { if (on && r.ok) setD(r.data); }); return () => { on = false; }; }, [vehicle]);
  if (!d?.photos.length) return null;
  const set = (photo: string, shot: string) => start(async () => {
    const r = await staffDo('photo_view_set', { photo, shot });
    if (r.ok) { await load(); router.refresh(); }
    setMsg(r.ok ? { ok: true, text: 'Saved. The photos are in their new order.' } : { ok: false, text: r.message });
  });
  return (
    <Card title="What each photo shows" testId="photo-views">
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <ul className="adm-photos">{d.photos.map((p, i) => (
        <li key={p.id} className={i === 0 ? 'is-cover' : ''}>
          {/* eslint-disable-next-line @next/next/no-img-element -- photos come pre-sized from the pipeline */}
          <img src={photoUrl(p.path)} alt={`Photo ${i + 1}`} loading="lazy" width={300} height={200} />
          <label className="label" htmlFor={`pv-${p.id}`}>{i === 0 ? 'First photo' : `Photo ${i + 1}`}{p.public ? '' : ' (not on the site)'}</label>
          <select className="select" id={`pv-${p.id}`} value={p.shot} disabled={pending} onChange={(e) => set(p.id, e.target.value)}>
            {!d.views.some((v) => v.code === p.shot) && <option value={p.shot}>{p.shot.replace(/_/g, ' ')}</option>}
            {d.views.map((v) => <option key={v.code} value={v.code}>{v.label}</option>)}
          </select>
        </li>))}</ul>
    </Card>
  );
}
