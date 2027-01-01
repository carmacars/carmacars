'use client';
import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { photoSrc } from '@/lib/photo';
import { fromLine, typeHref, TYPE, type TypePrice } from './category';

// REQ-1515: "Pick a type. We pick the car.": tiles on the home page, one row of chips on /cars. A type with no car says so.
export function TypeRail({ types, chips = false }: { types: TypePrice[]; chips?: boolean }) {
  const router = useRouter();
  if (!types.some((t) => t.state !== 'none')) return null;
  const rows = [...types].sort((a, b) => Number(a.state === 'none') - Number(b.state === 'none'));
  // the dates chosen on the page (in its address) come along
  const go = (code: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    const next = typeHref(code, window.location.search);
    if (next !== typeHref(code)) { e.preventDefault(); router.push(next); }
  };
  const inner = (t: TypePrice) => (chips ? <><b>{t.label}</b> <span className="muted num">{fromLine(t)}</span></> : <>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <span className="type-tile__img">{t.photo && <img src={photoSrc({ path: t.photo })} alt={/^\/?sample-photos/.test(t.photo) ? '' : `${t.label} from our fleet`} width={600} height={400} loading="lazy" />}</span>
    <b>{t.label}</b><span className="small muted num">{fromLine(t)}</span></>);
  const cls = chips ? 'chip' : 'type-tile';
  return (
    <ul className={chips ? 'type-row type-row--chips' : 'type-row'} data-testid="type-rail" aria-label={TYPE.h} tabIndex={0}>
      {rows.map((t) => <li key={t.code}>{t.state === 'none' ? <span className={`${cls} is-none`}>{inner(t)}</span>
        : <Link prefetch={false} className={cls} href={typeHref(t.code)} onClick={go(t.code)} data-testid={`type-${t.code}`}>{inner(t)}</Link>}</li>)}
    </ul>
  );
}
