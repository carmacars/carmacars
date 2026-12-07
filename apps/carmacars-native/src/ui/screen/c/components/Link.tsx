import { Pressable, Text } from 'react-native';
import type { SNode } from '../../../../shared.ts';
import { Button } from '@/ui/kit';
import { color, space } from '@/theme';
import { classes, registerClient, textOf, type Counterpart } from '../../registry';
import { Nodes, isInline, useScreen, variantOf } from '../../render';

// The site's Link (web/src/components/Link.tsx): a button when it carries the kit's btn classes, a box when it wraps
// blocks (a tile, a card), otherwise a red underlined link inside the sentence. Opening follows the site: the same page
// with another query in place, another page as a new screen.
const blocky = (p: Record<string, unknown>, kids?: SNode[]) => {
  const cls = classes({ t: 'c', c: '', p });
  return cls.some((c) => c === 'btn' || c.startsWith('btn--') || /tile|card|row|item|pt-link-card/.test(c)) || !!kids?.some((k) => !isInline(k));
};
const Link: Counterpart = ({ p, kids }) => {
  const ctx = useScreen();
  const href = String(p.href ?? '');
  const cls = classes({ t: 'c', c: '', p });
  if (!blocky(p, kids)) return <Text accessibilityRole="link" style={{ color: color.red, textDecorationLine: 'underline' }} onPress={() => ctx.open(href)}>{(kids ?? []).map((k, i) => (k.t === 'text' ? k.v : <Nodes key={i} nodes={[k]} />))}</Text>;
  if (cls.some((c) => c === 'btn' || c.startsWith('btn--'))) return <Button label={textOf(kids)} variant={variantOf(cls)} onPress={() => ctx.open(href)} style={cls.includes('btn--sm') ? { minHeight: 48, alignSelf: 'flex-start', marginBottom: 0 } : undefined} />;
  return <Pressable accessibilityRole="link" onPress={() => ctx.open(href)} style={({ pressed }) => [{ marginBottom: space.sm }, pressed && { opacity: 0.7 }]}><Nodes nodes={kids} /></Pressable>;
};
Link.inline = (p, kids) => !blocky(p, kids);
registerClient('components/Link.tsx#default', Link);
