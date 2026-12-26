import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { color } from '@/theme';

// The app's line icons (24 grid, 1.8 stroke, round ends), drawn like the website's icon set: never a text glyph or an emoji,
// which each phone draws its own way (the owner, Dec 11: the tab bar showed a truck and an envelope emoji).
export type IconName = 'speed' | 'seat' | 'fuel' | 'gearbox' | 'bolt' | 'compass' | 'bug' | 'cap' | 'live' | 'gear' | 'star' | 'wrench' | 'tag' | 'file' | 'megaphone' | 'key' | 'pin' | 'pinned' | 'logout' | 'trash' | 'plane' | 'truck' | 'lock' | 'chat' | 'swap' | 'book' | 'alert' | 'info' | 'phoneApp' | 'home' | 'search' | 'calendar' | 'check' | 'mail' | 'phone' | 'car' | 'chart' | 'menu' | 'user' | 'list' | 'bell' | 'help' | 'grid' | 'users' | 'briefcase' | 'back' | 'close' | 'share' | 'plus' | 'tick' | 'next' | 'prev' | 'down' | 'heart' | 'heartOn' | 'gift' | 'wallet' | 'map' | 'money' | 'shield' | 'eye' | 'clock' | 'camera' | 'pencil' | 'filter' | 'dots'
  | 'send' | 'mic' | 'more' | 'mute' | 'image' | 'play' | 'spark';

