import { Circle, HStack, Image, Link, RoundedRectangle, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import { background, containerBackground, fixedSize, font, foregroundStyle, frame, layoutPriority, lineLimit, minimumScaleFactor, monospacedDigit, multilineTextAlignment, padding, shapes, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { GlanceBoard, GlanceNext, GlanceStat } from '@/shared';
import type { GlanceProps } from './props';

// REQ-1123: the CarmaCars widget on the home screen (small, medium, large) and the lock screen (circular, rectangular,
// inline). It draws the server's board (web features/glance/model.ts boardOf): the one figure to read first, up to four
// more, the week's money and the next check-ins and check-outs. Each part opens its own screen. Black with the brand red.
// Everything it uses is declared inside the function: the widget runs on its own, away from the app.
// The lock screen shows counts, cars and times only: money stays on the home screen.
const Glance = (props: GlanceProps, env: WidgetEnvironment) => {
  'widget';
  const RED = '#FF2D3A', WHITE = '#FFFFFF', DIM = '#A1A1A6', PANEL = '#FFFFFF17', TRACK = '#FFFFFF2E';
  const TONE = { red: RED, amber: '#FFB340', green: '#32D74B', blue: '#5AB0FF', grey: DIM } as const;
  const ICON = { need: 'bell.fill', request: 'tray.full.fill', car: 'car.fill', late: 'exclamationmark.circle.fill', money: 'dollarsign.circle.fill', in: 'key.fill', out: 'arrow.uturn.backward', lead: 'person.2.fill', won: 'trophy.fill', clock: 'clock.fill' } as const;
  const b = (props.board ? JSON.parse(props.board) : null) as GlanceBoard | null;
  // without a board: what to do about it, in two or three words, and the line under it
  const empty = props.state === 'out' ? { big: 'Sign in', small: 'to see your day in CarmaCars', short: 'Sign in' }
    : props.state === 'in' ? { big: 'All clear', small: 'Nothing needs you', short: 'Clear' }
      : { big: 'Open CarmaCars', small: 'to show your day here', short: 'Open' };
  const link = (path: string) => `carmacars://${path.replace(/^\//, '')}`;
  const url = link(b ? b.path : '/');
  const now = (env.date ?? new Date()).getTime();
  const until = b?.lead.until && Date.parse(b.lead.until) > now ? new Date(b.lead.until) : null;
  const next = b?.next ?? [];
  const first = next[0];
  const fam = env.widgetFamily ?? 'systemSmall';

  if (fam === 'accessoryInline') {
    const words = !b ? `CarmaCars: ${props.state === 'new' ? 'open to see your day' : empty.big.toLowerCase()}`
      : b.who === 'owner' ? `${b.stats[0]?.value ?? ''} cars out` : `${b.lead.value} ${b.lead.label}${first && b.who !== 'renter' ? ` · ${first.time}` : ''}`;
    return <Text modifiers={[widgetURL(url)]}>{words}</Text>;
  }
  if (fam === 'accessoryCircular') {
    const v = !b ? null : b.who === 'renter' ? null : b.who === 'owner' ? b.stats[0]?.value ?? null : b.lead.value;
    return (
      <VStack spacing={0} modifiers={[widgetURL(url), containerBackground('clear', 'widget')]}>
        <Image systemName={!b && props.state === 'in' ? 'checkmark' : b?.who === 'admin' ? 'bell.fill' : 'car.fill'} size={v ? 11 : 20} />
        {v ? <Text modifiers={[font({ size: 24, weight: 'bold', design: 'rounded' }), minimumScaleFactor(0.5), lineLimit(1), monospacedDigit()]}>{v}</Text> : null}
        <Text modifiers={[font({ size: 9, weight: 'medium' }), lineLimit(1), minimumScaleFactor(0.7)]}>{!b ? empty.short : b.who === 'renter' ? 'Trip' : b.who === 'owner' ? 'out' : b.who === 'admin' ? 'to do' : 'today'}</Text>
      </VStack>);
  }
  if (fam === 'accessoryRectangular') {
    const head = !b ? 'CarmaCars' : b.who === 'owner' ? `${b.stats[0]?.value ?? ''} cars out` : `${b.lead.value} ${b.lead.label}`;
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL(url), containerBackground('clear', 'widget')]}>
        <HStack spacing={4}>
          <Image systemName={b?.who === 'admin' ? 'bell.fill' : 'car.fill'} size={12} />
          <Text modifiers={[font({ size: 15, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.7)]}>{b?.who === 'renter' ? b.lead.value : b ? head : empty.big}</Text>
          <Spacer />
        </HStack>
        {until ? <Text date={until} dateStyle="relative" modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1)]} />
          : <Text modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1), minimumScaleFactor(0.8)]}>{!b ? empty.small : first ? `${first.time} ${first.car}` : b.who === 'renter' ? b.lead.label : b.nothing}</Text>}
        {b && first ? <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{first.note}</Text> : null}
      </VStack>);
  }

  const Brand = () => (
    <HStack spacing={5}>
      <RoundedRectangle cornerRadius={2} modifiers={[frame({ width: 4, height: 13 }), foregroundStyle(RED)]} />
      <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(1)]}>{b ? b.title : 'CarmaCars'}</Text>
    </HStack>);
  const Asof = () => (props.at && b ? (
    <HStack spacing={3}>
      <Image systemName="arrow.clockwise" size={8} color={DIM} />
      <Text date={new Date(props.at)} dateStyle={now - Date.parse(props.at) > 20 * 3600_000 ? 'date' : 'time'} modifiers={[font({ size: 10 }), foregroundStyle(DIM), lineLimit(1)]} />
    </HStack>) : null);
  // the figure to read first; a name (a renter's car) takes two lines
  const Lead = ({ size }: { size: number }) => {
    const value = b ? b.lead.value : empty.big;
    const name = value.length > 7;
    return (
      <VStack alignment="leading" spacing={name ? 3 : 0}>
        <Text modifiers={[font({ size: name ? 20 : value.length > 4 ? Math.round(size * 0.68) : size, weight: 'bold', design: 'rounded' }), foregroundStyle(WHITE), lineLimit(name ? 2 : 1), minimumScaleFactor(0.6), monospacedDigit()]}>{value}</Text>
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(b ? TONE[b.lead.tone] : DIM), lineLimit(2), minimumScaleFactor(0.8)]}>{b ? b.lead.label : empty.small}</Text>
        {until ? <Text date={until} dateStyle="relative" modifiers={[font({ size: name ? 15 : 13, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(1), minimumScaleFactor(0.7), monospacedDigit()]} /> : null}
      </VStack>);
  };
  const Stat = ({ s }: { s: GlanceStat }) => (
    <Link destination={link(s.path)}>
      <VStack spacing={2}>
        <Image systemName={ICON[s.icon]} size={12} color={TONE[s.tone]} />
        <Text modifiers={[font({ size: 17, weight: 'bold', design: 'rounded' }), foregroundStyle(WHITE), lineLimit(1), minimumScaleFactor(0.6), monospacedDigit()]}>{s.value}</Text>
        <Text modifiers={[font({ size: 10, weight: 'medium' }), foregroundStyle(DIM), lineLimit(1), minimumScaleFactor(0.8)]}>{s.label}</Text>
      </VStack>
    </Link>);
  const Stats = () => (b && b.stats.length ? (
    <HStack spacing={0} modifiers={[padding({ vertical: 7, horizontal: 10 }), background(PANEL, shapes.roundedRectangle({ cornerRadius: 12 }))]}>
      {b.stats.flatMap((s, i) => (i ? [<Spacer key={`g${i}`} minLength={4} />, <Stat key={s.label} s={s} />] : [<Stat key={s.label} s={s} />]))}
    </HStack>) : null);
  // one check-in or check-out: what it is, the car, the time
  const Next = ({ n, note }: { n: GlanceNext; note: boolean }) => {
    const tint = n.late ? RED : n.kind === 'in' ? TONE.blue : TONE.amber;
    return (
      <Link destination={link(n.path)}>
        <HStack spacing={7}>
          <ZStack>
            <Circle modifiers={[frame({ width: 22, height: 22 }), foregroundStyle(PANEL)]} />
            <Image systemName={n.kind === 'in' ? 'key.fill' : 'arrow.uturn.backward'} size={10} color={tint} />
          </ZStack>
          <VStack alignment="leading" spacing={0}>
            <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(WHITE), lineLimit(1)]}>{n.car}</Text>
            {note ? <Text modifiers={[font({ size: 10 }), foregroundStyle(DIM), lineLimit(1)]}>{n.note}</Text> : null}
          </VStack>
          <Spacer minLength={4} />
          <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(n.late ? RED : WHITE), lineLimit(1), multilineTextAlignment('trailing'), monospacedDigit(), layoutPriority(1)]}>{n.time}</Text>
        </HStack>
      </Link>);
  };
  const Nothing = () => (b && b.nothing ? (
    <HStack spacing={6}>
      <Image systemName="checkmark.circle.fill" size={14} color={TONE.green} />
      <Text modifiers={[font({ size: 12 }), foregroundStyle(DIM), lineLimit(2)]}>{b.nothing}</Text>
      <Spacer minLength={0} />
    </HStack>) : null);
  // seven bars, today in red
  const Bars = ({ h }: { h: number }) => (b?.chart ? (
    <HStack alignment="bottom" spacing={6}>
      {b.chart.days.map((d, i) => (
        <VStack key={String(i)} spacing={3}>
          <RoundedRectangle cornerRadius={3} modifiers={[frame({ width: 13, height: Math.max(4, Math.round(h * d.share)) }), foregroundStyle(i === 6 ? RED : d.share ? '#FFFFFFB3' : TRACK)]} />
          <Text modifiers={[font({ size: 9, weight: 'medium' }), foregroundStyle(i === 6 ? WHITE : DIM)]}>{d.day}</Text>
        </VStack>))}
    </HStack>) : null);
  const shell = [widgetURL(url), containerBackground({ type: 'linearGradient', colors: ['#24090C', '#0B0B0C'], startPoint: { x: 0, y: 0 }, endPoint: { x: 0.7, y: 0.8 } }, 'widget')];

  if (fam === 'systemMedium') {
    if (!b || (!b.stats.length && !next.length)) {
      return <HStack modifiers={shell}><VStack alignment="leading" spacing={4}><Brand /><Spacer /><Lead size={40} /></VStack><Spacer /><Image systemName="car.fill" size={54} color={RED} /></HStack>;
    }
    if (b.who === 'renter' && first) {
      return (
        <HStack modifiers={shell}>
          <VStack alignment="leading" spacing={2}><Brand /><Spacer minLength={2} /><Lead size={40} /></VStack>
          <Spacer />
          <VStack alignment="trailing" spacing={3}>
            <Image systemName="car.fill" size={34} color={RED} />
            <Spacer minLength={2} />
            <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(1), minimumScaleFactor(0.8)]}>{first.time}</Text>
            <Text modifiers={[font({ size: 11 }), foregroundStyle(DIM), lineLimit(1)]}>{first.note}</Text>
          </VStack>
        </HStack>);
    }
    return (
      <HStack spacing={14} modifiers={shell}>
        <VStack alignment="leading" spacing={2} modifiers={[frame({ width: 96, alignment: 'leading' })]}>
          <Brand />
          <Spacer minLength={2} />
          <Lead size={42} />
          <Spacer minLength={2} />
          <Asof />
        </VStack>
        <VStack alignment="leading" spacing={7}>
          <Stats />
          {next.length ? next.slice(0, b.stats.length ? 2 : 3).map((n, i) => <Next key={String(i)} n={n} note={!b.stats.length} />) : <Nothing />}
          <Spacer minLength={0} />
        </VStack>
      </HStack>);
  }
  if (fam === 'systemLarge' || fam === 'systemExtraLarge') {
    return (
      <VStack alignment="leading" spacing={11} modifiers={shell}>
        <HStack><Brand /><Spacer /><Asof /></HStack>
        <HStack alignment="bottom">
          <Lead size={52} />
          <Spacer />
          {b?.chart ? (
            <Link destination={link(b.chart.path)}>
              <VStack alignment="trailing" spacing={6}>
                <HStack spacing={5}>
                  <Text modifiers={[font({ size: 11 }), foregroundStyle(DIM), lineLimit(1), fixedSize({ horizontal: true, vertical: false })]}>{b.chart.label}</Text>
                  <Text modifiers={[font({ size: 15, weight: 'bold', design: 'rounded' }), foregroundStyle(TONE.green), lineLimit(1), monospacedDigit()]}>{b.chart.value}</Text>
                </HStack>
                <Bars h={44} />
              </VStack>
            </Link>) : null}
        </HStack>
        <Stats />
        {next.length ? next.slice(0, 4).map((n, i) => <Next key={String(i)} n={n} note />) : <Nothing />}
        <Spacer minLength={0} />
      </VStack>);
  }
  // small: the figure, the two or three counts that are not zero, and what is next
  const counts = b ? b.stats.filter((s) => s.icon !== 'money' && s.value !== '0' && s.value !== b.lead.value).slice(0, 3) : [];
  return (
    <VStack alignment="leading" spacing={4} modifiers={shell}>
      <HStack><Brand /><Spacer minLength={0} /></HStack>
      <Spacer minLength={0} />
      <Lead size={44} />
      <Spacer minLength={0} />
      {counts.length ? <HStack spacing={9}>{counts.map((s) => (
        <HStack key={s.label} spacing={3}><Image systemName={ICON[s.icon]} size={11} color={TONE[s.tone]} /><Text modifiers={[font({ size: 13, weight: 'bold', design: 'rounded' }), foregroundStyle(WHITE), monospacedDigit()]}>{s.value}</Text></HStack>))}</HStack> : null}
      {first && b?.who !== 'renter' ? (
        <HStack spacing={4}>
          <Image systemName={first.kind === 'in' ? 'key.fill' : 'arrow.uturn.backward'} size={9} color={first.late ? RED : first.kind === 'in' ? TONE.blue : TONE.amber} />
          <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(first.late ? RED : WHITE), lineLimit(1), monospacedDigit()]}>{first.time}</Text>
          <Text modifiers={[font({ size: 11 }), foregroundStyle(DIM), lineLimit(1)]}>{first.car}</Text>
        </HStack>) : null}
    </VStack>);
};

export default createWidget<GlanceProps>('Glance', Glance, { board: '', at: '', state: 'new' });
