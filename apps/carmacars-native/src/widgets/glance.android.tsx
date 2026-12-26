import { Box, Column, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, openURL, padding, paddingAll, size, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { GlanceFace } from '@/shared';
import type { GlanceProps } from './props';

// REQ-1123, REQ-1369: the CarmaCars widget on an Android home screen: the same face as the iPhone widget (glance.ios.tsx) in the
// parts Android widgets draw (no gradient, no overlap and no running countdown there, so "Check-in in" reads "Check-in" with its
// day and time): the figure and its chip, the real car beside it, then the figures and the next cars when the widget is taller.
// Which face: Settings > Widget in the app. A car with no cutout gets no picture, never another car's.
const Glance = (props: GlanceProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const C = dark ? { ink: '#FFFFFF', dim: '#B4B4BB', stage: '#1B1B1F', panel: '#38383F', red: '#FF7378', chip: '#5A5A64' } : { ink: '#0B0B0C', dim: '#5E5E63', stage: '#EFEFF3', panel: '#FFFFFF', red: '#D0111B', chip: '#2B2B31' };
  const faces = (props.faces ? JSON.parse(props.faces) : []) as GlanceFace[];
  const pics = (props.pics ? JSON.parse(props.pics) : {}) as Record<string, string>;
  const b = faces.find((f) => f.key === props.show) ?? faces[0] ?? null;
  // without a face: what to do about it, in two or three words, and the line under it
  const empty = props.state === 'out' ? { big: 'Sign in', small: 'See your day here' } : props.state === 'in' ? { big: 'All clear', small: 'Nothing needs you' } : { big: 'Open', small: 'See your day here' };
  const link = (path: string) => openURL(`carmacars://${path.replace(/^\//, '')}`);
  const label = b ? (b.until ? b.label.replace(/ in$/, '') : b.label) : 'CarmaCars';
  const value = b ? (b.until ? b.car.time : b.value) : empty.big;
  const src = b?.car.pic ? pics[b.car.pic.url] : undefined;
  const line = b ? `${b.until ? '' : b.car.time || b.car.note} ${b.car.name}`.trim() : empty.small;
  return (
    <Column modifiers={[fillMaxSize(), background(C.stage), paddingAll(14), link(b ? b.path : '/')]}>
      <Row modifiers={[fillMaxWidth()]} verticalAlignment="center">
        <Column modifiers={[width(118)]}>
          <Text color={C.dim} maxLines={1} style={{ fontSize: 13, fontWeight: '600' }}>{label}</Text>
          <Text color={C.ink} maxLines={value.length > 7 ? 2 : 1} style={{ fontSize: value.length > 7 ? 19 : value.length > 3 ? 32 : 44, fontWeight: 'bold' }}>{value}</Text>
          {b?.chip ? (
            <Box modifiers={[background(b.chip.tone === 'red' ? '#C9141E' : C.chip), cornerRadius(12), padding(9, 3, 9, 3)]}>
              <Text color="#FFFFFF" maxLines={1} style={{ fontSize: 12, fontWeight: 'bold' }}>{b.chip.text}</Text>
            </Box>) : null}
        </Column>
        <Spacer modifiers={[width(8)]} />
        <Column modifiers={[fillMaxWidth(), ...(b ? [link(b.car.path)] : [])]} horizontalAlignment="center">
          {src ? <Image source={{ uri: src }} contentScale="fit" contentDescription={null} modifiers={[size(168, 68)]} /> : null}
          <Text color={b?.car.late ? C.red : C.ink} maxLines={src ? 1 : 2} style={{ fontSize: 12, fontWeight: 'bold' }}>{line}</Text>
        </Column>
      </Row>
      {b && b.stats.length ? <Spacer modifiers={[height(10)]} /> : null}
      {b && b.stats.length ? (
        <Row modifiers={[fillMaxWidth(), background(C.panel), cornerRadius(14), padding(10, 8, 10, 8)]} horizontalArrangement="center">
          {b.stats.map((s) => (
            <Column key={s.label} modifiers={[width(96), link(s.path)]} horizontalAlignment="center">
              <Text color={s.tone === 'red' ? C.red : C.ink} maxLines={1} style={{ fontSize: 17, fontWeight: 'bold' }}>{s.value}</Text>
              <Text color={C.dim} maxLines={1} style={{ fontSize: 11 }}>{s.label}</Text>
            </Column>))}
        </Row>) : null}
      {b ? <Spacer modifiers={[height(8)]} /> : null}
      {b ? b.next.slice(0, 3).map((n, i) => (
        <Row key={String(i)} modifiers={[fillMaxWidth(), padding(0, 3, 0, 3), link(n.path)]} verticalAlignment="center">
          <Text color={n.late ? C.red : C.ink} maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>{n.time}</Text>
          <Spacer modifiers={[width(8)]} />
          <Text color={C.dim} maxLines={1} style={{ fontSize: 13 }}>{`${n.name}, ${n.note}`}</Text>
        </Row>)) : null}
      {b && !b.next.length && b.nothing ? <Text color={C.dim} maxLines={1} style={{ fontSize: 13 }}>{b.nothing}</Text> : null}
    </Column>);
};

/** Creating the widget gives the phone its drawing; the app does it again when the phone did not keep it (widgets/sync.ts). */
export const newWidget = () => createWidget<GlanceProps>('Glance', Glance, { faces: '', pics: '', show: '', at: '', state: 'new' });
export default newWidget();
