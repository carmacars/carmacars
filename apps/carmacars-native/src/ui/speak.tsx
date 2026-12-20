// REQ-1190 (Dec 19): the Speak button under every long text box of the app. It records with the phone's microphone, sends the
// clip to the website's speech to text (msg.voice, the same one the website's Speak button uses) and adds the words to the end
// of the box for the person to read and change before saving. The clip is not kept. Not shown where there is no signed-in app state.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useAppOrNull } from '@/app-state';
import { color, space, type } from '@/theme';
import { Button } from '@/ui/kit';
import { joinSpoken } from '@/ui/speak-core';

export function SpeakButton({ value, onText, max }: { value: string; onText: (t: string) => void; max?: number }) {
  const app = useAppOrNull();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [state, setState] = useState<'idle' | 'listening' | 'working'>('idle');
  const [note, setNote] = useState<string | null>(null);
  if (!app) return null;
  const go = async () => {
    setNote(null);
    try {
      if (state === 'listening') {
        setState('working');
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) { setState('idle'); return; }
        const r = await app.api.form('msg.voice' as never, () => {
          const f = new FormData();
          f.append('audio', { uri, name: 'speech.m4a', type: 'audio/mp4' } as unknown as Blob);
          f.append('seconds', '30');
          return f;
        });
        setState('idle');
        if (!r.ok) { setNote(r.message || 'The words could not be made. Type it.'); return; }
        onText(joinSpoken(value, String((r.data as { text?: string } | undefined)?.text ?? ''), max));
        return;
      }
      const g = await requestRecordingPermissionsAsync();
      if (!g.granted) { setNote('CarmaCars cannot use the microphone. Allow it in the phone\'s Settings, then try again.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync(); recorder.record(); setState('listening');
    } catch { setState('idle'); setNote('The recording failed. Type it instead.'); }
  };
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <Button size="sm" variant="outline" testID="speak-button" label={state === 'listening' ? 'Stop speaking' : state === 'working' ? 'Turning your voice into text' : 'Speak instead of typing'}
        busy={state === 'working'} disabled={state === 'working'} onPress={() => { void go(); }} />
      {note ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red }]}>{note}</Text> : null}
    </View>
  );
}
