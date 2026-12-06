import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { photoUrl } from '@/lib/photo';
import { siteUrl } from '@/lib/site';
import { withUtm } from '@/features/ads/channels';
import { addDays, captionFor, draftCampaign, mondayOf, weekPlan, type Facts, type SocialChannel } from '@/features/ads/social';
import { postInsights, publishFacebook, publishFacebookPhotos, publishFacebookVideo, publishInstagram, publishInstagramCarousel, publishInstagramReel, publishInstagramStory, type MetaConfig } from '@/integrations/meta';
import { monthPlan, type Learned, type Plan } from '@/features/social/calendar';

// The ads job (migration 0167), from the Worker's cron tick when public.server_jobs_due says "ads" (every 6 hours, or an
// approved post due while Meta publishing is on). The database checks every live ad against its car's rates first (a
// task per ad that no longer matches); then the week's Facebook Page and Instagram drafts are written for this week and the
// next (a day already drafted is left alone); then, only when an Admin has switched Meta publishing on with a token, the
// approved posts that are due go out and each result is recorded. No token is ever logged.
const SR = { role: 'service_role' as const };
export interface SocialRow { id: string; slot_date: string; kind: string; channels: SocialChannel[]; caption: string; link: string | null; photos: string[]; car_code: string | null; posted: Record<string, unknown> }
interface JobData {
  ads_to_update: number; drafts_enabled: boolean; facts: Facts;
  meta: { usable: boolean; page_id: string | null; ig_user_id: string | null; graph_version: string; token: string | null };
  due: SocialRow[];
  /** r48 (3263): the content calendar: the months to write, its plan, what the results taught, the posts whose results to read back */
  calendar?: { enabled: boolean; months: string[]; plan: Plan; learned: Learned; recent: string[];
    stats_due: Array<{ id: string; channel: 'facebook_page' | 'instagram'; post_id: string; media_kind: string }> };
}

