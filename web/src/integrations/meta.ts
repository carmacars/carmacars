// Publishing to the CarmaCars Facebook Page and Instagram professional account through Meta's Graph API (migration 0167).
// Off until an Admin enters the Page id, the Instagram account id and a Page access token in Admin > Settings > Meta
// publishing (the token is kept in Supabase Vault). Nothing here runs before that: the ads job asks the database first and
// gets no token while it is off. Facebook: a photo post (/{page}/photos) or a link post (/{page}/feed). Instagram: a media
// container (/{ig}/media with a public image address) then /{ig}/media_publish, then the permalink. One photo per post (the
// first of the draft); a carousel is posted by hand. Relative imports only: the unit tests run it in Node with a fake fetch.

export interface MetaConfig { pageId: string; igUserId: string | null; token: string; version: string }
export interface Published { postId: string; url: string | null }

const GRAPH = 'https://graph.facebook.com';

async function call(f: typeof fetch, cfg: MetaConfig, path: string, params: Record<string, string>, method: 'POST' | 'GET' = 'POST'): Promise<Record<string, unknown>> {
  const body = new URLSearchParams({ ...params, access_token: cfg.token });
  const url = `${GRAPH}/${cfg.version}/${path}`;
  const r = await f(method === 'GET' ? `${url}?${body}` : url, method === 'GET'
    ? { method, signal: AbortSignal.timeout(20_000) }
    : { method, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(20_000) });
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string; code?: number } };
  if (!r.ok || d.error) throw new Error(`Meta: ${d.error?.message ?? `HTTP ${r.status}`}`.slice(0, 300));
  return d;
}

/** A post on the Facebook Page: with a photo when there is one, else the text and the link. */
export async function publishFacebook(cfg: MetaConfig, p: { message: string; link: string | null; imageUrl: string | null }, f: typeof fetch = fetch): Promise<Published> {
  if (p.imageUrl) {
    const d = await call(f, cfg, `${cfg.pageId}/photos`, { url: p.imageUrl, caption: p.message, published: 'true' });
    const id = String(d.post_id ?? d.id ?? '');
    return { postId: id, url: id ? `https://www.facebook.com/${id}` : null };
  }
  const d = await call(f, cfg, `${cfg.pageId}/feed`, { message: p.message, ...(p.link ? { link: p.link } : {}) });
  const id = String(d.id ?? '');
  return { postId: id, url: id ? `https://www.facebook.com/${id}` : null };
}

/** A post on Instagram: Instagram needs a photo at a public address. */
export async function publishInstagram(cfg: MetaConfig, p: { caption: string; imageUrl: string | null }, f: typeof fetch = fetch): Promise<Published> {
  if (!cfg.igUserId) throw new Error('Instagram: no Instagram account id is set in Meta publishing');
  if (!p.imageUrl) throw new Error('Instagram: a post needs a photo; add one to the draft or post it by hand');
  const c = await call(f, cfg, `${cfg.igUserId}/media`, { image_url: p.imageUrl, caption: p.caption });
  const done = await call(f, cfg, `${cfg.igUserId}/media_publish`, { creation_id: String(c.id ?? '') });
  const id = String(done.id ?? '');
  let url: string | null = null;
  try { url = (await call(f, cfg, id, { fields: 'permalink' }, 'GET')).permalink as string ?? null; } catch { url = null; }
  return { postId: id, url };
}

/** r36b (2220): a video on the Facebook Page (/{page}/videos with the file's public address). */
export async function publishFacebookVideo(cfg: MetaConfig, p: { description: string; videoUrl: string }, f: typeof fetch = fetch): Promise<Published> {
  const d = await call(f, cfg, `${cfg.pageId}/videos`, { file_url: p.videoUrl, description: p.description });
  const id = String(d.id ?? '');
  return { postId: id, url: id ? `https://www.facebook.com/${cfg.pageId}/videos/${id}` : null };
}

/** r36b (2220): a reel on Instagram: a REELS container from the MP4's public address, waited on until Meta has processed
 *  it (status_code FINISHED, checked every few seconds up to waitMs), then published. */
export async function publishInstagramReel(cfg: MetaConfig, p: { caption: string; videoUrl: string }, f: typeof fetch = fetch,
  o: { waitMs?: number; everyMs?: number; sleep?: (ms: number) => Promise<void> } = {}): Promise<Published> {
  if (!cfg.igUserId) throw new Error('Instagram: no Instagram account id is set in Meta publishing');
  const c = await call(f, cfg, `${cfg.igUserId}/media`, { media_type: 'REELS', video_url: p.videoUrl, caption: p.caption, share_to_feed: 'true' });
  const cid = String(c.id ?? '');
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const until = Date.now() + (o.waitMs ?? 50_000);
  for (;;) {
    const s = String((await call(f, cfg, cid, { fields: 'status_code' }, 'GET')).status_code ?? '');
    if (s === 'FINISHED') break;
    if (s === 'ERROR' || s === 'EXPIRED') throw new Error(`Instagram: the video could not be processed (${s})`);
    if (Date.now() >= until) throw new Error('Instagram: the video is still being processed; it is tried again');
    await sleep(o.everyMs ?? 5000);
  }
  const done = await call(f, cfg, `${cfg.igUserId}/media_publish`, { creation_id: cid });
  const id = String(done.id ?? '');
  let url: string | null = null;
  try { url = (await call(f, cfg, id, { fields: 'permalink' }, 'GET')).permalink as string ?? null; } catch { url = null; }
  return { postId: id, url };
}