export function Icon({ name, size = 24, tint = color.ink, stroke = 1.8 }: { name: IconName; size?: number; tint?: string; stroke?: number }) {
  const p = { fill: 'none', stroke: tint, strokeWidth: stroke, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...p} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {name === 'pencil' ? <><Path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5" /><Path d="M17.500 3.500l3 3L12 15l-4 1 1-4z" /></> : null}
      {name === 'filter' ? <Path d="M4 7h16M7 12h10M10 17h4" /> : null}
      {name === 'dots' ? <><Circle cx={12} cy={5} r={1} fill={tint} /><Circle cx={12} cy={12} r={1} fill={tint} /><Circle cx={12} cy={19} r={1} fill={tint} /></> : null}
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
      {name === 'speed' ? <><Path d="M4.6 17.5a8.500 8.500 0 1 1 14.800 0" /><Path d="m12 13 3.500-4" /><Circle cx={12} cy={13.5} r={1.2} /></> : null}
      {name === 'seat' ? <><Path d="M8 3.500c1.500 0 2.200 1 2.500 2.200L12 13h5a2 2 0 0 1 2 2v3H9.500a2.500 2.500 0 0 1-2.400-1.900L5.300 6.500C4.900 4.800 6.200 3.500 8 3.500z" /><Path d="M9 21h9" /></> : null}
      {name === 'fuel' ? <><Path d="M5 20.500v-15a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v15M3.500 20.500h12M7.500 7h4v3.500h-4z" /><Path d="M14 12h1.500a1.500 1.500 0 0 1 1.500 1.500V16a1.500 1.500 0 0 0 3 0V9l-3-3" /></> : null}
      {name === 'gearbox' ? <><Circle cx={6} cy={5.5} r={2} /><Circle cx={12} cy={5.5} r={2} /><Circle cx={18} cy={5.5} r={2} /><Circle cx={6} cy={18.500} r={2} /><Circle cx={12} cy={18.500} r={2} /><Path d="M6 7.500v9M12 7.500v9M6 12h10.500A1.500 1.500 0 0 0 18 10.500v-3" /></> : null}
      {name === 'bolt' ? <Path d="M13 3 5.500 13.500H11L10 21l8-11h-5.500z" /> : null}
      {name === 'gear' ? <><Circle cx={12} cy={12} r={3} /><Path d="M12 3.5v2.4M12 18.1v2.4M3.5 12h2.4M18.1 12h2.4M6 6l1.7 1.7M16.3 16.3 18 18M6 18l1.7-1.7M16.3 7.7 18 6" /><Circle cx={12} cy={12} r={6.2} /></> : null}
      {name === 'star' ? <Path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z" /> : null}
      {name === 'wrench' ? <Path d="M14.5 6.5a4.5 4.5 0 0 1 5.6-1.3l-2.9 2.9 1.7 1.7 2.4-2.9a4.5 4.5 0 0 1-6 5.4l-7.2 7.2a2 2 0 0 1-2.8-2.8l7.2-7.2a4.5 4.5 0 0 1 2-3z" /> : null}
      {name === 'tag' ? <><Path d="M12.5 3.5H20.5v8L11.7 20.3a1.7 1.7 0 0 1-2.4 0L3.7 14.7a1.7 1.7 0 0 1 0-2.4z" /><Circle cx={16.3} cy={7.7} r={1.2} /></> : null}
      {name === 'file' ? <><Path d="M6 3.5h8l4.5 4.5v12.5H6z" /><Path d="M14 3.5V8h4.5M9 12.5h6M9 16h6" /></> : null}
      {name === 'megaphone' ? <><Path d="M4 10v4h3.5L17 18.5v-13L7.5 10z" /><Path d="M7.5 14v4.5H10V15M19.7 10a3 3 0 0 1 0 4" /></> : null}
      {name === 'key' ? <><Circle cx={8} cy={15.5} r={4} /><Path d="m11 12.5 8.5-8.5M15.5 8l3 3M18 5.5l1.8 1.8" /></> : null}
      {name === 'pinned' ? <><Path d="M9 4h6l-.8 6 3.3 3.2v1.3h-11v-1.3L9.8 10z" /><Path d="M12 14.5V20.5" /></> : null}
      {name === 'pin' ? <><Path d="M12 20.5s-6.5-5.7-6.5-10.5a6.5 6.5 0 0 1 13 0c0 4.8-6.5 10.5-6.5 10.500z" /><Circle cx={12} cy={10} r={2.4} /></> : null}
      {name === 'logout' ? <><Path d="M13.5 4H6a1.5 1.5 0 0 0-1.5 1.500v13A1.5 1.5 0 0 0 6 20h7.5" /><Path d="M10 12h10.500M17 8.500l3.5 3.5-3.5 3.5" /></> : null}
      {name === 'trash' ? <><Path d="M4.5 7h15M9.5 7V4.500h5V7M6.5 7l.8 13h9.400l.8-13" /><Path d="M10.3 11v5M13.7 11v5" /></> : null}
      {name === 'plane' ? <Path d="M10.5 13.5 3.5 11l1.3-1.5 7.2.5 4.8-4.800a1.9 1.9 0 0 1 2.7 2.700L14.7 12.700l.5 7.2-1.5 1.300z" /> : null}
      {name === 'truck' ? <><Path d="M3 6.500h11v10H3zM14 10h4l3 3.200v3.300h-7" /><Circle cx={7.5} cy={17.5} r={1.8} /><Circle cx={17} cy={17.5} r={1.8} /></> : null}
      {name === 'lock' ? <><Rect x={5} y={10.5} width={14} height={10} rx={2.5} /><Path d="M8 10.500V8a4 4 0 0 1 8 0v2.500M12 14.500v2" /></> : null}
      {name === 'chat' ? <Path d="M6.5 4h11A2.5 2.5 0 0 1 20 6.500v7a2.5 2.5 0 0 1-2.5 2.500H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.500v-7A2.5 2.5 0 0 1 6.5 4z" /> : null}
      {name === 'swap' ? <Path d="M4 8.500h15M15 4.500l4 4-4 4M20 15.500H5M9 11.500l-4 4 4 4" /> : null}
      {name === 'book' ? <><Path d="M5 5.500A2 2 0 0 1 7 3.500h12v13H7a2 2 0 0 0-2 2z" /><Path d="M5 18.500a2 2 0 0 0 2 2h12v-4" /></> : null}
      {name === 'alert' ? <><Path d="M12 4 2.8 19.500h18.400z" /><Path d="M12 10v4.500M12 17v.1" /></> : null}
      {name === 'info' ? <><Circle cx={12} cy={12} r={8.5} /><Path d="M12 11v5M12 7.800v.1" /></> : null}
      {name === 'phoneApp' ? <><Rect x={6.5} y={3} width={11} height={18} rx={2.5} /><Path d="M10.5 18h3" /></> : null}
      {name === 'compass' ? <><Circle cx={12} cy={12} r={8.5} /><Path d="m15.5 8.5-2 5-5 2 2-5z" /></> : null}
      {name === 'bug' ? <><Path d="M8 9a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z" /><Path d="M12 9v9M4 13h4M16 13h4M5 7l3 2M19 7l-3 2M5 19l3-2M19 19l-3-2M10 5 9 3M14 5l1-2" /></> : null}
      {name === 'cap' ? <><Path d="M12 4.5 2.5 9.5 12 14.500l9.5-5z" /><Path d="M6.5 11.800v4.700c3 2.6 8 2.6 11 0v-4.700M21.5 9.500V15" /></> : null}
      {name === 'live' ? <><Circle cx={12} cy={12} r={2} /><Path d="M7.8 16.200a6 6 0 0 1 0-8.400M16.2 7.800a6 6 0 0 1 0 8.400M4.9 19.100a10 10 0 0 1 0-14.200M19.1 4.900a10 10 0 0 1 0 14.2" /></> : null}
      {name === 'send' ? <Path d="M12 19V5.5M6 11.5l6-6 6 6" /> : null}
      {name === 'mic' ? <><Rect x={9} y={3} width={6} height={11} rx={3} /><Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></> : null}
      {name === 'more' ? <><Circle cx={5.5} cy={12} r={1.2} fill={tint} /><Circle cx={12} cy={12} r={1.2} fill={tint} /><Circle cx={18.5} cy={12} r={1.2} fill={tint} /></> : null}
      {name === 'mute' ? <><Path d="M6 16.5V11a6 6 0 0 1 9.5-4.9M18 10.5v6l1.5 2H8M4 4l16 16" /><Path d="M10 20.5a2 2 0 0 0 4 0" /></> : null}
      {name === 'image' ? <><Rect x={3.5} y={4.5} width={17} height={15} rx={2.5} /><Circle cx={9} cy={9.5} r={1.5} /><Path d="m4 17 5-4.5 3.5 3 3-2.5 5 4.5" /></> : null}
      {name === 'bolt' ? <Path d="M13 3 5.5 13.5h5.5L10.5 21 18.5 10.5H13z" /> : null}
      {name === 'play' ? <Path d="M8 5.5v13l10.5-6.5z" fill={tint} /> : null}
      {name === 'spark' ? <Path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9zM18.5 16.5v4M16.5 18.5h4" /> : null}
    </Svg>
  );
}
