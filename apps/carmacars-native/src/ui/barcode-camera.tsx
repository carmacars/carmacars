import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { CameraView, type BarcodeType } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import { color, radius, space, type } from '@/theme';
import { Button, Row } from '@/ui/kit';

/** The live barcode reader of the app, full screen: the VIN of a car (vin-scan.tsx) and the back of a licence
 *  (licence-scan.tsx). The code is read on the phone; nothing is sent. `onCode` answers true when it was the right one. */
export function BarcodeCamera({ open, on, title, help, problem, types, tall = false, onCode, onClose, prefix, children }: {
  open: boolean; /** the camera is allowed */ on: boolean; title: string; help: string; problem?: string | null; types: BarcodeType[]; tall?: boolean;
  onCode: (data: string) => boolean; onClose: () => void; prefix: string; children?: ReactNode;
}) {
  const got = useRef(false);
  useEffect(() => { if (open) got.current = false; }, [open]);
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={s.dlg}>
        <Text accessibilityRole="header" style={[type.h3, { color: color.white, marginBottom: space.md }]}>{title}</Text>
        <View style={s.view}>
          {on ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: types }} accessibilityLabel="Camera view"
            onBarcodeScanned={open ? ({ data }) => { if (!got.current) got.current = onCode(data); } : undefined} /> : null}
          <View pointerEvents="none" style={[s.frame, tall && { height: 190 }]} />
        </View>
        <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.white, marginVertical: space.md }]}>{problem ?? help}</Text>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {children}
          <Button label="Close" variant="dark" onPress={onClose} testID={`${prefix}-scan-close`} />
        </Row>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  dlg: { flex: 1, backgroundColor: color.black, padding: space.lg },
  view: { flex: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: color.ink, justifyContent: 'center', alignItems: 'center' },
  frame: { width: '86%', height: 110, borderWidth: 2, borderColor: color.white, borderRadius: radius.md }
});
