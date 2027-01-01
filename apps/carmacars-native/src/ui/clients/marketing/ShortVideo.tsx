// Mirrors web/src/features/social/ShortVideo.tsx
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Platform } from 'react-native';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, H3, Row, Small } from '@/ui/kit';
import { FIT, FIT_TEXT, MsgNotice, Muted, shareFile, useSend, useStaff, useStaffRead, usePhotoUrl, when, type Msg } from './_ui';
import { loadSkImage, videoDrawer, videoPlan } from './_social';
import { BITRATE, FPS, MAX_BYTES, VIDEO_H, VIDEO_W, videoSeconds, type VideoKit } from '../../../../../../web/src/features/social/video.ts';

// Release 36b (2210): "Make a short video" for a car: a 9:16 slideshow of its real approved photos with the price, the call
// to action and the brand. The website draws and records it in the browser; the app draws each frame with Skia from the same
// maths (web/src/features/social/video.ts) and records the MP4 on the phone. Filmed clips are the only video a reel may use (REQ-615).
/** The recorder, asked for when a video is made: it starts itself as it is read, and where it cannot (an Android phone, Dec 25)
 *  every page that lists this part did not open. */
const recorder = () => {
  try { return require('@azzapp/react-native-skia-video') as typeof import('@azzapp/react-native-skia-video'); }
  catch { throw new Error('This phone cannot record video. Make it on the website.'); }
};
type Video = { id: string; path: string; mime: string; seconds: number; bytes: number; at: string; kind?: 'slideshow' | 'filmed' };
type Kit = VideoKit & { vehicle: string; photos: string[]; videos: Video[] };
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

function Clip({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (x) => { x.muted = true; });
  return <VideoView player={player} nativeControls contentFit="contain" style={{ width: 108, height: 192, backgroundColor: color.black, borderRadius: radius.sm }} />;
}

