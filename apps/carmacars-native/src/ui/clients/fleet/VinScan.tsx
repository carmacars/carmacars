// Mirrors web/src/features/vin/VinScan.tsx: a VIN read from a photo, for every VIN field (the VIN list here).
// The website scans the barcode live and reads a photo's barcode in the browser first; the phone takes the photo and the
// server reads it (the same /api/vin/read route, as the portal step fleet.vin_read), then the VIN is checked as the website does.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Row } from '@/ui/kit';
import { Say, Small } from './parts';
import { pickPhotos, useFleetUpload } from './upload';
import { readMessage, type VinRead } from './web';

export function VinScan({ onVin, prefix = 'vin' }: { onVin: (vin: string, note: string) => void; prefix?: string }) {
  const send = useFleetUpload();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async (camera: boolean) => {
    setMsg(null);
    const got = await pickPhotos({ camera });
    if (!got.ok) { if (got.message) setMsg({ ok: false, text: got.message }); return; }
    setBusy(true);
    const r = await send<{ vins?: VinRead[] }>('vin_read', got.files[0]!);
    setBusy(false);
    const v = r.ok ? r.data.vins?.[0] : null;
    if (!v) { setMsg({ ok: false, text: (!r.ok && r.message) || 'No VIN could be read from this photo. Try a sharper photo, closer and in good light, or type it.' }); return; }
    const note = readMessage(v, 'photo');
    setMsg({ ok: v.checkOk, text: `${v.vin}: ${note}` });
    onVin(v.vin, note);
  };
  return (
    <View testID={`${prefix}-scan`}>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Scan the barcode" variant="outline" disabled={busy} onPress={() => void go(true)} testID={`${prefix}-scan-camera`} />
        <Button label={busy ? 'Reading the photo' : 'Photo of the VIN'} variant="outline" busy={busy} disabled={busy} onPress={() => void go(false)} testID={`${prefix}-scan-photo`} />
      </Row>
      <Small>Point the camera at the barcode in the driver&apos;s door frame or at the bottom of the windshield.</Small>
      {msg ? <Say ok={msg.ok} text={msg.text} testID={`${prefix}-scan-msg`} /> : null}
    </View>
  );
}
