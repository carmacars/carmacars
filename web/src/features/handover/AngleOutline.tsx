import type { ReactNode } from 'react';
import type { Outline } from './steps';

// REQ-955: the shape to line the car up with, drawn over the camera view of the guided check-in. Drawn in a 400 by 300 box;
// a white line on a dark one, so it shows on any car and any light.
const side = <>
  <path d="M30 190 Q32 160 66 152 L112 144 Q150 100 192 98 L250 98 Q292 100 322 142 L356 152 Q374 160 372 192 L336 194 M284 196 L146 196 M94 194 L30 190" />
  <path d="M128 144 Q158 112 194 111 L206 111 L206 144 Z M218 111 L248 111 Q278 114 302 144 L218 144 Z" />
  <circle cx="120" cy="196" r="27" /><circle cx="120" cy="196" r="14" /><circle cx="310" cy="196" r="27" /><circle cx="310" cy="196" r="14" /></>;
const DRAW: Record<Outline, ReactNode> = {
  '': <path d="M30 80 V40 H80 M320 40 H370 V80 M370 220 V260 H320 M80 260 H30 V220" />,
  front: <>
    <path d="M118 128 L142 76 Q146 68 156 68 H244 Q254 68 258 76 L282 128 Q306 134 308 156 V214 H92 V156 Q94 134 118 128 Z M132 124 L152 82 H248 L268 124 Z" />
    <path d="M104 150 L148 158 L142 174 L104 168 Z M296 150 L252 158 L258 174 L296 168 Z M160 160 H240 V178 H160 Z M166 190 H234 V206 H166 Z" />
    <path d="M100 214 V236 H132 V214 M268 214 V236 H300 V214" /></>,
  rear: <>
    <path d="M118 130 L140 78 Q144 70 154 70 H246 Q256 70 260 78 L282 130 Q306 136 308 158 V214 H92 V158 Q94 136 118 130 Z M136 122 L154 84 H246 L264 122 Z" />
    <path d="M98 148 H140 V166 H98 Z M260 148 H302 V166 H260 Z M160 154 H240 V176 H160 Z M106 196 H294" />
    <path d="M100 214 V236 H132 V214 M268 214 V236 H300 V214" /></>,
  left: side,
  right: <g transform="translate(400 0) scale(-1 1)">{side}</g>,
  wheel: <><circle cx="200" cy="150" r="112" /><circle cx="200" cy="150" r="76" /><circle cx="200" cy="150" r="16" />
    <path d="M200 134 V74 M215 145 L272 126 M209 163 L245 212 M191 163 L155 212 M185 145 L128 126" /></>,
  interior_front: <>
    <path d="M40 96 Q200 66 360 96 V136 Q200 118 40 136 Z" /><circle cx="122" cy="146" r="38" /><circle cx="122" cy="146" r="10" />
    <path d="M76 262 L84 198 Q86 188 98 188 H152 Q164 188 166 198 L174 262 M226 262 L234 198 Q236 188 248 188 H302 Q314 188 316 198 L324 262 M184 136 H216 V262 M184 136 V262" /></>,
  interior_rear: <path d="M52 196 V112 Q52 100 64 100 H336 Q348 100 348 112 V196 M40 196 H360 V246 H40 Z M150 100 V196 M250 100 V196 M76 100 V72 H128 V100 M174 100 V72 H226 V100 M272 100 V72 H324 V100" />,
  dashboard: <>
    <path d="M44 214 V130 Q44 70 104 70 H296 Q356 70 356 130 V214 Z" /><circle cx="124" cy="146" r="50" /><circle cx="276" cy="146" r="50" />
    <path d="M124 146 L98 116 M276 146 L304 118 M184 120 H216 V172 H184 Z" /></>,
  trunk: <path d="M84 126 L112 46 H288 L316 126 M84 126 H316 V226 H84 Z M108 146 H292 V206 H108 Z M108 146 L134 170 H266 L292 146 M134 170 V206 M266 170 V206" />
};

export function AngleOutline({ outline }: { outline: Outline }) {
  return (
    <svg className="cam-view__outline" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid meet" aria-hidden="true" data-testid="angle-outline" data-outline={outline || 'frame'}>
      <g fill="none" stroke="var(--black)" strokeOpacity=".55" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round">{DRAW[outline]}</g>
      <g fill="none" stroke="var(--white)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">{DRAW[outline]}</g>
    </svg>
  );
}
