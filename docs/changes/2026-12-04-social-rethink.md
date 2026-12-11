# Social media rethink: social pictures, filmed reels, auto-posting paused (migration 5780, REQ-615)

The owner (Dec 4, 09:55): "the social media content that gets generated is god-awful. Those pictures are not meant for
social media. You need designated pictures for social media. And obviously, sample cards should never get posted to social
media. You really have to rethink your strategy. And some of them say real, when in reality, they're literally just static
images."

## What was wrong
- A photo post used a website listing photo (any approved car photo, a made cover or a site image) as it was, in the
  website's shape. Nothing checked that a picture suited the feed.
- A "short video" was a slideshow of stills with a slow zoom, and a reel could be approved with it. To a viewer that is a
  static image with a name that says video.

## The new strategy
1. **Pictures** are made for social media: a feed picture (1080x1350, 4:5) or a story picture (1080x1920, 9:16), designed
   from one real approved photo of the car with the brand, the car and the call to action. Made in the browser under
   **Social pictures** (listing page, Marketplace kit). A photo post, a story or a carousel uses only these.
2. **Reels** are real footage. Staff film the car (the calendar's shot list says what to film), upload the clip under
   **Short video**, and a reel uses only that. The photo slideshow stays as a **Slideshow** for download and is never
   queued or called a reel.
3. **Sample cards and website cards** can never be queued: a database trigger on `social_queue` refuses any photo that is
   not a social picture and any video that is not filmed footage.
4. **Cadence and formats** stay as set by the content calendar (3263): about 5 posts a week (2 reels, 1 carousel, 1 photo,
   1 story), approved by staff first, at the best time per channel, music suggested at approval. With no filmed clip for a
   car, its reel cannot be approved, so the reel slot waits for a shoot rather than posting a stand-in.
5. **Auto-posting through Meta is paused** (Program settings `social_auto_post_paused`, on by default). While paused, due
   posts wait to be posted by hand from the queue. Turn it off once the owner approves this strategy.
6. Posts already waiting with a website photo or a slideshow were cancelled by the migration.

## Code
- `supabase/migrations/5780_r50_social_rethink.sql`: `social_images`, `social_videos.kind`, the queue trigger, the paused
  claim, `social_cal_decide` (social picture or filmed clip required), doors `social_image_save` and `social_image_remove`.
- `web/src/features/social/image.ts` (pure maths, tested), `SocialPictures.tsx`, `ShortVideo.tsx` (filmed upload),
  `web/src/app/api/social/image/route.ts`, `video/route.ts` (kind).
- Tests: `supabase/tests/99_r50_social_rethink.sql`, `99_r48rw_rewards_calendar_notify.sql` and `99_r36b_social_scheduler.sql`
  updated; `web/src/features/social/image.test.ts`.

## Still open
- Watch the eight reels of REQ-599 and list each idea with a decision (needs the owner's Chrome).
- A shoot list per car, so the first filmed clips exist before reels can be approved.
- Meta auto-posting stays paused until the owner says go.

## REQ-765: nothing is posted by hand (owner, Dec 4 23:25)
Owner: "Social media should not be posted by hand. It should be posted automatically if it gets approved during admin calls."
- Rule: every approved post goes to the Facebook Page and Instagram by itself at its time: photos, reels, carousels (Instagram carousel,
  Page multi-photo post) and stories (Instagram). Approval happens on Admin > Townhall call (a "Social posts to approve" panel) or on the
  calendar. Auto-posting is on by default (the pause switch from the rethink is off). No post is ever "by hand".
- TikTok: no posting API until TikTok approves our app. Meanwhile approved reels for TikTok are published through tiktok.com by Claude in the CarmaCars Chrome (the "Chrome runner": download the due video from Admin > Marketing > Social, upload it on tiktok.com/upload with the caption, press Post, then mark it posted with the link). The developer app (organization CarmaCars) stays the long-term route.
- Done when: an approved story and carousel are queued with by_hand false and go out through Meta (unit tests of the Graph calls,
  database test of the queue); the townhall page lists posts to approve.
- Code: `web/src/integrations/meta.ts` (story, carousel, multi-photo), `server/ads.ts`, migration 5780 (`social_queue.extra_paths`), `admin/townhall/live`.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
