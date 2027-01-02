import { useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import { Button, Field, Notice, P, Row, Small, StepBar } from '@/ui/kit';

// The guided check-in (web features/handover/GuidedShots.tsx, REQ-955): one step at a time, what to photograph and where to
// stand, then the phone's camera. A step is skipped with a reason. The photos join the same list as the picker's.
type Step = { key: string; label: string; how: string };
export function GuidedShots({ steps, has, busy, onShoot, onSkips, count }: { steps: Step[]; has: (key: string) => boolean; busy: boolean; onShoot: (key: string) => void; onSkips: (words: string) => void; count: number }) {
  const [i, setI] = useState(0);
  const [skips, setSkips] = useState<Record<string, string>>({});
  const [why, setWhy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const nameOf = (k: string) => steps.find((s) => s.key === k)?.label ?? k;
  const go = (n: number) => { setErr(null); setWhy(''); setI(n); };
  const step = steps[i];
  const skipped = Object.keys(skips).map(nameOf);
  if (!step) return (
    <View testID="guided-end" style={{ marginBottom: space.md }}>
      <P>{`All steps done. ${count} photo${count === 1 ? '' : 's'} saved${skipped.length ? `; skipped: ${skipped.join(', ')}` : ''}.`}</P>
      <Button label="Go back to the first step" variant="outline" onPress={() => go(0)} />
    </View>
  );
  const have = has(step.key);
  const skip = () => {
    if (why.trim().length < 3) { setErr('Say why you skip this one (a few words).'); return; }
    const next = { ...skips, [step.key]: why.trim() };
    setSkips(next);
    onSkips(Object.entries(next).map(([k, v]) => `${nameOf(k)} skipped: ${v}`).join('; '));
    go(i + 1);
  };
  return (
    <View testID="guided" style={{ marginBottom: space.md }}>
      <StepBar done={i} total={steps.length} testID="guided-count" />
      <Text accessibilityRole="header" style={[type.h3, { marginTop: space.sm }]}>{step.label}</Text>
      {step.how ? <P>{step.how}</P> : null}
      <Button label={have ? 'Take it again' : 'Open the camera'} variant={have ? 'outline' : 'primary'} busy={busy} onPress={() => onShoot(step.key)} testID="guided-open" />
      {have ? <Small>Saved. Check it is sharp and shows everything; take it again if not.</Small> : null}
      <Row style={{ marginVertical: space.sm }}>
        <Button label="Back" variant="outline" disabled={i === 0} onPress={() => go(i - 1)} style={{ flex: 1, marginBottom: 0 }} />
        <Button label="Next" disabled={!have} hint={!have ? 'Take the photo, or skip this step' : undefined} onPress={() => go(i + 1)} style={{ flex: 1, marginBottom: 0 }} testID="guided-next" />
      </Row>
      {err ? <Notice tone="warn">{err}</Notice> : null}
      {!have ? <><Field label="Cannot take this one? Say why" value={why} onChangeText={setWhy} maxLength={120} testID="guided-why" />
        <Button label="Skip this step" variant="outline" onPress={skip} testID="guided-skip" /></> : null}
    </View>
  );
}
