// Mirrors web/src/features/sounds/SoundSettings.tsx
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { Button, Card, Check, H3, Row, Small } from '@/ui/kit';
import { getFlag, setFlag } from '@/native';
import type { ClientComp } from '../types';

type Kind = 'chat' | 'lead' | 'alert' | 'visitor';
interface Prefs { on: boolean; off: Kind[] }
const KINDS: readonly Kind[] = ['chat', 'lead', 'alert', 'visitor'];
const KIND_LABEL: Record<Kind, string> = { chat: 'A new live chat message', lead: 'A new lead', alert: 'A new notification', visitor: 'A new website visitor' };
// The website's four sounds (features/sounds/sounds.ts TONES) rendered to files.
const FILE: Record<Kind, number> = { chat: require('../../../../assets/sounds/chat.wav'), lead: require('../../../../assets/sounds/lead.wav'), alert: require('../../../../assets/sounds/alert.wav'), visitor: require('../../../../assets/sounds/visitor.wav') };
const keyOf = (userId: string) => `sounds.${userId}`;

// Kept on this phone. "Hear it" plays the same sound the website plays.
export const SoundSettings: ClientComp<{ userId: string }> = ({ p }) => {
  const [prefs, setP] = useState<Prefs | null>(null);
  useEffect(() => {
    void getFlag(keyOf(p.userId)).then((raw) => {
      try { const j = raw ? (JSON.parse(raw) as Partial<Prefs>) : null; setP({ on: j?.on !== false, off: Array.isArray(j?.off) ? j!.off!.filter((k): k is Kind => KINDS.includes(k as Kind)) : [] }); } catch { setP({ on: true, off: [] }); }
    });
  }, [p.userId]);
  const set = (next: Prefs) => { setP(next); void setFlag(keyOf(p.userId), JSON.stringify(next)); };
  const hear = (k: Kind) => {
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined).then(() => {
      const pl = createAudioPlayer(FILE[k]);
      pl.addListener('playbackStatusUpdate', (st) => { if (st.didJustFinish) pl.remove(); });
      pl.play();
    }).catch(() => undefined);
  };
  return (
    <Card testID="sound-settings">
      <H3>Sounds in this browser</H3>
      <Small>A short sound plays while a CarmaCars tab is open. Nothing plays for your own actions.</Small>
      <Check label="Play sounds. The speaker button at the top of every page does the same." on={prefs?.on ?? true} onChange={(on) => { if (prefs) set({ ...prefs, on }); }} testID="sound-on" />
      {KINDS.map((k) => (
        <View key={k}>
          <Row>
            <View style={{ flex: 1 }}><Check label={KIND_LABEL[k]} on={prefs ? !prefs.off.includes(k) : true} onChange={(on) => { if (prefs && prefs.on) set({ ...prefs, off: on ? prefs.off.filter((x) => x !== k) : [...prefs.off, k] }); }} testID={`sound-kind-${k}`} /></View>
            <Button label="Hear it" variant="outline" onPress={() => hear(k)} testID={`sound-hear-${k}`} />
          </Row>
        </View>
      ))}
    </Card>
  );
};
