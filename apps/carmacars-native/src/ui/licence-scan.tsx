import { useState } from 'react';
import { View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { color, space } from '@/theme';
import { Button, Small } from '@/ui/kit';
import { BarcodeCamera } from '@/ui/barcode-camera';
import { licenceDetails, parseAamva } from '../../../../web/src/features/licence/aamva.ts';

/** REQ-1322: the barcode on the back of a licence (Canada and the US) fills the licence number, who issued it, its expiry,
 *  the date of birth and the address. Read on the phone; nothing is sent until the person saves the form. */
export function LicenceScan({ onRead }: { onRead: (v: Record<string, string>) => void }) {
  const [perm, ask] = useCameraPermissions();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const start = async () => { setMsg(null); if (!perm?.granted) await ask(); setOpen(true); };
  return (
    <View style={{ marginBottom: space.md }}>
      <Button label="Scan the back of my licence" variant="outline" onPress={() => void start()} testID="licence-scan" />
      {msg ? <Small accessibilityLiveRegion="polite" style={{ color: color.ok }}>{msg}</Small> : null}
      <BarcodeCamera open={open} on={!!perm?.granted} tall prefix="licence" title="Scan your licence" types={['pdf417']} onClose={() => setOpen(false)}
        help="Hold the wide barcode on the back of your licence inside the frame. It reads by itself."
        problem={perm && !perm.granted ? 'The camera was not allowed. Allow it in the phone\'s Settings, or type the details.' : null}
        onCode={(data) => {
          const v = licenceDetails(data);
          if (!v) return false;
          setOpen(false); const name = parseAamva(data)?.full_name; setMsg(`Filled in from ${name ? `the licence of ${name}` : 'your licence'}. Check it, then save.`); onRead(v);
          return true;
        }} />
    </View>
  );
}
