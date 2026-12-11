import { ICON_SHAPES, isKitIcon, type KitIcon } from '@/features/design/seo-kit';

// The line icons of the search page kit (release 48): one weight (1.7, the weight of the text beside them), 24 px box,
// drawn here so no icon library loads. Decorative: the label beside each icon says what it is. The shapes are data in
// features/design/seo-kit.ts, which the app draws too (REQ-844).
export { isKitIcon, type KitIcon };
export function Ico({ name, lg }: { name: KitIcon; lg?: boolean }) {
  return (
    <svg className={lg ? 'sk-ico sk-ico--lg' : 'sk-ico'} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICON_SHAPES[name].map((s, i) => (s[0] === 'p' ? <path key={i} d={s[1]} /> : s[0] === 'c' ? <circle key={i} cx={s[1]} cy={s[2]} r={s[3]} /> : <rect key={i} x={s[1]} y={s[2]} width={s[3]} height={s[4]} rx={s[5] || undefined} />))}
    </svg>
  );
}
