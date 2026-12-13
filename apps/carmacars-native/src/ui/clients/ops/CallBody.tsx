// Mirrors web/src/features/phone/client.tsx (CallBody): one call, its length, summary, voicemail, recording and transcript.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Button, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import type { PhoneItem } from './_web';
import { Bold, sentence, useOps } from './_kit';

export const mins = (s: number | null) => (s === null ? '' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim());

/** The website's audio element, in the app: Play, Pause, and the time. A recording of a call made from the site (or a voicemail
 * on an extension) lives in private storage: the server checks who may hear it and answers with a short-lived link. */
function Play({ url, label, testID }: { url: string; label: string; testID?: string }) {
  const { recording } = useOps();
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toggle = async () => {
    setErr('');
    if (loaded) { if (status.playing) player.pause(); else player.play(); return; }
    setBusy(true);
    try {
      const site = /^\/api\/staff\/phone\/recording/.test(url);
      const src = site ? (await recording(url)).url : url;
      await setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
      player.replace({ uri: src }); player.play(); setLoaded(true);
    } catch (e) { setErr(sentence(e, 'Not available.')); }
    setBusy(false);
  };
  const secs = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
  return (
    <View style={{ gap: 2 }}>
      <Button label={busy ? 'Loading' : loaded && status.playing ? `Pause ${label}` : label} variant="outline" disabled={busy} onPress={() => void toggle()} testID={testID} />
      {loaded && status.duration > 0 ? <Small>{secs(status.currentTime)} / {secs(status.duration)}</Small> : null}
      {err ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </View>
  );
}

export function CallBodyView({ m }: { m: PhoneItem }) {
  const [shown, setShown] = useState(false);
  const transcript = (m.transcript ?? []).filter((d) => d.text);
  return (
    <View style={{ gap: space.xs }}>
      {!m.missed && m.duration !== null ? <Small>{mins(m.duration)}{m.status && m.status !== 'answered' && m.status !== 'completed' ? ` · ${m.status}` : ''}</Small> : null}
      {m.summary ? <Text testID="call-summary" style={type.small}><Bold>{m.summary_by === 'ai' ? 'Summary (AI)' : 'Summary'}:</Bold> {m.summary_lines && m.summary_lines.length > 1 ? m.summary_lines.join(' ') : m.summary}</Text> : null}
      {m.next_steps && m.next_steps.length > 0 ? <Text style={type.small}><Bold>Next steps:</Bold> {m.next_steps.join(' ')}</Text> : null}
      {m.voicemail_text ? <Text style={type.small}><Bold>Voicemail:</Bold> {m.voicemail_text}</Text> : null}
      {m.voicemail_url ? <Play label="Play the voicemail" url={m.voicemail_url} /> : null}
      {m.recordings.map((r, i) => r.source === 'site'
        // a call made from the site: our own copy, which the server checks who may hear
        ? <Play key={i} label="Play recording" testID="call-recording" url={r.url} />
        : <Play key={i} label={`Recording${m.recordings.length > 1 ? ` ${i + 1}` : ''}`} url={r.url} />)}
      {transcript.length > 0 ? (
        <View>
          <Button label={shown ? 'Hide the transcript' : 'Transcript'} variant="ghost" onPress={() => setShown(!shown)} />
          {shown ? transcript.map((d, i) => <Text key={i} style={[type.small, { color: color.body, marginBottom: space.xs }]}>{d.who === 'call' ? null : <Bold>{d.who === 'us' ? 'CarmaCars' : 'Caller'}: </Bold>}{d.text}</Text>) : null}
        </View>
      ) : null}
    </View>
  );
}

export const CallBody: ClientComp<{ m: PhoneItem }> = ({ p }) => <CallBodyView m={p.m} />;
