-- REQ-1378: the deploy publishes a chapter when the repository's text changed; an Admin's edit stays until then (migration 7751)
select test.suite('99 guides released from the repository');
delete from guide_section_versions where section_id in (select id from guide_sections where portal = 'va');
delete from guide_sections where portal = 'va';
select test.eq('a guide without sections waits for the seed', app.guide_release_changed('va', 'gr-a', 'chapter', null, 'A', 'b', 'one', '<p>one</p>'), 'missing');
insert into guide_sections (portal, kind, sort_order, slug, title, body_md, published_title, published_md, published_html, published_hidden, draft_version, published_version, published_at)
values ('va', 'chapter', 1, 'gr-a', 'A', 'edited', 'A', 'edited', '<p>edited</p>', false, 2, 2, now());
insert into guide_section_versions (section_id, version, title, blurb, body_md, published)
select id, 1, 'A', 'b', 'one /old.png', true from guide_sections where portal = 'va' and slug = 'gr-a';
create function pg_temp.live() returns text language sql as $$ select published_md || '/' || body_md from guide_sections where portal = 'va' and slug = 'gr-a' $$;
-- a screenshot retaken since then: the history keeps the old address
insert into guide_images (portal, url, replaces_url) values ('va', '/new.png', '/old.png');
select test.eq('the first time: a text released earlier is only noted, and the edit after it stays',
  app.guide_release_changed('va', 'gr-a', 'chapter', null, 'A', 'b', 'one /old.png', '<p>one</p>') || ' ' || pg_temp.live(), 'same edited/edited');
select test.eq('the next deploy with the same text changes nothing',
  app.guide_release_changed('va', 'gr-a', 'chapter', null, 'A', 'b', 'one /old.png', '<p>one</p>') || ' ' || pg_temp.live(), 'same edited/edited');
select test.eq('a changed text is published', app.guide_release_changed('va', 'gr-a', 'chapter', null, 'A', 'b', 'two', '<p>two</p>') || ' ' || pg_temp.live(), 'updated two/two');
select test.eq('the edit it replaced is kept for Revert', (select auto_prev ->> 'body_md' from guide_sections where portal = 'va' and slug = 'gr-a'), 'edited');
select test.eq('a new title alone is published', app.guide_release_changed('va', 'gr-a', 'chapter', null, 'A2', 'b', 'two', '<p>two</p>'), 'updated');
select test.eq('and shows', (select published_title from guide_sections where portal = 'va' and slug = 'gr-a'), 'A2');
select test.eq('an earlier text can come back', app.guide_release_changed('va', 'gr-a', 'chapter', null, 'A', 'b', 'one', '<p>one</p>') || ' ' || pg_temp.live(), 'updated one/one');
select test.eq('a new chapter is added', app.guide_release_changed('va', 'gr-b', 'chapter', 'gr-a', 'B', 'b', 'new', '<p>new</p>'), 'added');
select test.eq('after the one before it', (select string_agg(slug, ',' order by sort_order) from guide_sections where portal = 'va'), 'gr-a,gr-b');
delete from guide_section_versions where section_id in (select id from guide_sections where portal = 'va');
delete from guide_sections where portal = 'va';
delete from guide_images where url = '/new.png';
