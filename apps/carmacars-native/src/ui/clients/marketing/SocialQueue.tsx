// Mirrors web/src/features/social/SocialQueue.tsx
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { CarList } from '../common/car-filter';
import { Appear, Badge, Button, Field, H2, Notice, Row, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { CopyText } from './CopyText';
import { Disclosure, MsgNotice, Pick, useStaff, useStaffRead, usePhotoUrl, when as whenAt, type Msg } from './_ui';

// Release 36b (2220): the social post scheduler. Marketing staff queue a post for a time: the Facebook Page, Instagram or
// TikTok, a photo or a short video, the caption from a draft or typed. With Meta publishing connected Facebook and Instagram
// go out by themselves at their time; without it, and always for TikTok, the post is due here to copy, download and post by hand.
type Channel = 'facebook_page' | 'instagram' | 'tiktok';
type Post = { id: string; channel: Channel; media_kind: 'photo' | 'video' | 'none'; media_path: string | null; video_id: string | null; vehicle_id: string | null; car: string | null;
  caption: string; link: string | null; scheduled_at: string; status: 'queued' | 'due' | 'posting' | 'posted' | 'failed' | 'cancelled'; how: 'api' | 'hand' | null;
  post_url: string | null; error: string | null; by: string | null; log: Array<{ at: string; event: string; detail: string | null }> };
type Data = { meta: { connected: boolean; instagram: boolean; last_error: string | null }; posts: Post[];
  drafts: Array<{ id: string; day: string; kind: string; car: string | null; caption: string; link: string | null; photo: string | null }>;
  videos: Array<{ id: string; vehicle_id: string; car: string; mime: string; seconds: number; at: string }> };
const CH: Record<Channel, string> = { facebook_page: 'Facebook Page', instagram: 'Instagram', tiktok: 'TikTok' };
const ST: Record<Post['status'], string> = { queued: 'Scheduled', due: 'Due: post it now', posting: 'Being posted', posted: 'Posted', failed: 'Failed', cancelled: 'Cancelled' };
const when = (s: string) => whenAt(s, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const pad = (n: number) => String(n).padStart(2, '0');
const localNow = () => { const d = new Date(Date.now() + 60 * 60 * 1000); d.setMinutes(0, 0, 0); return { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:00` }; };
const TIKTOK_STEPS = ['Download the video below to your phone.', 'Open TikTok, tap +, choose the video from your camera roll.', 'Paste the caption (copy it below) and add 3 to 5 hashtags.',
  'Post it, open the post, tap Share > Copy link.', 'Press "Posted by hand" here and paste the link.'];

export const SocialQueue: ClientComp<{ admin?: boolean }> = ({ p, ctx }) => {
  const staff = useStaff();
  const url = usePhotoUrl();
  const { d, reload } = useStaffRead<Data>('social_queue');
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  const [posting, setPosting] = useState<{ id: string; url: string } | null>(null);
  const [form, setForm] = useState(() => ({ channel: 'instagram' as Channel, ...(() => { const n = localNow(); return { day: n.day, time: n.time }; })(), draft: '', caption: '', video: '', usePhoto: true }));
  if (!d) return null;
  const draft = d.drafts.find((x) => x.id === form.draft) ?? null;
  const at = () => new Date(`${form.day}T${form.time}:00`);
  const add = async () => {
    setPending(true);
    const r = await staff.doit('social_queue_add', { channel: form.channel, scheduled_at: at().toISOString(), draft: form.draft || undefined, caption: form.caption || undefined,
      video: form.video || undefined, photo: !form.video && form.usePhoto && draft?.photo ? draft.photo : undefined });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: `Scheduled for ${when(at().toISOString())}.` } : { ok: false, text: r.message });
    if (r.ok) { setForm((f) => ({ ...f, caption: '', draft: '', video: '' })); reload(); }
  };
  const act = async (id: string, action: 'cancel' | 'posted' | 'retry', u?: string) => {
    setPending(true);
    const r = await staff.doit('social_queue_act', { id, action, url: u });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: action === 'cancel' ? 'Cancelled.' : action === 'retry' ? 'Scheduled again.' : 'Recorded as posted.' } : { ok: false, text: r.message });
    if (r.ok) { setPosting(null); reload(); }
  };
  const open = d.posts.filter((x) => ['queued', 'due', 'posting', 'failed'].includes(x.status));
  const done = d.posts.filter((x) => !['queued', 'due', 'posting', 'failed'].includes(x.status));
  const media = (x: Post) => (x.media_path ? url(x.media_path) : null);
  const row = (x: Post) => (
    <Appear key={x.id}><View testID={`sq-${x.channel}`} style={{ borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md, marginTop: space.md, gap: space.xs }}>
      <Row style={{ flexWrap: 'wrap' }}>
        <Text style={type.label}>{CH[x.channel]}</Text><Small>{when(x.scheduled_at)}</Small>
        <Badge label={`${ST[x.status]}${x.how === 'api' ? ' through Meta' : x.how === 'hand' ? ' by hand' : ''}`} tone="muted" />
        {x.car ? <Small>{x.car}</Small> : null}<Small>{x.media_kind === 'none' ? 'text only' : x.media_kind}{x.by ? ` · by ${x.by}` : ''}</Small>
      </Row>
      {x.error ? <Notice tone="bad">{`Meta: ${x.error}`}</Notice> : null}
      {x.channel === 'tiktok' && x.status === 'due' ? <View testID="sq-tiktok-steps">{TIKTOK_STEPS.map((s, i) => <Small key={s}>{i + 1}. {s}</Small>)}</View> : null}
      {['due', 'failed', 'queued'].includes(x.status) ? <CopyText ctx={ctx} p={{ label: 'Caption', value: x.link && x.channel === 'facebook_page' ? `${x.caption}\n\n${x.link}` : x.caption, rows: Math.min(8, x.caption.split('\n').length + 2) }} /> : null}
      <Wrap>
        {media(x) ? <Button label={`Download the ${x.media_kind}`} variant="outline" onPress={() => void Linking.openURL(media(x)!)} testID="sq-download" /> : null}
        {['queued', 'due', 'failed'].includes(x.status) ? <Button label="Posted by hand" variant="outline" disabled={pending} onPress={() => setPosting({ id: x.id, url: '' })} testID="sq-posted" /> : null}
        {x.status === 'failed' ? <Button label="Try again" variant="outline" disabled={pending} onPress={() => void act(x.id, 'retry')} /> : null}
        {['queued', 'due', 'failed'].includes(x.status) ? <Button label="Cancel" variant="outline" disabled={pending} onPress={() => void act(x.id, 'cancel')} /> : null}
        {x.post_url ? <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(x.post_url!)} hitSlop={8}><Text style={[type.small, { color: color.red, textDecorationLine: 'underline' }]}>Open the post</Text></Pressable> : null}
      </Wrap>
      {posting?.id === x.id ? (
        <View>
          <Field label="The post's address (https://...), or leave empty" value={posting.url} onChangeText={(u) => setPosting({ id: x.id, url: u })} autoCapitalize="none" keyboardType="url" />
          <Row><Button label="Save" disabled={pending} onPress={() => void act(x.id, 'posted', posting.url.trim() || undefined)} /><Button label="Close" variant="outline" onPress={() => setPosting(null)} /></Row>
        </View>) : null}
      <Disclosure title="Log">{newestFirst(x.log, 'at').map((l, i) => <Small key={i}>{when(l.at)}: {l.event}{l.detail ? ` (${l.detail})` : ''}</Small>)}</Disclosure>
    </View></Appear>);
  return (
    <View testID="social-queue" style={{ gap: space.sm }}>
      <H2>Scheduled posts</H2>
      {d.meta.connected
        ? <View testID="sq-meta-on"><Small>Meta is connected: Facebook{d.meta.instagram ? ' and Instagram' : ''} posts go out by themselves at their time. TikTok is always posted by hand (its posting API needs TikTok&apos;s app review).</Small></View>
        : <View testID="sq-connect-meta"><Notice tone="info">
          <Text style={type.small}><Text style={type.label}>Connect Meta</Text> to post Facebook and Instagram by themselves: {p.admin ? <Text style={{ color: color.red, textDecorationLine: 'underline' }} onPress={() => ctx.open('/admin/settings/meta-publishing')}>Settings &gt; Meta publishing</Text> : 'ask an Admin (Settings > Meta publishing)'} Until then each post is due at its time to post by hand.</Text>
        </Notice></View>}
      {d.meta.last_error && d.meta.connected ? <Small>Meta&apos;s last refusal: {d.meta.last_error}</Small> : null}
      <View testID="sq-form" style={{ gap: space.xs, marginTop: space.sm }}>
        <Text style={type.label}>Schedule a post</Text>
        <Pick label="Where" value={form.channel} options={(Object.keys(CH) as Channel[]).map((c) => [c, CH[c]] as [Channel, string])} onChange={(c) => setForm({ ...form, channel: c })} testID="sq-channel" />
        <Row><WhenField label="When" mode="date" value={form.day} onChange={(x) => setForm({ ...form, day: x })} testID="sq-when" /><WhenField label="Time" mode="time" value={form.time} onChange={(x) => setForm({ ...form, time: x })} /></Row>
        <Pick label="Caption from a draft" value={form.draft} testID="sq-draft" onChange={(x) => setForm({ ...form, draft: x })}
          options={[['', 'None (write it below)'], ...d.drafts.map((x) => [x.id, `${x.day} · ${x.kind.replace(/_/g, ' ')}${x.car ? ` · ${x.car}` : ''}`] as [string, string])]} />
        <Pick label="Video" value={form.video} testID="sq-video" onChange={(x) => setForm({ ...form, video: x })}
          options={[['', 'None'], ...d.videos.map((v) => [v.id, `${v.car} · ${v.seconds} s · ${v.mime === 'video/mp4' ? 'MP4' : 'WebM'}`] as [string, string])]} />
        {draft?.photo && !form.video ? <Pick label="" value={form.usePhoto ? 'y' : 'n'} options={[['y', 'Use the draft\'s photo'], ['n', 'No photo']]} onChange={(x) => setForm({ ...form, usePhoto: x === 'y' })} /> : null}
        <Field label={`Caption ${draft ? '(empty: the draft\'s caption)' : ''}`.trim()} multiline numberOfLines={3} maxLength={2200} value={form.caption} onChangeText={(x) => setForm({ ...form, caption: x })} placeholder={draft?.caption ?? ''} testID="sq-caption" />
        <Small>Instagram needs a photo or an MP4 video; TikTok a video (make one with &ldquo;Make a short video&rdquo; on the listing or in the Marketplace kit).</Small>
        <View style={{ alignItems: 'flex-start' }}><Button label="Schedule" busy={pending} onPress={() => void add()} testID="sq-add" /></View>
      </View>
      <MsgNotice m={msg} />
      {open.length === 0 ? <Small>Nothing scheduled.</Small> : <View testID="sq-open"><CarList rows={open}>{row}</CarList></View>}
      {done.length > 0 ? <Disclosure title={`Posted and cancelled, last two weeks (${done.length})`}><CarList rows={done}>{row}</CarList></Disclosure> : null}
    </View>
  );
};
