// Mirrors web/src/features/social/SocialPictures.tsx
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useAct } from '../act';
import { radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, H3, Small, Wrap } from '@/ui/kit';
import { MsgNotice, Muted, Pick, fileOf, pickPhoto, useStaff, useStaffRead, usePhotoUrl, type Msg } from './_ui';

// Social rethink (5780, REQ-615): "Social pictures" for a car: the feed (4:5) and story (9:16) pictures designed for social
// media from one of its real approved photos. The website draws them on a canvas; a phone has none installed, so the app
// lists, saves a picture made in Gemini, downloads and removes them.
type ImageFormat = 'feed' | 'story';
type Img = { id: string; path: string; format: ImageFormat; bytes: number; at: string };
type Kit = { vehicle: string; photos: string[]; images: Img[]; brand: string; budget?: { spent_microusd: number; budget_microusd: number; over: boolean } };
const WORDS: Record<ImageFormat, string> = { feed: 'Feed picture (4:5)', story: 'Story picture (9:16)' };
const bigEnough = (w: number) => w >= 1080 * 0.7;

export const SocialPictures: ClientComp<{ vehicle: string }> = ({ p }) => {
  const act = useAct();
  const staff = useStaff();
  const url = usePhotoUrl();
  const { d: kit, setD, reload } = useStaffRead<Kit>('social_video_kit', { vehicle: p.vehicle });
  const [photo, setPhoto] = useState('0');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  if (!kit) return null;
  const make = () => setMsg({ ok: false, text: 'This phone cannot draw the picture yet: make it on the website, then it shows here.' });
  /** An image made in Gemini from this car's real photos: accepted only in the feed or story shape. */
  const paste = async () => {
    const f = await pickPhoto();
    if (!f) return;
    if ('problem' in f) { setMsg({ ok: false, text: f.problem }); return; }
    setBusy(true); setMsg(null);
    try {
      const ratio = f.width / f.height;
      const fmt: ImageFormat | null = Math.abs(ratio - 4 / 5) < 0.02 ? 'feed' : Math.abs(ratio - 9 / 16) < 0.02 ? 'story' : null;
      if (!fmt) throw new Error('Ask Gemini for 4:5 (feed) or 9:16 (story): this picture has another shape.');
      if (!bigEnough(f.width)) throw new Error('This picture is too small: at least 760 pixels wide.');
      const r = await act('fn', 'marketing.uploadSocialImage', { vehicle: p.vehicle, format: fmt, file: fileOf(f) });
      if (!r.ok) throw new Error(r.message || 'The picture was not saved.');
      setMsg({ ok: true, text: `${WORDS[fmt]} saved from Gemini.` }); reload();
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'The picture could not be saved.' }); }
    finally { setBusy(false); }
  };
  const remove = (id: string) => { void staff.doit<Kit>('social_image_remove', { id }).then((r) => { if (r.ok) setD(r.data); else setMsg({ ok: false, text: r.message }); }); };
  return (
    <View testID="social-pictures" style={{ gap: space.sm }}>
      <H3>Social pictures</H3>
      <Muted>Pictures made for social media from one of this car&apos;s real approved photos: the right shape for the feed or a story, {kit.brand} at the top, the car and the call to action at the bottom. Posts use only these, never the website photos.</Muted>
      {kit.photos.length === 0 ? <Small>Approve a photo of the car first.</Small> : (
        <View>
          <Pick label="Photo" value={photo} options={kit.photos.map((_, i) => [String(i), i === 0 ? 'Cover photo' : `Photo ${i + 1}`] as [string, string])} onChange={setPhoto} testID="social-picture-photo" />
          <Wrap>
            <Button label={busy ? 'Making…' : 'Make feed picture'} disabled={busy} onPress={make} testID="social-picture-feed" />
            <Button label="Make story picture" disabled={busy} onPress={make} testID="social-picture-story" />
          </Wrap>
        </View>)}
      <View style={{ alignItems: 'flex-start' }}><Button label="Add a picture made in Gemini (4:5 or 9:16, from the car's real photos)" variant="outline" disabled={busy} onPress={() => void paste()} testID="social-picture-paste" /></View>
      {kit.budget ? <View testID="social-ai-budget"><Small>AI spend this month: ${(kit.budget.spent_microusd / 1e6).toFixed(2)} of ${(kit.budget.budget_microusd / 1e6).toFixed(0)}{kit.budget.over ? '. The budget is used up: no paid AI runs until next month.' : '.'}</Small></View> : null}
      <MsgNotice m={msg} />
      {kit.images.length > 0 ? <View testID="social-picture-list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'flex-start' }}>{kit.images.map((i) => (
        <View key={i.id} style={{ width: 120, gap: 4 }}>
          <Image source={{ uri: url(i.path) }} accessibilityLabel={WORDS[i.format]} style={{ width: 120, height: i.format === 'feed' ? 150 : 213, borderRadius: radius.sm }} contentFit="cover" />
          <Text style={type.small}>{WORDS[i.format]}</Text>
          <Button label="Download" variant="outline" onPress={() => void Linking.openURL(url(i.path))} />
          <Button label="Remove" variant="outline" onPress={() => remove(i.id)} />
        </View>))}</View> : null}
    </View>
  );
};
