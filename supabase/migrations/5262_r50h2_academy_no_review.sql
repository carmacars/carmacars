-- 5262 (r50 hotfix 2, REQ-049): no "to review" queue on Admin > Academy.
-- The owner (Nov 28 11:28): "on the Academy page, there's still a massive to review section, which is irritating because
-- I thought I told you to remove all of the shit that can be done by you across the whole portal, including all the
-- review stuff".
-- Since 0802 every republish of a guide chapter flagged each academy section written from it (review_due_at) until an
-- Admin pressed Mark reviewed. The guides rewrite and publish themselves after each release, so the list only grew.
-- Now a republished chapter is logged against the section (audit_log academy_section_guide_changed) and nothing waits for
-- a person; the flags already set are cleared the same way, logged. app.academy_reviews stays (it answers an empty list).
-- Tests: 99_r34n_academy_gate (review part), 99_r50h2_academy_answers.
set local check_function_bodies = off;

create or replace function app.academy_flag_guides() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.published_version is distinct from old.published_version then
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    select null, 'academy_section_guide_changed', 'academy_sections', s.id::text,
           jsonb_build_object('guide', new.portal || '/' || new.slug, 'title', coalesce(new.published_title, new.title), 'version', new.published_version, 'applied', 'automatic')
      from academy_sections s where (new.portal || '/' || new.slug) = any (s.guide_refs);
  end if;
  return new;
end $$;

insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
select null, 'academy_review_cleared', 'academy_sections', s.id::text, jsonb_build_object('note', s.review_note, 'flagged_at', s.review_due_at, 'applied', 'automatic')
  from academy_sections s where s.review_due_at is not null;
update academy_sections set reviewed_at = now(), reviewed_by = null, review_due_at = null, review_note = null where review_due_at is not null;

comment on column academy_sections.review_due_at is 'Not set since 5262 (REQ-049): a republished guide chapter is logged (audit_log academy_section_guide_changed), not queued for an Admin.';

-- the Admin guide says so (docs/guides/content/admin.json)
update guide_sections set
  body_md = replace(body_md, 'When one of those chapters is published again, the section is listed under **To review: the guide changed** on Admin > Academy: check its lessons and quiz against the guide, then press **Mark reviewed**.', 'When one of those chapters is published again, the change is logged against the section by itself. Nothing waits for you to review.'),
  published_md = replace(published_md, 'When one of those chapters is published again, the section is listed under **To review: the guide changed** on Admin > Academy: check its lessons and quiz against the guide, then press **Mark reviewed**.', 'When one of those chapters is published again, the change is logged against the section by itself. Nothing waits for you to review.'),
  published_html = regexp_replace(published_html, 'When one of those chapters is published again, the section is listed under .{0,200}?Mark reviewed(</strong>|</b>)?\.', 'When one of those chapters is published again, the change is logged against the section by itself. Nothing waits for you to review.')
 where portal = 'admin' and coalesce(body_md, '') || coalesce(published_md, '') || coalesce(published_html, '') like '%To review: the guide changed%';
