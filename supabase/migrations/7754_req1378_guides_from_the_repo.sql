-- REQ-1378 (Dec 25): the deploy publishes the guide chapters from docs/guides/content (web/scripts/seed-guides.mjs), so no migration
-- carries their text again: 116,601 of the 146,067 lines of the migrations after the fold were copies of chapters.
-- released is the text of the repository that was published last. A chapter is published when the repository's text differs from
-- it, so an Admin's edit and an automatic update stay until the chapter changes in a release, as with the migrations.
create or replace function app.guide_release_changed(p_portal text, p_slug text, p_kind text, p_after text, p_title text, p_blurb text, p_md text, p_html text)
returns text language plpgsql security definer set search_path = app, public, pg_temp as $$
declare
  s guide_sections;
  v_released jsonb := jsonb_build_object('title', p_title, 'blurb', p_blurb, 'body_md', p_md);
  v_out text := 'same';
begin
  select * into s from guide_sections where portal = p_portal and slug = p_slug for update;
  if s.released = v_released then return v_out; end if;
  -- the first time: a text that is in the chapter's history was released by a migration, and what came after it stays
  if s.id is null or s.released is not null or not exists (select 1 from guide_section_versions v
       where v.section_id = s.id and v.published and v.title = p_title and v.blurb is not distinct from p_blurb
         and app.guide_latest_images(v.body_md) = app.guide_latest_images(p_md)) then
    v_out := app.guide_release_section(p_portal, p_slug, p_kind, p_after, s.released ->> 'body_md', p_title, p_blurb, p_md, p_html);
  end if;
  update guide_sections set released = v_released where portal = p_portal and slug = p_slug;
  return v_out;
end $$;
revoke all on function app.guide_release_changed(text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function app.guide_release_changed(text, text, text, text, text, text, text, text) to service_role;

-- a change of only the title or the line under it is a change too
do $$
declare
  f regprocedure := 'app.guide_release_section(text, text, text, text, text, text, text, text, text)';
  v_old text := 'if s.published_md = v_md and s.body_md = v_md';
  v_def text := pg_get_functiondef(f);
begin
  if position(v_old in v_def) = 0 then raise exception '7754: guide_release_section changed, look again'; end if;
  execute replace(v_def, v_old, 'if s.published_title = p_title and s.published_blurb is not distinct from p_blurb and s.published_md = v_md and s.body_md = v_md');
end $$;

alter table guide_sections add column if not exists released jsonb;