async function igPublish(f: typeof fetch, cfg: MetaConfig, creationId: string): Promise<Published> {
  const done = await call(f, cfg, `${cfg.igUserId}/media_publish`, { creation_id: creationId });
  const id = String(done.id ?? '');
  let url: string | null = null;
  try { url = (await call(f, cfg, id, { fields: 'permalink' }, 'GET')).permalink as string ?? null; } catch { url = null; }
  return { postId: id, url };
}

/** REQ-765: an Instagram story (a photo or an MP4) made through the media container, published at once. Stories carry no caption. */
export async function publishInstagramStory(cfg: MetaConfig, p: { imageUrl?: string | null; videoUrl?: string | null }, f: typeof fetch = fetch): Promise<Published> {
  if (!cfg.igUserId) throw new Error('Instagram: no Instagram account id is set in Meta publishing');
  if (!p.imageUrl && !p.videoUrl) throw new Error('Instagram: a story needs a picture or a video');
  const c = await call(f, cfg, `${cfg.igUserId}/media`, { media_type: 'STORIES', ...(p.videoUrl ? { video_url: p.videoUrl } : { image_url: p.imageUrl as string }) });
  return igPublish(f, cfg, String(c.id ?? ''));
}

/** REQ-765: an Instagram carousel of 2 to 10 pictures: one container per picture (is_carousel_item), then the CAROUSEL container. */
export async function publishInstagramCarousel(cfg: MetaConfig, p: { caption: string; imageUrls: string[] }, f: typeof fetch = fetch): Promise<Published> {
  if (!cfg.igUserId) throw new Error('Instagram: no Instagram account id is set in Meta publishing');
  if (p.imageUrls.length < 2 || p.imageUrls.length > 10) throw new Error('Instagram: a carousel is 2 to 10 pictures');
  const kids: string[] = [];
  for (const u of p.imageUrls) kids.push(String((await call(f, cfg, `${cfg.igUserId}/media`, { image_url: u, is_carousel_item: 'true' })).id ?? ''));
  const c = await call(f, cfg, `${cfg.igUserId}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption: p.caption });
  return igPublish(f, cfg, String(c.id ?? ''));
}

/** REQ-765: several pictures on the Facebook Page in one post: each uploaded unpublished, then one feed post attaches them. */
export async function publishFacebookPhotos(cfg: MetaConfig, p: { message: string; imageUrls: string[] }, f: typeof fetch = fetch): Promise<Published> {
  const ids: string[] = [];
  for (const u of p.imageUrls) ids.push(String((await call(f, cfg, `${cfg.pageId}/photos`, { url: u, published: 'false' })).id ?? ''));
  const attached = Object.fromEntries(ids.map((id, i) => [`attached_media[${i}]`, JSON.stringify({ media_fbid: id })]));
  const d = await call(f, cfg, `${cfg.pageId}/feed`, { message: p.message, ...attached });
  const id = String(d.id ?? '');
  return { postId: id, url: id ? `https://www.facebook.com/${id}` : null };
}

/** r48 (3263, the content calendar): what people did with a post Meta published, read back to lean the next month's
 *  calendar. Instagram: the media's insights (reach, likes, comments, shares, saved, views). The Facebook Page: the
 *  post's reactions, comments and shares, and its reach where the token may read insights. A number Meta does not give
 *  for a post is left out (never guessed); a post Meta no longer has throws. */
export interface PostStats { views?: number; reach?: number; likes?: number; comments?: number; shares?: number; saves?: number }
const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);
export async function postInsights(cfg: MetaConfig, p: { channel: 'facebook_page' | 'instagram'; postId: string; video?: boolean }, f: typeof fetch = fetch): Promise<PostStats> {
  const out: PostStats = {};
  if (p.channel === 'instagram') {
    const d = await call(f, cfg, `${p.postId}/insights`, { metric: 'reach,likes,comments,shares,saved,views' }, 'GET');
    for (const row of (Array.isArray(d.data) ? d.data : []) as Array<{ name?: string; values?: Array<{ value?: unknown }>; total_value?: { value?: unknown } }>) {
      const v = count(row.total_value?.value ?? row.values?.[0]?.value);
      if (v === undefined) continue;
      if (row.name === 'saved') out.saves = v; else if (row.name === 'reach' || row.name === 'likes' || row.name === 'comments' || row.name === 'shares' || row.name === 'views') out[row.name] = v;
    }
    return out;
  }
  const d = await call(f, cfg, p.postId, { fields: 'reactions.summary(true).limit(0),comments.summary(true).limit(0),shares' }, 'GET') as {
    reactions?: { summary?: { total_count?: unknown } }; comments?: { summary?: { total_count?: unknown } }; shares?: { count?: unknown } };
  out.likes = count(d.reactions?.summary?.total_count);
  out.comments = count(d.comments?.summary?.total_count);
  out.shares = count(d.shares?.count) ?? 0;
  try {
    const i = await call(f, cfg, `${p.postId}/insights`, { metric: p.video ? 'post_impressions_unique,post_video_views' : 'post_impressions_unique' }, 'GET');
    for (const row of (Array.isArray(i.data) ? i.data : []) as Array<{ name?: string; values?: Array<{ value?: unknown }> }>) {
      const v = count(row.values?.[0]?.value);
      if (v === undefined) continue;
      if (row.name === 'post_impressions_unique') out.reach = v; else if (row.name === 'post_video_views') out.views = v;
    }
  } catch { /* a token without read_insights still gives the reactions, comments and shares */ }
  for (const k of Object.keys(out) as Array<keyof PostStats>) if (out[k] === undefined) delete out[k];
  return out;
}
