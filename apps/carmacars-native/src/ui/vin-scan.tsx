import { useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { CameraView, scanFromURLAsync, useCameraPermissions, type BarcodeType } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '@/app-state';
import { color, radius, space, type } from '@/theme';
import { Button, Row, Small } from '@/ui/kit';
import { bestVin, readMessage, type VinRead } from '../../../../web/src/features/vin/vin-read.ts';

// The VIN scanner (web features/vin/VinScan.tsx, release 28), one for every VIN field of the app: the list of VINs (every
// portal's VinList), the earnings calculator and the application. Two ways in, as on the site:
//   Scan the barcode  the back camera, live; the barcode on the driver's door jamb or under the windshield is read on the
//                     phone (expo-camera), nothing is sent anywhere
//   Photo of the VIN  a photo taken or chosen: its barcode first (on the phone), else the server reads the printed VIN
//                     (vin.read, the site's /api/vin/read within the day's free AI allowance)
// Either way the VIN is checked (vin-read.ts) and handed to the field. The person checks it before saving.
// The barcode types the site's barcode.ts reads: Code 39, Code 128, Data Matrix, QR and PDF417.
const TYPES: BarcodeType[] = ['code39', 'code128', 'datamatrix', 'qr', 'pdf417'];
/** The photo sent to the server: a JPEG no wider than 1,600 px (enough for the printed VIN, within the API's size). */
const SIDE = 1600;

async function pick(camera: boolean): Promise<ImagePicker.ImagePickerAsset | null | 'denied'> {
  const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return 'denied';
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9 };
  const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  return r.canceled ? null : r.assets[0] ?? null;
}
/** Take a photo or choose one (the site's file input offers both on a phone). */
const askSource = () => new Promise<boolean | null>((done) => {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions({ options: ['Take a photo', 'Choose a photo', 'Cancel'], cancelButtonIndex: 2 }, (i) => done(i === 0 ? true : i === 1 ? false : null));
  } else {
    Alert.alert('Photo of the VIN', undefined, [{ text: 'Take a photo', onPress: () => done(true) }, { text: 'Choose a photo', onPress: () => done(false) }, { text: 'Cancel', style: 'cancel', onPress: () => done(null) }], { cancelable: true, onDismiss: () => done(null) });
  }
});

export function VinScan({ onVin, prefix = 'vin' }: {
  /** the VIN read and the sentence to show under the field */
  onVin: (vin: string, note: string) => void; prefix?: string;
}) {
  const { api } = useApp();
  const [perm, askPerm] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [camErr, setCamErr] = useState<string | null>(null);
  const got = useRef(false);

  const done = (r: VinRead, how: 'barcode' | 'photo') => {
    const note = readMessage(r, how);
    setMsg({ ok: r.checkOk, text: `${r.vin}: ${note}` });
    onVin(r.vin, note);
  };

  const startScan = async () => {
    setMsg(null); setCamErr(null);
    got.current = false;
    const p = perm?.granted ? perm : await askPerm();
    if (!p.granted) setCamErr('The camera was not allowed. Allow it in the phone\'s Settings, or take a photo instead.');
    setScanning(true);
  };
  const onCode = ({ data }: { data: string }) => {
    if (got.current) return;
    const r = bestVin(data);
    if (!r) return;
    got.current = true;
    setScanning(false);
    done(r, 'barcode');
  };

  const fromPhoto = async () => {
    // from the scanner: its screen closes first, so the choice of a photo shows over this one
    if (scanning) { setScanning(false); await new Promise((r) => setTimeout(r, 400)); }
    setMsg(null);
    const camera = await askSource();
    if (camera === null) return;
    const a = await pick(camera).catch(() => null);
    if (a === 'denied') { setMsg({ ok: false, text: camera ? 'CarmaCars cannot use the camera. Allow it in the phone\'s Settings, then try again.' : 'CarmaCars cannot use the photos. Allow it in the phone\'s Settings, then try again.' }); return; }
    if (!a) return;
    setBusy(true);
    try {
      // the barcode in the photo first: free, on the phone
      try {
        for (const b of await scanFromURLAsync(a.uri, TYPES)) { const r = bestVin(b.data); if (r) { done(r, 'barcode'); return; } }
      } catch { /* no barcode: the server reads the printed VIN */ }
      const ctx = ImageManipulator.manipulate(a.uri);
      if (Math.max(a.width, a.height) > SIDE) ctx.resize(a.width >= a.height ? { width: SIDE } : { height: SIDE });
      const out = await (await ctx.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG, base64: true });
      const res = await api.call('vin.read', { body: { image: `data:image/jpeg;base64,${out.base64 ?? ''}` } });
      const r = res.ok ? (res.data as VinRead[])[0] : null;
      if (!r) { setMsg({ ok: false, text: (!res.ok && res.message) || 'No VIN could be read from this photo. Try a sharper photo, closer and in good light, or type it.' }); return; }
      done(r, 'photo');
    } catch {
      setMsg({ ok: false, text: 'The photo could not be read just now. Try again, or type the VIN.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View testID={`${prefix}-scan`} style={{ marginBottom: space.md }}>
      <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
        <Button label="Scan the barcode" variant="outline" disabled={busy} onPress={() => void startScan()} testID={`${prefix}-scan-camera`} style={{ minHeight: 40 }} />
        <Button label={busy ? 'Reading the photo' : 'Photo of the VIN'} variant="outline" busy={busy} onPress={() => void fromPhoto()} testID={`${prefix}-scan-photo`} style={{ minHeight: 40 }} />
      </Row>
      {msg ? <Small testID={`${prefix}-scan-msg`} accessibilityLiveRegion="polite" style={{ marginTop: space.xs, color: msg.ok ? color.body : color.warn }}>{msg.text}</Small> : null}
      <Modal visible={scanning} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setScanning(false)}>
        <SafeAreaView style={s.dlg}>
          <Text accessibilityRole="header" style={[type.h3, { color: color.white, marginBottom: space.md }]}>Scan the VIN barcode</Text>
          <View style={s.view}>
            {perm?.granted ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: TYPES }} onBarcodeScanned={scanning ? onCode : undefined} accessibilityLabel="Camera view" /> : null}
            <View pointerEvents="none" style={s.frame} />
          </View>
          <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.white, marginVertical: space.md }]}>
            {camErr ?? 'Point the camera at the barcode in the driver\'s door frame or at the bottom of the windshield. It reads by itself.'}
          </Text>
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            <Button label="Take or choose a photo instead" onPress={() => void fromPhoto()} />
            <Button label="Close" variant="dark" onPress={() => setScanning(false)} testID={`${prefix}-scan-close`} />
          </Row>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  dlg: { flex: 1, backgroundColor: color.black, padding: space.lg },
  view: { flex: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: color.ink, justifyContent: 'center', alignItems: 'center' },
  frame: { width: '86%', height: 110, borderWidth: 2, borderColor: color.white, borderRadius: radius.md }
});
