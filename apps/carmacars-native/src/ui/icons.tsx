import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { color } from '@/theme';

// The app's line icons (24 grid, 1.8 stroke, round ends), drawn like the website's icon set: never a text glyph or an emoji,
// which each phone draws its own way (Abbas, Dec 11: the tab bar showed a truck and an envelope emoji).
export type IconName = 'home' | 'search' | 'calendar' | 'check' | 'mail' | 'phone' | 'car' | 'chart' | 'menu' | 'user' | 'list' | 'bell' | 'help' | 'grid' | 'users' | 'briefcase' | 'back' | 'close' | 'share' | 'plus' | 'tick' | 'next' | 'prev' | 'down' | 'heart' | 'heartOn' | 'gift' | 'wallet' | 'map' | 'money' | 'shield' | 'eye' | 'clock' | 'camera';

export function Icon({ name, size = 24, tint = color.ink, stroke = 1.8 }: { name: IconName; size?: number; tint?: string; stroke?: number }) {
  const p = { fill: 'none', stroke: tint, strokeWidth: stroke, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...p} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {name === 'home' ? <><Path d="M3.5 10.5 12 4l8.5 6.5" /><Path d="M5.5 9v10.5h13V9" /><Path d="M10 19.5v-5h4v5" /></> : null}
      {name === 'search' ? <><Circle cx={11} cy={11} r={6.5} /><Path d="m16 16 4.5 4.5" /></> : null}
      {name === 'calendar' ? <><Rect x={3.5} y={5} width={17} height={15.5} rx={2.5} /><Path d="M3.5 10h17M8 3v4M16 3v4" /></> : null}
      {name === 'check' ? <><Rect x={3.5} y={3.5} width={17} height={17} rx={3} /><Path d="m8 12.5 2.7 2.7L16.5 9.5" /></> : null}
      {name === 'mail' ? <><Rect x={3} y={5.5} width={18} height={13} rx={2.5} /><Path d="m3.8 7 8.2 6 8.2-6" /></> : null}
      {name === 'phone' ? <Path d="M5 4h3.5l1.7 4.3-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2L20 15.5V19a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z" /> : null}
      {name === 'car' ? <><Path d="M4 16.5V12l2-5h12l2 5v4.5" /><Path d="M3 16.5h18v2H3z" /><Path d="M4.5 12h15" /><Circle cx={7.5} cy={18.5} r={1.5} /><Circle cx={16.5} cy={18.5} r={1.5} /></> : null}
      {name === 'chart' ? <><Path d="M4 20V4M4 20h16" /><Path d="M8 16v-4M12 16V8M16 16v-6" /></> : null}
      {name === 'menu' ? <Path d="M4 7h16M4 12h16M4 17h16" /> : null}
      {name === 'user' ? <><Circle cx={12} cy={8.5} r={4} /><Path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></> : null}
      {name === 'list' ? <><Path d="M9 6.5h11M9 12h11M9 17.5h11" /><Circle cx={5} cy={6.5} r={1} /><Circle cx={5} cy={12} r={1} /><Circle cx={5} cy={17.5} r={1} /></> : null}
      {name === 'bell' ? <><Path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><Path d="M10 20.5a2 2 0 0 0 4 0" /></> : null}
      {name === 'help' ? <><Circle cx={12} cy={12} r={8.5} /><Path d="M9.7 9.5a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.9-1.1 1.7v.4" /><Path d="M12 16.8v.2" /></> : null}
      {name === 'grid' ? <><Rect x={4} y={4} width={6.5} height={6.5} rx={1.5} /><Rect x={13.5} y={4} width={6.5} height={6.5} rx={1.5} /><Rect x={4} y={13.5} width={6.5} height={6.5} rx={1.5} /><Rect x={13.5} y={13.5} width={6.5} height={6.5} rx={1.5} /></> : null}
      {name === 'users' ? <><Circle cx={9} cy={9} r={3.5} /><Path d="M3 19.5a6 6 0 0 1 12 0" /><Path d="M15.5 5.6a3.5 3.5 0 0 1 0 6.8M17.5 14a6 6 0 0 1 3.5 5.5" /></> : null}
      {name === 'briefcase' ? <><Rect x={3.5} y={7} width={17} height={12.5} rx={2.5} /><Path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17" /></> : null}
      {name === 'back' ? <Path d="M15 5l-7 7 7 7" /> : null}
      {name === 'close' ? <Path d="M6 6l12 12M18 6 6 18" /> : null}
      {name === 'tick' ? <Path d="M5 12.5 10 17.5 19 7" /> : null}
      {name === 'next' ? <Path d="m9 5 7 7-7 7" /> : null}
      {name === 'prev' ? <Path d="m15 5-7 7 7 7" /> : null}
      {name === 'down' ? <Path d="m6 9 6 6 6-6" /> : null}
      {name === 'heart' || name === 'heartOn' ? <Path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" fill={name === 'heartOn' ? tint : 'none'} /> : null}
      {name === 'gift' ? <><Rect x={3.5} y={8} width={17} height={4} rx={1} /><Path d="M5 12v8h14v-8M12 8v12" /><Path d="M12 8C10.5 4.5 6.5 4.5 7 7c.3 1.2 2.5 1 5 1zM12 8c1.5-3.5 5.5-3.5 5-1-.3 1.2-2.5 1-5 1z" /></> : null}
      {name === 'wallet' ? <><Rect x={3.5} y={6} width={17} height={13.5} rx={2.5} /><Path d="M3.5 9.5h17" /><Path d="M15.5 14.5h2" /></> : null}
      {name === 'map' ? <><Path d="M9 4.5 3.5 6.5v13l5.5-2 6 2 5.5-2v-13l-5.5 2z" /><Path d="M9 4.5v13M15 6.5v13" /></> : null}
      {name === 'money' ? <><Rect x={3} y={6} width={18} height={12} rx={2.5} /><Circle cx={12} cy={12} r={2.7} /><Path d="M6.5 9.5v.01M17.5 14.5v.01" /></> : null}
      {name === 'shield' ? <Path d="M12 3.5 5 6v5.5c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6z" /> : null}
      {name === 'eye' ? <><Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><Circle cx={12} cy={12} r={3} /></> : null}
      {name === 'camera' ? <><Path d="M3.5 8.5A1.5 1.5 0 0 1 5 7h2.5L9 4.5h6L16.5 7H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" /><Circle cx={12} cy={13} r={3.5} /></> : null}
      {name === 'clock' ? <><Circle cx={12} cy={12} r={8.5} /><Path d="M12 7.5V12l3 2" /></> : null}
      {name === 'plus' ? <Path d="M12 5v14M5 12h14" /> : null}
      {name === 'share' ? <><Path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" /><Path d="M5 11.5v7.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-7.5" /></> : null}
    </Svg>
  );
}
