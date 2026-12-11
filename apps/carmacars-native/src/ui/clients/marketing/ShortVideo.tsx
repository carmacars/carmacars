// Mirrors web/src/features/social/ShortVideo.tsx
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useAct } from '../act';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, H3, Row, Small } from '@/ui/kit';
import { MsgNotice, Muted, useStaff, useStaffRead, usePhotoUrl, when, type Msg } from './_ui';

// Release 36b (2210): "Make a short video" for a car: a 9:16 slideshow of its real approved photos with the price, the call
// to action and the brand. The website draws and records it in the browser; a phone has no video encoder installed, so the
// app lists, plays by link, uploads a filmed clip and removes videos. Filmed clips are the only video a reel may use (REQ-615).
type Video = { id: string; path: string; mime: string; seconds: number; bytes: number; at: string; kind?: 'slideshow' | 'filmed' };
type Kit = { vehicle: string; photos: string[]; videos: Video[]; brand: string; cta: string | null; seconds_per_photo: number | string };
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
const MAX_BYTES = 14 * 1024 * 1024;
const videoSeconds = (count: number, per: number) => Math.round(count * per * 10) / 10;

export const ShortVideo: ClientComp<{ vehicle: string }> = ({ p }) => {
  const act = useAct();
  const staff = useStaff();
  const url = usePhotoUrl();
  const { d: kit, setD, reload } = useStaffRead<Kit>('social_video_kit', { vehicle: p.vehicle });
  const [state, setState] = useState<{ busy: boolean; msg: Msg }>({ busy: false, msg: null });
  if (!kit) return null;
  const make = () => setState({ busy: false, msg: { ok: false, text: 'This phone cannot record the slideshow yet: make it on the website, then it shows here.' } });
  const upload = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { setState({ busy: false, msg: { ok: false, text: 'CarmaCars cannot use your videos. Allow it in the phone\'s Settings, then try again.' } }); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    setState({ busy: true, msg: { ok: true, text: 'Uploading the clip…' } });
    try {
      if ((a.fileSize ?? 0) > MAX_BYTES) throw new Error(`The clip is ${mb(a.fileSize ?? 0)}: it must be under 14 MB.`);
      const seconds = Math.round(((a.duration ?? 0) / 1000) * 10) / 10;
      if (!(seconds >= 3 && seconds <= 90)) throw new Error('A clip is 3 to 90 seconds long.');
      const blob = await (await fetch(a.uri)).blob();
      const b64 = await new Promise<string>((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1] ?? ''); f.onerror = () => rej(new Error('The file is not a video this phone can read.')); f.readAsDataURL(blob); });
      const j = await act('fn', 'marketing.uploadSocialVideo', { vehicle: p.vehicle, seconds, kind: 'filmed', file: { b64, name: a.fileName ?? 'clip.mp4', type: a.mimeType ?? 'video/mp4' } });
      if (!j.ok) throw new Error(j.message || 'The clip was not saved.');
      setState({ busy: false, msg: { ok: true, text: `Filmed clip saved (${seconds} s). A reel can use it now.` } }); reload();
    } catch (e) { setState({ busy: false, msg: { ok: false, text: e instanceof Error ? e.message : 'The clip could not be saved.' } }); }
  };
  const remove = (id: string) => { void staff.doit<Kit>('social_video_remove', { id }).then((r) => { if (r.ok) setD(r.data); else setState((s) => ({ ...s, msg: { ok: false, text: r.message } })); }); };
  const per = Number(kit.seconds_per_photo) || 2.5;
  return (
    <View testID="short-video" style={{ gap: space.sm }}>
      <H3>Short video</H3>
      <Muted>A 9:16 video for Reels, TikTok and Stories from this car&apos;s {kit.photos.length} approved photo{kit.photos.length === 1 ? '' : 's'}: a slow zoom on each, {kit.brand} at the top, {kit.cta ? `“${kit.cta}”` : 'the call to action'} at the bottom. Made in this browser, free.</Muted>
      {kit.photos.length < 2 ? <Small>Approve at least two photos of the car first.</Small> : (
        <Row><Button label="Make a short video" disabled={state.busy} onPress={make} testID="short-video-make" /><Small>About {videoSeconds(kit.photos.length, per)} seconds.</Small></Row>)}
      <View style={{ alignItems: 'flex-start' }}><Button label="Upload a filmed clip (a reel needs real footage)" variant="outline" disabled={state.busy} onPress={() => void upload()} testID="short-video-upload" /></View>
      <MsgNotice m={state.msg} />
      {kit.videos.length > 0 ? <View testID="short-video-list" style={{ gap: space.md }}>{kit.videos.map((v) => (
        <View key={v.id} style={{ gap: space.xs }}>
          <Text style={type.small}>{when(v.at)} · {v.seconds} s · {mb(v.bytes)} · {v.mime === 'video/mp4' ? 'MP4' : 'WebM'} · {v.kind === 'filmed' ? 'Filmed (can be a reel)' : 'Slideshow (not a reel)'}</Text>
          <Row>
            <Button label="Download" variant="outline" onPress={() => void Linking.openURL(url(v.path))} testID="short-video-download" />
            <Button label="Remove" variant="outline" onPress={() => remove(v.id)} />
          </Row>
        </View>))}</View> : null}
    </View>
  );
};
