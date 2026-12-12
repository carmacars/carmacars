import { useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { color, radius, space, type } from '@/theme';
import { Button, Check, Field, Notice } from '@/ui/kit';
import type { ClientComp, ClientProps } from '../types';
import { Msg, useVa, Why } from './parts';

// web features/va/VerifyUpload.tsx: one identity or coverage document. Every check is ticked before it can be approved;
// a rejection needs a reason the renter can act on.
const CHECKS: Record<string, string[]> = {
  licence: ['The name matches the booking', 'The date of birth matches', 'Class G2 or G (escalate a licence from outside Ontario)', 'Valid past the return date', 'Shows no sign of alteration'],
  selfie: ['The face matches the licence photo'],
  coverage_proof: ['Active to the return date', 'Covers this car and every driver, or is the Card on File covering this class and length']
};
type P = { id: string; kind: string; src: string; pdf: boolean };

function Verify({ p: { id, kind, src, pdf }, ctx }: ClientProps<P>) {
  const va = useVa();
  const list = CHECKS[kind.startsWith('licence') ? 'licence' : kind] ?? [];
  const [ticks, setTicks] = useState<boolean[]>(() => list.map(() => false));
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // a row whose file is not in storage: say so instead of a broken image
  const [missing, setMissing] = useState(false);
  const decide = async (approve: boolean) => {
    setPending(true);
    const r = await va('verify_upload', { upload: id, approve, reason: approve ? null : reason });
    setPending(false);
    if (!r.ok) { setMsg(r.message); return; }
    ctx.reload();
  };
  const all = ticks.every(Boolean);
  return (
    <View testID={`upload-${kind}`} style={{ gap: space.sm }}>
      {pdf ? <Button variant="outline" label="Open the PDF (link valid for one minute)" onPress={() => void WebBrowser.openBrowserAsync(src)} style={{ alignSelf: 'flex-start' }} />
        : missing ? <Notice tone="warn">File missing: this upload is on record but its file is not in storage. Reject it so the renter uploads it again.</Notice>
        : <Image source={{ uri: src }} cachePolicy="none" contentFit="contain" onError={() => setMissing(true)} accessibilityLabel={kind.replace(/_/g, ' ')}
            style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: color.track }} />}
      <Text style={type.eyebrow}>Checks</Text>
      {list.map((c, i) => <Check key={c} label={c} on={!!ticks[i]} onChange={(v) => setTicks((s) => s.map((x, j) => (j === i ? v : x)))} />)}
      <View>
        <Button testID={`approve-${kind}`} label="Approve" busy={pending} disabled={!all} onPress={() => void decide(true)} style={{ alignSelf: 'flex-start' }} />
        <Why why={!all ? 'Tick every check first' : null} />
      </View>
      <Field label="Reason shown to the renter" value={reason} onChangeText={setReason} placeholder="Photo unreadable, expired, name does not match" />
      <View>
        <Button variant="outline" label="Reject" busy={pending} disabled={reason.trim().length < 5} onPress={() => void decide(false)} style={{ alignSelf: 'flex-start' }} />
        <Why why={reason.trim().length < 5 ? 'Write the reason first (5 characters or more)' : null} />
      </View>
      {msg ? <Msg ok={false} text={msg} /> : null}
    </View>
  );
}
export const VerifyUpload: ClientComp<P> = (props) => <Verify {...props} />;