export const ShortVideo: ClientComp<{ vehicle: string }> = ({ p }) => {
  const send = useSend();
  const staff = useStaff();
  const url = usePhotoUrl();
  const { d: kit, setD, reload } = useStaffRead<Kit>('social_video_kit', { vehicle: p.vehicle });
  const [state, setState] = useState<{ busy: boolean; progress: number; msg: Msg }>({ busy: false, progress: 0, msg: null });
  if (!kit) return null;
  const per = Number(kit.seconds_per_photo) || 2.5;
  /** Draws every frame with Skia and records the MP4 on the phone (the website records the canvas with MediaRecorder). */
  const make = async () => {
    setState({ busy: true, progress: 0, msg: { ok: true, text: 'Recording: keep the app open and in front until it is done.' } });
    try {
      const { exportVideoComposition, getValidEncoderConfigurations } = recorder();
      const images = await Promise.all(kit.photos.map((x) => loadSkImage(url(x))));
      const sizes = images.map((i) => ({ w: i.width(), h: i.height() }));
      const seconds = videoSeconds(images.length, per);
      // Android: the closest size, rate and bit rate its encoders take, as the website asks the browser which type it records
      const cfg = Platform.OS === 'android' ? getValidEncoderConfigurations(VIDEO_W, VIDEO_H, FPS, BITRATE)?.[0] : null;
      if (Platform.OS === 'android' && !cfg) throw new Error('This phone cannot record video.');
      const fps = cfg?.frameRate ?? FPS;
      const out = new File(Paths.cache, `video-${Date.now()}.mp4`);
      await exportVideoComposition({
        videoComposition: { duration: seconds, items: [] },
        drawFrame: videoDrawer(images, videoPlan(sizes, per, seconds, fps), kit, fps),
        outPath: out.uri.replace(/^file:\/\//, ''),
        width: cfg?.width ?? VIDEO_W, height: cfg?.height ?? VIDEO_H, frameRate: fps, bitRate: cfg?.bitRate ?? BITRATE, encoderName: cfg?.encoderName ?? null,
        onProgress: ({ framesCompleted, nbFrames }) => setState((s) => ({ ...s, progress: Math.min(1, framesCompleted / nbFrames) }))
      });
      if (out.size > MAX_BYTES) throw new Error(`The video is ${mb(out.size)}: lower Program settings' photos a video and try again.`);
      const j = await send('marketing.uploadSocialVideo', { vehicle: p.vehicle, seconds }, { file: { uri: out.uri, name: 'video.mp4', type: 'video/mp4' } });
      if (!j.ok) throw new Error(j.message || 'The video was not saved.');
      setState({ busy: false, progress: 1, msg: { ok: true, text: `Saved (${seconds} s, ${mb(out.size)}). Download it below or schedule it in Social posts.` } }); reload();
    } catch (e) { setState({ busy: false, progress: 0, msg: { ok: false, text: e instanceof Error ? e.message : 'The video could not be made.' } }); }
  };
  /** Real footage filmed by staff: the only video a reel may use (REQ-615). Its length is read from the file itself. */
  const upload = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { setState({ busy: false, progress: 0, msg: { ok: false, text: 'CarmaCars cannot use your videos. Allow it in the phone\'s Settings, then try again.' } }); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    setState({ busy: true, progress: 0, msg: { ok: true, text: 'Uploading the clip…' } });
    try {
      if ((a.fileSize ?? 0) > MAX_BYTES) throw new Error(`The clip is ${mb(a.fileSize ?? 0)}: it must be under 14 MB.`);
      const seconds = Math.round(((a.duration ?? 0) / 1000) * 10) / 10;
      if (!(seconds >= 3 && seconds <= 90)) throw new Error('A clip is 3 to 90 seconds long.');
      const j = await send('marketing.uploadSocialVideo', { vehicle: p.vehicle, seconds, kind: 'filmed' }, { file: { uri: a.uri, name: a.fileName ?? 'clip.mp4', type: a.mimeType ?? 'video/mp4' } });
      if (!j.ok) throw new Error(j.message || 'The clip was not saved.');
      setState({ busy: false, progress: 1, msg: { ok: true, text: `Filmed clip saved (${seconds} s). A reel can use it now.` } }); reload();
    } catch (e) { setState({ busy: false, progress: 0, msg: { ok: false, text: e instanceof Error ? e.message : 'The clip could not be saved.' } }); }
  };
  const download = async (v: Video) => {
    try {
      const f = await File.downloadFileAsync(url(v.path), new File(Paths.cache, `carmacars-${p.vehicle.slice(0, 8)}-${v.id.slice(0, 8)}.${v.path.split('.').pop() ?? 'mp4'}`), { idempotent: true });
      await shareFile(f.uri, v.mime);
    } catch { setState((s) => ({ ...s, msg: { ok: false, text: 'The video could not be downloaded.' } })); }
  };
  const remove = (id: string) => { void staff.doit<Kit>('social_video_remove', { id }).then((r) => { if (r.ok) setD(r.data); else setState((s) => ({ ...s, msg: { ok: false, text: r.message } })); }); };
  return (
    <View testID="short-video" style={{ gap: space.sm }}>
      <H3>Short video</H3>
      <Muted>A 9:16 video for Reels, TikTok and Stories from this car&apos;s {kit.photos.length} approved photo{kit.photos.length === 1 ? '' : 's'}: a slow zoom on each, {kit.brand} at the top, {kit.cta ? `“${kit.cta}”` : 'the call to action'} at the bottom. Made on this phone, free.</Muted>
      {kit.photos.length < 2 ? <Small>Approve at least two photos of the car first.</Small> : (
        <Row><Button label={state.busy && state.progress > 0 ? `Recording… ${Math.round(state.progress * 100)}%` : 'Make a short video'} disabled={state.busy} onPress={() => void make()} testID="short-video-make" /><Small>About {videoSeconds(kit.photos.length, per)} seconds.</Small></Row>)}
      <View style={{ alignItems: 'flex-start' }}><Button label="Upload a filmed clip (a reel needs real footage)" variant="outline" style={FIT} textStyle={FIT_TEXT} disabled={state.busy} onPress={() => void upload()} testID="short-video-upload" /></View>
      <MsgNotice m={state.msg} />
      {kit.videos.length > 0 ? <View testID="short-video-list" style={{ gap: space.md }}>{newestFirst(kit.videos, 'at').map((v) => (
        <View key={v.id} style={{ gap: space.xs }}>
          <Clip uri={url(v.path)} />
          <Text style={type.small}>{when(v.at)} · {v.seconds} s · {mb(v.bytes)} · {v.mime === 'video/mp4' ? 'MP4' : 'WebM'} · {v.kind === 'filmed' ? 'Filmed (can be a reel)' : 'Slideshow (not a reel)'}</Text>
          <Row>
            <Button label="Download" variant="outline" onPress={() => void download(v)} testID="short-video-download" />
            <Button label="Remove" variant="outline" onPress={() => remove(v.id)} />
          </Row>
        </View>))}</View> : null}
    </View>
  );
};
