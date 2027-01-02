import { Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { color, font, space, type } from '@/theme';
import { Small } from '@/ui/kit';
import { Fold } from '@/ui/clients/booking/parts';

// What to send for coverage on one's own policy (web features/portal/CoverageExamples.tsx, r48): a made-up pink slip and a
// made-up OPCF 27 page with the parts that must show circled and numbered, where to find them and how to photograph them.
type Word = [x: number, y: number, size: number, words: string, bold?: boolean];
type Ring = [cx: number, cy: number, rx: number, ry: number];
const PINK: Word[] = [[24, 36, 13, 'ONTARIO STANDARD AUTOMOBILE POLICY', true], [24, 54, 12, 'Liability insurance card (keep in the car)'], [24, 84, 11, 'INSURER'], [24, 101, 15, 'Example Insurance Co.', true],
  [24, 130, 11, 'NAMED INSURED'], [24, 147, 15, 'ALEX SAMPLE', true], [250, 130, 11, 'POLICY NUMBER'], [250, 147, 15, 'EX-000-123456', true], [24, 178, 11, 'EFFECTIVE'], [24, 195, 14, '2026-01-01', true],
  [130, 178, 11, 'EXPIRY'], [130, 195, 14, '2027-01-01', true], [250, 178, 11, 'VEHICLE'], [250, 195, 13, '2020 Sample Sedan'], [24, 240, 10, 'Illustration only. Not a real policy.']];
const OPCF: Word[] = [[24, 34, 15, 'Example Insurance Co.', true], [24, 52, 12, 'Certificate of Automobile Insurance: declarations page'], [24, 80, 11, 'Named insured'], [24, 96, 14, 'ALEX SAMPLE', true],
  [250, 80, 11, 'Policy number'], [250, 96, 14, 'EX-000-123456', true], [24, 124, 11, 'Policy period'], [24, 140, 13, '2026-01-01 to 2027-01-01', true], [24, 178, 12, 'Endorsements (OPCF)', true],
  [24, 200, 12, 'OPCF 20  Loss of Use'], [24, 226, 12, 'OPCF 27  Liability for Damage to Non-Owned Automobiles', true], [24, 252, 12, 'OPCF 44R  Family Protection Coverage'], [24, 300, 10, 'Illustration only. Not a real policy.']];
const PAGES = {
  // style-allow: the pink of a real pink slip
  pink: { h: 270, paper: '#f7d3de', edge: '#b9788c', ink: '#2b0f18', words: PINK, rings: [[95, 142, 82, 22], [322, 142, 82, 22], [110, 189, 98, 22], [104, 95, 90, 20]] as Ring[], title: 'This is a pink slip.',
    say: 'Example pink slip with the 4 parts that must show circled: your name, the policy number, the dates, the insurer',
    parts: ['Your name', 'The policy number', 'The dates (it must still be valid after your return)', 'The insurer'] },
  opcf: { h: 330, paper: color.white, edge: color.quiet, ink: color.ink, words: OPCF, rings: [[208, 222, 198, 18], [95, 91, 82, 18], [322, 91, 82, 18], [110, 135, 98, 18], [100, 29, 86, 16]] as Ring[], title: 'This is an OPCF 27 endorsement page.',
    say: 'Example policy page with the OPCF 27 line circled, and your name, the policy number, the dates and the insurer',
    parts: ['The line "OPCF 27 Liability for Damage to Non-Owned Automobiles"', 'Your name', 'The policy number', 'The policy dates', 'The insurer'] }
};
function Example({ kind }: { kind: keyof typeof PAGES }) {
  const d = PAGES[kind];
  return (
    <View testID={`example-${kind}`} style={{ marginBottom: space.md }}>
      <View accessible accessibilityRole="image" accessibilityLabel={d.say} style={{ width: '100%', aspectRatio: 440 / d.h }}>
        <Svg width="100%" height="100%" viewBox={`0 0 440 ${d.h}`}>
          <Rect x="6" y="6" width="428" height={d.h - 12} rx="8" fill={d.paper} stroke={d.edge} strokeWidth="2" />
          {kind === 'opcf' ? <Line x1="24" y1="158" x2="416" y2="158" stroke={color.line} /> : null}
          {d.words.map(([x, y, size, words, bold]) => <SvgText key={`${x}-${y}`} x={x} y={y} fontSize={size} fontFamily={bold ? font.semi : font.text} fill={d.ink}>{words}</SvgText>)}
          <SvgText x="220" y={d.h / 2 + 35} transform={`rotate(-14 220 ${d.h / 2 + 35})`} textAnchor="middle" fontSize="54" fontFamily={font.displayHeavy} fill={color.black} opacity={0.08}>EXAMPLE</SvgText>
          {d.rings.map(([cx, cy, rx, ry], i) => (
            <G key={`${cx}-${cy}`}><Ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={color.red} strokeWidth="3" strokeDasharray="7 4" />
              <Circle cx={cx + rx - 4} cy={cy - ry + 2} r="11" fill={color.red} /><SvgText x={cx + rx - 4} y={cy - ry + 6.5} textAnchor="middle" fontSize="13" fontFamily={font.semi} fill={color.white}>{String(i + 1)}</SvgText></G>))}
        </Svg>
      </View>
      <Small style={{ color: color.ink, marginTop: space.xs }}>{`${d.title} Yours must show the circled parts:`}</Small>
      {d.parts.map((p, i) => <Small key={p}>{`${i + 1}. ${p}`}</Small>)}
    </View>
  );
}

const FIND = ['Open your insurance company\'s app or website and look for "Documents" or "Pink slip".', 'Or search your email for the policy your insurer sent you (often a PDF).', 'Or look in your car\'s glovebox: the pink slip is kept there.',
  'No OPCF 27 line? Call your insurer and ask them to add "OPCF 27" to your policy. It is often free or a few dollars.'];
const PHOTO = ['Put the page flat on a table.', 'All four corners must be in the photo.', 'No glare: turn off the flash, move away from the lamp.', 'Check you can read every word before you send it. A PDF from your insurer is even better.'];
const REFUSED = ['It is not the right page (for example a bill or a renewal letter instead of the pink slip or the OPCF 27 page).', 'The OPCF 27 line is not on it.', 'The name is not yours, or the policy ends before your return.', 'We cannot read it: blurry, cut off, or glare on it.'];
const Lines = ({ title, rows }: { title: string; rows: string[] }) => (
  <View style={{ marginBottom: space.sm }}><Text style={[type.label, { marginBottom: space.xs }]}>{title}</Text>{rows.map((r, i) => <Small key={r}>{`${i + 1}. ${r}`}</Small>)}</View>
);
export function CoverageExamples({ refused = false }: { refused?: boolean }) {
  return (
    <Fold summary="See what to send: examples of a pink slip and an OPCF 27 page" open={refused} testID="coverage-examples">
      <Example kind="pink" /><Example kind="opcf" />
      <Lines title="Where to find it" rows={FIND} /><Lines title="How to take the photo" rows={PHOTO} />
      {refused ? <Lines title="Why we send one back" rows={REFUSED} /> : null}
    </Fold>
  );
}
