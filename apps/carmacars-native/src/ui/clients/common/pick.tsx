import { useState } from 'react';
import { Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { color, space, type } from '@/theme';
import { Button, Row, Small } from '@/ui/kit';

// REQ-844: one way for every portal counterpart to take a photo or a picture of a document from the phone and send it
// through portal.act as { name, type, b64 } (the server makes it the File the website's form sends: portal/form.ts).
// Photos only: the app has no document picker, so a PDF is sent from the website.

/** A photo from the phone, as the website sends it: a JPEG no larger than `maxEdge` on its long side, in base64. */
export type Picked = { name: string; type: string; b64: string; width: number; height: number; uri: string };
export async function pickPhotos(o: { camera?: boolean; many?: boolean; limit?: number; maxEdge?: number; quality?: number; name?: string } = {}): Promise<{ ok: true; files: Picked[] } | { ok: false; text: string | null }> {
  try {
    const perm = o.camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { ok: false, text: o.camera ? 'CarmaCars cannot use the camera. Allow it in the phone\'s Settings, then try again.' : 'CarmaCars cannot open your photos. Allow it in the phone\'s Settings, then try again.' };
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false, allowsMultipleSelection: !!o.many && !o.camera, selectionLimit: o.limit ?? 0 };
    const r = o.camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled || !r.assets.length) return { ok: false, text: null };
    const edge = o.maxEdge ?? 2000;
    const files: Picked[] = [];
    for (const [i, a] of r.assets.entries()) {
      const ctx = ImageManipulator.manipulate(a.uri);
      if (Math.max(a.width, a.height) > edge) ctx.resize(a.width >= a.height ? { width: edge } : { height: edge });
      const out = await (await ctx.renderAsync()).saveAsync({ compress: o.quality ?? 0.82, format: SaveFormat.JPEG, base64: true });
      files.push({ name: `${o.name ?? 'photo'}${r.assets.length > 1 ? `-${i + 1}` : ''}.jpg`, type: 'image/jpeg', b64: out.base64 ?? '', width: out.width, height: out.height, uri: out.uri });
    }
    return { ok: true, files };
  } catch { return { ok: false, text: 'The photo could not be read. Try again.' }; }
}
/** What the server takes of a picked photo. */
export const wire = (f: Picked) => ({ name: f.name, type: f.type, b64: f.b64 });


/** A file field of a website form (input type=file), as a photo taken or chosen on the phone. */
export function FilePick({ label, hint, value, onChange, error, name = 'photo', testID }: { label: string; hint?: string; value: Picked | null; onChange: (f: Picked | null) => void; error?: string | null; name?: string; testID?: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const take = async (camera: boolean) => { const r = await pickPhotos({ camera, name }); if (r.ok) { setMsg(null); onChange(r.files[0] ?? null); } else if (r.text) setMsg(r.text); };
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      {hint ? <Small style={{ marginBottom: space.xs }}>{hint}</Small> : null}
      {value ? <Row style={{ marginBottom: space.xs }}><Small style={{ flex: 1, color: color.ink }} >{value.name}</Small><Button label="Remove" variant="outline" onPress={() => onChange(null)} style={{ marginBottom: 0 }} /></Row> : null}
      <Row><Button label="Take a photo" variant="outline" onPress={() => void take(true)} style={{ flex: 1 }} /><Button label="Choose a photo" variant="outline" onPress={() => void take(false)} style={{ flex: 1 }} /></Row>
      {error || msg ? <Small style={{ color: color.red }}>{error ?? msg}</Small> : null}
    </View>
  );
}
