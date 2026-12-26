import { Ellipse, HStack, Image, Link, RoundedRectangle, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import { accessibilityHidden, aspectRatio, background, blur, containerBackground, font, foregroundStyle, frame, layoutPriority, lineLimit, minimumScaleFactor, monospacedDigit, offset, padding, resizable, shadow, shapes, strokeBorder, widgetAccentedRenderingMode, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { GlanceCar, GlanceFace, GlanceStat } from '@/shared';
import type { GlanceProps } from './props';

// REQ-1123, REQ-1369 (the owner Dec 24: "It should be 3D with the same design kit as our website, along with the actual images"):
// the CarmaCars widget on the home screen (small, medium, large), in StandBy and on the lock screen (circular, rectangular,
// inline). It draws one of the server's faces (web features/glance/model.ts facesOf): one large figure, the real car on a round
// stage beside or under it (never over it), one raised chip for what needs attention; the large one adds three figures and the next check-ins and
// check-outs. A car with no cutout gets a raised icon, never another car's picture. Light and dark; on a tinted or clear home
// screen everything is see-through and the car grey. Which face: Edit Widget > Show, else the app's own choice, else the first.
// Everything it uses is declared inside the function: the widget runs on its own, away from the app.
// StandBy and the lock screen show no money and no car.
type Config = { show?: string };
const Glance = (props: GlanceProps, env: WidgetEnvironment<Config>) => {
  'widget';
  const BIG = 10000; // "as wide as there is room"
  const clear = env.widgetRenderingMode === 'accented';
  const dark = clear || env.colorScheme === 'dark';
  // StandBy and the iPad's lock screen draw a home widget with no background of its own
  const bare = !clear && (env as { showsContainerBackground?: boolean }).showsContainerBackground === false;
  const C = clear
    ? { ink: '#FFFFFF', dim: '#FFFFFFB3', stage: ['#00000000', '#00000000'], panel: ['#FFFFFF24', '#FFFFFF24'], edge: '#FFFFFF33', shade: '#00000000', disc: ['#FFFFFF2E', '#FFFFFF2E'], rim: '#00000000', thumb: ['#FFFFFF29', '#FFFFFF29'], line: '#FFFFFF24', red: '#FFFFFF' }
    : dark
      ? { ink: '#FFFFFF', dim: '#B4B4BB', stage: ['#1B1B1F', '#2F2F36', '#3A3A42', '#0C0C0E'], panel: ['#4A4A53', '#2B2B31'], edge: '#FFFFFF47', shade: '#0000008C', disc: ['#8C8C96', '#3A3A42'], rim: '#141417', thumb: ['#A2A2AC', '#5E5E68'], line: '#FFFFFF24', red: '#FF7378' }
      : { ink: '#0B0B0C', dim: '#5E5E63', stage: ['#FFFFFF', '#F5F5F8', '#EFEFF3', '#C6C6CF'], panel: ['#FFFFFF', '#F1F1F5'], edge: '#FFFFFF', shade: '#14141E2E', disc: ['#FFFFFF', '#CFCFD7'], rim: '#A4A4AE', thumb: ['#FFFFFF', '#DADAE2'], line: '#0000001A', red: '#D0111B' };
  const down = (colors: string[]) => ({ type: 'linearGradient' as const, colors, startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } });
  const ICON = { need: 'bell.fill', request: 'tray.full.fill', car: 'car.fill', late: 'exclamationmark.circle.fill', money: 'dollarsign.circle.fill', in: 'key.fill', out: 'arrow.uturn.backward', lead: 'person.2.fill', won: 'trophy.fill', clock: 'clock.fill' } as const;

  const faces = (props.faces ? JSON.parse(props.faces) : []) as GlanceFace[];
  const pics = (props.pics ? JSON.parse(props.pics) : {}) as Record<string, string>;
  const fam = env.widgetFamily ?? 'systemSmall';
  const lock = fam === 'accessoryInline' || fam === 'accessoryCircular' || fam === 'accessoryRectangular';
  const allowed = lock || bare ? faces.filter((f) => !f.money) : faces;
  const chosen = env.configuration?.show;
  const b = (chosen ? allowed.find((f) => f.name === chosen || f.key === chosen) : null) ?? allowed.find((f) => f.key === props.show) ?? allowed[0] ?? null;
  // without a face: what to do about it, in two or three words
  const words = props.state === 'out' ? { big: 'Sign in', note: 'See your day here' } : props.state === 'in' ? { big: 'All clear', note: 'Nothing needs you' } : { big: 'Open', note: 'See your day here' };
  const f: GlanceFace = b ?? { key: '', name: '', label: 'CarmaCars', value: words.big, until: null, chip: null, path: '/', icon: 'car', car: { note: '', name: words.note, time: '', late: false, path: '/', pic: null }, stats: [], next: [], nothing: '', money: false };
  const link = (path: string) => `carmacars://${path.replace(/^\//, '')}`;
  const now = (env.date ?? new Date()).getTime();
  // past its time a countdown has nothing left to count: it says so
  const until = f.until && Date.parse(f.until) > now ? new Date(f.until) : null;
  const value = f.value || 'Due now';
  const old = props.at !== '' && now - Date.parse(props.at) > 20 * 3600_000;
  const c = f.car;

  if (fam === 'accessoryInline') {
    return <Text modifiers={[widgetURL(link(f.path))]}>{until ? `${f.label.replace(/ in$/, '')} ${c.time}` : `${f.label} ${value}${f.chip ? ` · ${f.chip.text}` : ''}`}</Text>;
  }
  if (fam === 'accessoryCircular') {
    return (
      <VStack spacing={0} modifiers={[widgetURL(link(f.path)), containerBackground('clear', 'widget')]}>
        <Image systemName={ICON[f.icon]} size={until || !b ? 20 : 11} />
        {until || !b ? null : <Text modifiers={[font({ size: 24, weight: 'heavy' }), minimumScaleFactor(0.4), lineLimit(1), monospacedDigit()]}>{value}</Text>}
        <Text modifiers={[font({ size: 9, weight: 'semibold' }), lineLimit(1), minimumScaleFactor(0.6)]}>{b ? (until ? c.note : f.label) : words.big}</Text>
      </VStack>);
  }
  if (fam === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL(link(f.path)), containerBackground('clear', 'widget'), frame({ maxWidth: BIG, alignment: 'leading' })]}>
        <HStack spacing={4}>
          <Image systemName={ICON[f.icon]} size={12} />
          <Text modifiers={[font({ size: 15, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.7)]}>{until ? c.name : `${f.label} ${value}`}</Text>
          <Spacer minLength={0} />
        </HStack>
        {until ? <Text date={until} dateStyle="relative" modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1)]} />
          : <Text modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1), minimumScaleFactor(0.8)]}>{`${c.time} ${c.name}`.trim()}</Text>}
        {c.note ? <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{until ? `${c.note} ${c.time}` : c.note}</Text> : null}
      </VStack>);
  }

  const Label = ({ size }: { size: number }) => <Text modifiers={[font({ size, weight: 'semibold' }), foregroundStyle(C.dim), lineLimit(1), minimumScaleFactor(0.8)]}>{f.label}</Text>;
  const Chip = () => (f.chip ? (
    <Text modifiers={[font({ size: 11, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(1), layoutPriority(1), padding({ horizontal: 9, vertical: 3 }),
      ...(clear ? [strokeBorder({ content: '#FFFFFF', style: { lineWidth: 1.2 }, shape: 'capsule' as const })]
        : [background(down(f.chip.tone === 'red' ? ['#E8202B', '#B40D16'] : dark ? ['#6A6A75', '#3E3E46'] : ['#3E3E45', '#1D1D21']), shapes.capsule()),
          strokeBorder({ content: down(['#FFFFFF80', '#FFFFFF00', '#FFFFFF00']), style: { lineWidth: 1 }, shape: 'capsule' as const }), shadow({ color: C.shade, radius: 3, y: 2 })])]}>{f.chip.text}</Text>) : null);
  // the figure; a longer one is drawn smaller, never under `min`. The car stands under or beside it and covers none of it
  const n = until ? 12 : value.length;
  const Num = ({ size, min = 0 }: { size: number; min?: number }) => {
    const m = [font({ size: Math.max(min, Math.round(size * (n > 6 ? 0.42 : n > 3 ? 0.66 : n > 2 ? 0.74 : 1))), weight: 'heavy' as const }), foregroundStyle(C.ink), lineLimit(1), minimumScaleFactor(0.5), monospacedDigit()];
    return until ? <Text date={until} dateStyle="relative" modifiers={m} /> : <Text modifiers={m}>{value}</Text>;
  };
  const raised = (radius: number) => [background(down(C.panel), shapes.roundedRectangle({ cornerRadius: radius })), strokeBorder({ content: down([C.edge, '#FFFFFF00']), style: { lineWidth: 1 }, shape: 'roundedRectangle' as const, cornerRadius: radius }), shadow({ color: C.shade, radius: 6, y: 4 })];
  // the car on its round stage: light behind it, the stage's edge and top, the shadow under the wheels, the car
  const Stand = ({ w, h }: { w: number; h: number }) => {
    const src = c.pic ? pics[c.pic.url] : undefined;
    return (
      <ZStack alignment="bottom" modifiers={[frame({ maxWidth: w, maxHeight: h + 7, alignment: 'bottom' }), accessibilityHidden(true)]}>
        {dark && !clear ? <Ellipse modifiers={[foregroundStyle('#FFFFFF57'), frame({ maxWidth: w * 0.8, maxHeight: h * 0.7 }), blur(16), offset({ y: -h * 0.1 })]} /> : null}
        <Ellipse modifiers={[foregroundStyle(C.rim), frame({ height: 22 }), offset({ y: 3 })]} />
        <Ellipse modifiers={[foregroundStyle(down(C.disc)), frame({ height: 22 })]} />
        {clear ? null : <Ellipse modifiers={[foregroundStyle('#00000099'), frame({ height: 7 }), padding({ horizontal: w * (src ? 0.08 : 0.34) }), blur(4), offset({ y: -5 })]} />}
        {src
          ? <Image uiImage={src} modifiers={[resizable(), widgetAccentedRenderingMode('desaturated'), aspectRatio({ contentMode: 'fit' }), frame({ maxWidth: w * 0.94, maxHeight: h, alignment: 'bottom' }), padding({ bottom: 7 })]} />
          : <Image systemName={b ? 'car.fill' : 'key.fill'} modifiers={[font({ size: Math.min(28, h * 0.44), weight: 'semibold' }), foregroundStyle(C.red), frame({ width: Math.min(58, h - 6), height: Math.min(58, h - 6) }), ...raised(Math.min(16, h * 0.26)), padding({ bottom: 7 })]} />}
      </ZStack>);
  };
  const Asof = () => (props.at && b ? (
    <HStack spacing={3}>
      <Image systemName="arrow.clockwise" size={9} color={C.dim} />
      <Text date={new Date(props.at)} dateStyle={old ? 'date' : 'time'} modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(C.dim), lineLimit(1), minimumScaleFactor(0.8)]} />
    </HStack>) : null);
  // beside a time the small widget has room for about 12 letters: the model, without its make and trim
  const tiny = (name: string) => {
    const words = (name.length > 12 ? name.replace(/^(Land Rover|Alfa Romeo|Aston Martin|(?!Range |Ram )\S+) (?=\S)/, '') : name).split(' ');
    while (words.length > 1 && words.join(' ').length > 12) words.pop();
    return words.join(' ');
  };
  // the car and its time under the stage; a long time stands alone on the small widget, and figures a day old say their date there
  const Caption = ({ small }: { small: boolean }) => (small && old && b ? <Asof /> : (
    <HStack spacing={5}>
      {c.time || c.note ? <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(c.late ? C.red : C.ink), lineLimit(1), layoutPriority(1)]}>{c.time || c.note}</Text> : null}
      {small && c.time.length > 10 ? null : <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(C.dim), lineLimit(1), minimumScaleFactor(0.85)]}>{small && c.time ? tiny(c.name) : c.name}</Text>}
      <Spacer minLength={0} />
    </HStack>));
  const shell = [widgetURL(link(f.path)), containerBackground(down(C.stage), 'widget')];

  // StandBy, across the room: the figure, what it is, the chip
  if (bare) {
    const m = env.widgetContentMargins;
    return (
      <VStack alignment="leading" spacing={2} modifiers={[frame({ maxWidth: BIG, maxHeight: BIG, alignment: 'leading' }), padding({ all: Math.max(8, m?.leading ?? 0) }), widgetURL(link(f.path)), containerBackground('clear', 'widget')]}>
        <Text modifiers={[font({ size: 16, weight: 'semibold' }), foregroundStyle('#FFFFFFB3'), lineLimit(1)]}>{f.label}</Text>
        <Spacer minLength={0} />
        {until ? <Text date={until} dateStyle="relative" modifiers={[font({ size: 36, weight: 'heavy' }), foregroundStyle('#FFFFFF'), lineLimit(1), minimumScaleFactor(0.5)]} />
          : <Text modifiers={[font({ size: value.length > 3 ? 54 : 82, weight: 'heavy' }), foregroundStyle('#FFFFFF'), lineLimit(1), minimumScaleFactor(0.5), monospacedDigit()]}>{value}</Text>}
        <Spacer minLength={0} />
        <Chip />
      </VStack>);
  }

  if (fam === 'systemMedium') {
    return (
      <HStack spacing={0} modifiers={[padding({ all: 12 }), ...shell]}>
        <VStack alignment="leading" spacing={4} modifiers={[padding({ leading: 4, vertical: 2 }), frame({ maxWidth: BIG, maxHeight: BIG, alignment: 'leading' })]}>
          <Label size={13} />
          <Num size={68} />
          <Spacer minLength={0} />
          {f.chip && !old ? <Chip /> : <Asof />}
        </VStack>
        <Link destination={link(c.path)}>
          <ZStack alignment="top" modifiers={[frame({ width: 186 }), frame({ maxHeight: BIG, alignment: 'top' })]}>
            <RoundedRectangle cornerRadius={16} modifiers={[foregroundStyle(down(C.panel)), strokeBorder({ content: down([C.edge, '#FFFFFF00']), style: { lineWidth: 1 }, shape: 'roundedRectangle', cornerRadius: 16 }), frame({ height: 106 }), shadow({ color: C.shade, radius: 6, y: 5 }), padding({ leading: 14 })]} />
            <VStack spacing={0} modifiers={[frame({ maxHeight: BIG, alignment: 'top' })]}>
              <VStack alignment="leading" spacing={1} modifiers={[padding({ top: 9, leading: 26, trailing: 12 }), layoutPriority(1)]}>
                <HStack spacing={4}>
                  <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(C.dim), lineLimit(1), minimumScaleFactor(0.8)]}>{c.note.replace(/ \S*\d\S*$/, '')}</Text>
                  <Spacer minLength={2} />
                  <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(c.late ? C.red : C.ink), lineLimit(1), layoutPriority(1)]}>{c.time}</Text>
                </HStack>
                <Text modifiers={[font({ size: 15, weight: 'bold' }), foregroundStyle(C.ink), lineLimit(1), minimumScaleFactor(0.75)]}>{c.name}</Text>
              </VStack>
              <Spacer minLength={0} />
              <Stand w={196} h={80} />
            </VStack>
          </ZStack>
        </Link>
      </HStack>);
  }
  if (fam === 'systemLarge' || fam === 'systemExtraLarge') {
    const rows = f.next.slice(0, f.stats.length ? 3 : 4);
    // with a full list there is one line for both: a short figure at the left, the car at its right
    const beside = rows.length > 1 && n < 6;
    const Stat = ({ s }: { s: GlanceStat }) => (
      <Link destination={link(s.path)}>
        <HStack spacing={5} modifiers={[padding({ horizontal: 6 }), frame({ height: 42 }), frame({ maxWidth: BIG }), ...raised(13)]}>
          <Text modifiers={[font({ size: s.value.length > 4 ? 15 : 18, weight: 'heavy' }), foregroundStyle(s.tone === 'red' ? C.red : C.ink), lineLimit(1), minimumScaleFactor(0.7), layoutPriority(1), monospacedDigit()]}>{s.value}</Text>
          <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(C.dim), lineLimit(1), minimumScaleFactor(0.8)]}>{s.label}</Text>
        </HStack>
      </Link>);
    const Next = ({ n }: { n: GlanceCar }) => {
      const src = n.pic ? pics[n.pic.url] : undefined;
      return (
        <Link destination={link(n.path)}>
          <HStack spacing={10} modifiers={[frame({ height: 40 })]}>
            <ZStack modifiers={[frame({ width: 56, height: 30 }), background(down(C.thumb), shapes.roundedRectangle({ cornerRadius: 9 })), accessibilityHidden(true)]}>
              {src ? <Image uiImage={src} modifiers={[resizable(), widgetAccentedRenderingMode('desaturated'), aspectRatio({ contentMode: 'fit' }), frame({ maxWidth: 50, maxHeight: 24 })]} /> : <Image systemName="car.fill" size={14} color={C.ink} />}
            </ZStack>
            <VStack alignment="leading" spacing={0}>
              <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(C.ink), lineLimit(1), minimumScaleFactor(0.8)]}>{n.name}</Text>
              <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(C.dim), lineLimit(1)]}>{n.note}</Text>
            </VStack>
            <Spacer minLength={4} />
            <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(n.late ? C.red : C.ink), lineLimit(1), layoutPriority(1), monospacedDigit()]}>{n.time}</Text>
          </HStack>
        </Link>);
    };
    return (
      <VStack spacing={8} modifiers={[padding({ all: 12 }), ...shell]}>
        <VStack alignment="leading" spacing={2} modifiers={[frame({ maxWidth: BIG, maxHeight: BIG, alignment: 'topLeading' }), padding({ horizontal: 4 })]}>
          <HStack modifiers={[frame({ height: 20 })]}><Label size={13} /><Spacer /><Chip /></HStack>
          {beside ? (
            <HStack alignment="bottom" spacing={8} modifiers={[frame({ maxHeight: BIG, alignment: 'center' })]}>
              <VStack modifiers={[layoutPriority(1)]}><Num size={84} /></VStack>
              <Link destination={link(c.path)}><Stand w={230} h={92} /></Link>
            </HStack>) : (<>
            <Num size={f.stats.length ? 72 : 104} min={34} />
            <Link destination={link(c.path)}><HStack spacing={0} modifiers={[frame({ maxWidth: BIG, maxHeight: BIG, alignment: 'bottom' })]}><Stand w={300} h={118} /></HStack></Link>
          </>)}
          <HStack spacing={6} modifiers={[padding({ top: 3 })]}><Caption small={false} /><Asof /></HStack>
        </VStack>
        {f.stats.length ? <HStack spacing={8}>{f.stats.map((s) => <Stat key={s.label} s={s} />)}</HStack> : null}
        {rows.length || f.nothing ? (
          <VStack spacing={0} modifiers={[padding({ horizontal: 12, vertical: 3 }), frame({ maxWidth: BIG }), ...raised(16)]}>
            {rows.length ? rows.flatMap((n, i) => [...(i ? [<RoundedRectangle key={`l${i}`} modifiers={[foregroundStyle(C.line), frame({ height: 1 })]} />] : []), <Next key={String(i)} n={n} />])
              : <HStack modifiers={[frame({ height: 38 })]}><Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(C.ink), lineLimit(1), minimumScaleFactor(0.8)]}>{f.nothing}</Text><Spacer minLength={0} /></HStack>}
          </VStack>) : null}
      </VStack>);
  }
  // small: the figure, the car on its stage under it, and the car's own time
  return (
    <VStack alignment="leading" spacing={6} modifiers={[padding({ horizontal: 14, top: 13, bottom: 12 }), ...shell]}>
      <VStack alignment="leading" spacing={0} modifiers={[frame({ maxWidth: BIG, maxHeight: BIG, alignment: 'topLeading' })]}>
        <HStack spacing={4} modifiers={[frame({ height: 20 })]}><Label size={12} /><Spacer minLength={0} /><Chip /></HStack>
        <Num size={42} min={24} />
        <HStack spacing={0} modifiers={[frame({ maxWidth: BIG, maxHeight: BIG, alignment: 'bottom' })]}><Stand w={130} h={42} /></HStack>
      </VStack>
      <Caption small />
    </VStack>);
};

/** Creating the widget gives the phone its drawing; the app does it again when the phone did not keep it (widgets/sync.ts). */
export const newWidget = () => createWidget<GlanceProps, Config>('Glance', Glance, { faces: '', pics: '', show: '', at: '', state: 'new' });
export default newWidget();
