// Mirrors web/src/features/phone/client.tsx (CallBody): one call, its length, summary, voicemail, recording and transcript.
import { useState } from 'react';
import { Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { Button, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import type { PhoneItem } from './_web';
import { Bold, Lnk } from './_kit';

export const mins = (s: number | null) => (s === null ? '' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim());
const open = (url: string) => { void WebBrowser.openBrowserAsync(url); };

export function CallBodyView({ m }: { m: PhoneItem }) {
  const [shown, setShown] = useState(false);
  const transcript = (m.transcript ?? []).filter((d) => d.text);
  return (
    <View style={{ gap: space.xs }}>
      {!m.missed && m.duration !== null ? <Small>{mins(m.duration)}{m.status && m.status !== 'answered' && m.status !== 'completed' ? ` · ${m.status}` : ''}</Small> : null}
      {m.summary ? <Text testID="call-summary" style={type.small}><Bold>{m.summary_by === 'ai' ? 'Summary (AI)' : 'Summary'}:</Bold> {m.summary_lines && m.summary_lines.length > 1 ? m.summary_lines.join(' ') : m.summary}</Text> : null}
      {m.next_steps && m.next_steps.length > 0 ? <Text style={type.small}><Bold>Next steps:</Bold> {m.next_steps.join(' ')}</Text> : null}
      {m.voicemail_text ? <Text style={type.small}><Bold>Voicemail:</Bold> {m.voicemail_text}</Text> : null}
      {m.voicemail_url ? <Lnk label="Play the voicemail" onPress={() => open(m.voicemail_url!)} /> : null}
      {m.recordings.map((r, i) => r.source === 'site'
        // a call made from the site: our own copy, which the server checks who may hear
        ? <Lnk key={i} label="Play recording" testID="call-recording" onPress={() => open(r.url)} />
        : <Lnk key={i} label={`Recording${m.recordings.length > 1 ? ` ${i + 1}` : ''}`} onPress={() => open(r.url)} />)}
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
