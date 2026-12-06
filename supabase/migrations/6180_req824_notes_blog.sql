-- 6180_req824_notes_blog.sql
-- REQ-824 (the owner, Dec 6 2026): "I also need you to build a blog section for each of the businesses, including Caramel Bars,
-- except for Piggy Bank, that references a bunch of stuff about how the businesses work, but it's not like easily accessible to
-- the public person that looks at the website. These are just for SEO purposes, and it's also for backlink purposes ..."
-- The quiet blog at /notes (kit @almash/kit/blog, template blog.sql.tmpl): one table of posts and three functions the website
-- (service_role) calls. Posts are public text, but the pages read them as the server, so nothing is granted to anon or PUBLIC.
-- The starting posts come from web/content/notes/*.md (synced on the daily tick); the pipeline adds one post at most every 3 days.

create table blog_posts (
  slug         text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  title        text not null check (length(title) between 10 and 120),
  description  text not null check (length(description) between 40 and 200),
  body_md      text not null check (length(body_md) between 1000 and 20000),
  topic_id     text not null,
  persona_id   text not null,
  tags         text[] not null default '{}',
  status       text not null default 'draft' check (status in ('draft', 'published')),
  links        text[] not null default '{}',
  source       text not null check (source in ('seed', 'pipeline')),
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (status = 'draft' or published_at is not null)
);
create index blog_posts_published_idx on blog_posts (published_at desc) where status = 'published';
alter table blog_posts enable row level security;
create policy admin_all on blog_posts for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on blog_posts from public, anon, authenticated;
comment on table blog_posts is 'REQ-824: the quiet blog at /notes. Written by blog_post_save only.';

-- every post, newest first (the website filters by status; drafts are for the Admin)
create function blog_posts_all() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(b) order by b.published_at desc nulls last, b.slug), '[]'::jsonb) from blog_posts b
$$;

create function blog_post(p_slug text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select to_jsonb(b) from blog_posts b where b.slug = p_slug
$$;

create function blog_post_save(p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into blog_posts as b (slug, title, description, body_md, topic_id, persona_id, tags, status, links, source, published_at)
  values (p ->> 'slug', p ->> 'title', p ->> 'description', p ->> 'body_md', p ->> 'topic_id', p ->> 'persona_id',
          coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'tags', '[]'::jsonb))), '{}'),
          coalesce(p ->> 'status', 'draft'),
          coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'links', '[]'::jsonb))), '{}'),
          p ->> 'source', (p ->> 'published_at')::timestamptz)
  on conflict (slug) do update set title = excluded.title, description = excluded.description, body_md = excluded.body_md, tags = excluded.tags,
    status = excluded.status, links = excluded.links, published_at = coalesce(b.published_at, excluded.published_at), updated_at = now();
end $$;

revoke all on function blog_posts_all(), blog_post(text), blog_post_save(jsonb) from public, anon, authenticated;
grant execute on function blog_posts_all(), blog_post(text), blog_post_save(jsonb) to service_role;