/** A photo path as a public address (Meta fetches it). */
export const publicPhoto = (p: string) => { const u = photoUrl(p); return /^https?:\/\//.test(u) ? u : `${siteUrl()}${u.startsWith('/') ? '' : '/'}${u}`; };

export async function publishDraft(cfg: MetaConfig, d: SocialRow, f: typeof fetch = fetch): Promise<Array<{ channel: SocialChannel; ok: boolean; post_id?: string; url?: string | null; error?: string }>> {
  const out: Array<{ channel: SocialChannel; ok: boolean; post_id?: string; url?: string | null; error?: string }> = [];
  const image = d.photos[0] ? publicPhoto(d.photos[0]) : null;
  for (const ch of d.channels) {
    if (d.posted?.[ch]) continue;
    const tracked = d.link ? withUtm(d.link, ch, 'social', draftCampaign(d)) : null;
    const text = captionFor(d.caption, ch, d.link, tracked);
    try {
      const r = ch === 'instagram' ? await publishInstagram(cfg, { caption: text, imageUrl: image }, f) : await publishFacebook(cfg, { message: text, link: tracked, imageUrl: image }, f);
      out.push({ channel: ch, ok: true, post_id: r.postId, url: r.url });
    } catch (e) {
      out.push({ channel: ch, ok: false, error: e instanceof Error ? e.message : 'Meta refused the post' });
    }
  }
  return out;
}

/** r36b (2220): one scheduled post of the queue (the Facebook Page or Instagram; TikTok is never posted here). */
export interface QueuedPost { id: string; channel: 'facebook_page' | 'instagram'; media_kind: 'photo' | 'video' | 'none'; media_path: string | null; caption: string; link: string | null;
  kind?: string | null; format?: string | null; extra_paths?: string[] }
export async function publishQueued(cfg: MetaConfig, q: QueuedPost, f: typeof fetch = fetch): Promise<{ ok: boolean; post_id?: string; url?: string | null; error?: string }> {
  const media = q.media_path ? publicPhoto(q.media_path) : null;
  const tracked = q.link ? withUtm(q.link, q.channel, 'social', draftCampaign({ kind: q.kind ?? 'scheduled' })) : null;
  const text = captionFor(q.caption, q.channel, q.link, tracked);
  try {
    const extras = (q.extra_paths ?? []).map(publicPhoto);
    const r = q.format === 'story' && q.channel === 'instagram' ? await publishInstagramStory(cfg, q.media_kind === 'video' ? { videoUrl: media } : { imageUrl: media }, f)
      : q.format === 'carousel' && extras.length && media ? (q.channel === 'instagram' ? await publishInstagramCarousel(cfg, { caption: text, imageUrls: [media, ...extras] }, f) : await publishFacebookPhotos(cfg, { message: text, imageUrls: [media, ...extras] }, f))
      : q.media_kind === 'video' && media
      ? (q.channel === 'instagram' ? await publishInstagramReel(cfg, { caption: text, videoUrl: media }, f) : await publishFacebookVideo(cfg, { description: text, videoUrl: media }, f))
      : q.channel === 'instagram' ? await publishInstagram(cfg, { caption: text, imageUrl: media }, f)
      : await publishFacebook(cfg, { message: text, link: tracked, imageUrl: media }, f);
    return { ok: true, post_id: r.postId, url: r.url };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Meta refused the post' };
  }
}

export async function runAdsJob(f: typeof fetch = fetch): Promise<Record<string, number>> {
  const r = (await rpc('server_ads_job', {}, SR)) as unknown as JobData;
  let added = 0, published = 0, failed = 0, calendar = 0, stats = 0;
  // r48 (3263): the month's content calendar (this month until it is written, the next from the generate day). Every
  // post is stored as a draft: nothing is published until a person approves it on the calendar.
  if (r.calendar?.enabled && r.facts) {
    for (const month of r.calendar.months ?? []) {
      const cal = monthPlan(r.facts, month, r.calendar.plan, r.calendar.learned, { recent: r.calendar.recent });
      if (cal.posts.length) calendar += Number(await rpc('server_social_calendar_put' as never, { p: cal as unknown as Json } as never, SR).catch(() => 0)) || 0;
    }
  }
  if (r.drafts_enabled && r.facts) {
    const mon = mondayOf(r.facts.today);
    for (const w of [mon, addDays(mon, 7)]) {
      const drafts = weekPlan(r.facts, w);
      if (drafts.length) added += Number(await rpc('server_social_drafts_put', { p: { drafts } as unknown as Json }, SR)) || 0;
    }
  }
  if (r.meta?.usable && r.meta.token && r.meta.page_id) {
    const cfg: MetaConfig = { pageId: r.meta.page_id, igUserId: r.meta.ig_user_id, token: r.meta.token, version: r.meta.graph_version };
    for (const d of r.due ?? []) {
      for (const x of await publishDraft(cfg, d, f)) {
        if (x.ok) published++; else failed++;
        await rpc('server_social_published', { p: { id: d.id, ...x } as unknown as Json }, SR);
      }
    }
    // r36b (2220): the scheduled posts whose time has come (marked due by the pg_cron job, claimed here one Worker at a time)
    const queued = ((await rpc('server_social_queue_claim', {}, SR).catch(() => [])) as unknown as QueuedPost[]) ?? [];
    for (const q of queued) {
      const x = await publishQueued(cfg, q, f);
      if (x.ok) published++; else failed++;
      await rpc('server_social_queue_result', { p: { id: q.id, ...x } as unknown as Json }, SR);
    }
    // r48 (3263): the results of the posts Meta published, read back (once a day each, for 35 days) for the next calendar
    for (const p of r.calendar?.stats_due ?? []) {
      try {
        const x = await postInsights(cfg, { channel: p.channel, postId: p.post_id, video: p.media_kind === 'video' }, f);
        await rpc('server_social_stats_put' as never, { p: { id: p.id, ...x } as unknown as Json } as never, SR);
        stats++;
      } catch { /* a post Meta no longer has, or a token without insights: tried again tomorrow */ }
    }
  }
  return { ads_to_update: r.ads_to_update ?? 0, drafts_added: added, published, failed, calendar_added: calendar, stats_read: stats };
}
