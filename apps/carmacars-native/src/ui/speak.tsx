// REQ-1190 (Dec 19): the Speak button under every long text box of the app. It records with the phone's microphone, sends the
// clip to the website's speech to text (msg.voice, the same one the website's Speak button uses) and adds the words to the end
// of the box for the person to read and change before saving. The clip is not kept. Not shown where there is no signed-in app state.
// VoiceFill (Dec 23) is the same recorder for a form with many fields (the offer), as the website's VoiceFill.
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useAppOrNull } from '@/app-state';
import { extractSpoken, spokenFinds, type Spoken } from '@/shared';
import { color, space, type } from '@/theme';
import { Button, Card, Pair, Row } from '@/ui/kit';
import { joinSpoken } from '@/ui/speak-core';

/** Records, then turns the clip into words: go() once to start, again to stop. */
function useSpeech(onWords: (t: string) => void) {
  const app = useAppOrNull();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [state, setState] = useState<'idle' | 'listening' | 'working'>('idle');
  const [note, setNote] = useState<string | null>(null);
  const started = useRef(0);
  const go = async () => {
    if (!app) return;
    setNote(null);
    try {
      if (state === 'listening') {
        setState('working');
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) { setState('idle'); return; }
        const seconds = Math.max(1, Math.round((Date.now() - started.current) / 1000));
        const r = await app.api.form('msg.voice' as never, () => {
          const f = new FormData();
          f.append('audio', { uri, name: 'speech.m4a', type: 'audio/mp4' } as unknown as Blob);
          f.append('seconds', String(seconds));
          return f;
        });
        setState('idle');
        if (!r.ok) { setNote(r.message || 'The words could not be made. Type it.'); return; }
        const words = String((r.data as { text?: string } | undefined)?.text ?? '').trim();
        if (words) onWords(words); else setNote('No words were heard. Speak closer to the phone, or type it.');
        return;
      }
      const g = await requestRecordingPermissionsAsync();
      if (!g.granted) { setNote('CarmaCars cannot use the microphone. Allow it in the phone\'s Settings, then try again.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync(); recorder.record(); started.current = Date.now(); setState('listening');
    } catch { setState('idle'); setNote('The recording failed. Type it instead.'); }
  };
  return { on: !!app, state, note, go };
}
const Note = ({ text }: { text: string | null }) => (text ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red }]}>{text}</Text> : null);

export function SpeakButton({ value, onText, max }: { value: string; onText: (t: string) => void; max?: number }) {
  const m = useSpeech((t) => onText(joinSpoken(value, t, max)));
  if (!m.on) return null;
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <Button size="sm" variant="outline" testID="speak-button" label={m.state === 'listening' ? 'Stop speaking' : m.state === 'working' ? 'Turning your voice into text' : 'Speak instead of typing'}
        busy={m.state === 'working'} disabled={m.state === 'working'} onPress={() => { void m.go(); }} />
      <Note text={m.note} />
    </View>
  );
}

/** "Fill by voice": what was heard is shown for review, and goes into the form only when the person says so. */
export function VoiceFill({ onApply, testID = 'voice-fill' }: { onApply: (s: Spoken) => void; testID?: string }) {
  const [heard, setHeard] = useState<Spoken | null>(null);
  const m = useSpeech((t) => setHeard(extractSpoken(t)));
  if (!m.on) return null;
  const finds = heard ? spokenFinds(heard) : [];
  return (
    <View style={{ gap: space.sm, marginBottom: space.md }} testID={testID}>
      <Button size="sm" variant="outline" testID={`${testID}-start`} label={m.state === 'listening' ? 'Stop and read it' : m.state === 'working' ? 'Turning your voice into text' : 'Fill by voice'}
        busy={m.state === 'working'} disabled={m.state === 'working'} onPress={() => { void m.go(); }} style={{ alignSelf: 'flex-start' }} />
      {m.state === 'listening' ? <Text accessibilityLiveRegion="polite" style={type.small}>Listening. Say who, which car, the dates and the price. Press Stop when done.</Text> : null}
      <Note text={m.note} />
      {heard ? (
        <Card testID={`${testID}-review`}>
          <Text style={type.small}>{`Heard: ${heard.text}`}</Text>
          {finds.length ? finds.map(([k, v]) => <Pair key={k} k={k} v={v} />) : <Text style={type.small}>No fields found. The words can still go in the note.</Text>}
          <Row>
            <Button size="sm" label="Fill the form" testID={`${testID}-apply`} onPress={() => { onApply(heard); setHeard(null); }} />
            <Button size="sm" variant="outline" label="Discard" testID={`${testID}-discard`} onPress={() => setHeard(null)} />
          </Row>
        </Card>
      ) : null}
    </View>
  );
}
