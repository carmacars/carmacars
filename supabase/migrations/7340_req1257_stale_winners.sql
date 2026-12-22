-- REQ-1257 (Dec 21 2026): Google's January 2027 core update looks at how fresh content is. A landing page or guide that
-- still gets clicks but whose content has not changed for 180 days joins the Search Console rewrite queue (reason
-- 'stale'), so the writer writes it again from today's facts and answers; the date then moves because the content did
-- (content_updated_at, never a date edit alone). Same day limit and 28-day no-repeat as the other reasons.
alter table app.gsc_rewrite_queue drop constraint if exists gsc_rewrite_queue_reason_check;
alter table app.gsc_rewrite_queue add constraint gsc_rewrite_queue_reason_check check (reason in ('position', 'low_ctr', 'stale'));

create or replace function app.gsc_rewrite_enqueue(p jsonb, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  ps program_settings := app.settings(app.local_date(p_now));
  v_day date := app.local_date(p_now);
  v_room integer;
  v_n integer := 0;
  x jsonb; v_path text; v_kind text; v_ref text; v_queries jsonb; v_stale jsonb;
begin
  if not ps.gsc_rewrite_on or jsonb_typeof(p) is distinct from 'array' then return 0; end if;
  -- REQ-1257: a page Google still sends people to (3 or more clicks in the 28 days) whose content has not changed for
  -- 180 days is written again from today's facts, the most clicked first, after the position and click-rate pages.
  select coalesce(jsonb_agg(jsonb_build_object('path', s.path, 'reason', 'stale', 'clicks', s.clicks, 'impressions', s.impressions,
           'ctr', s.ctr, 'position', s.position, 'queries', coalesce(
             (select jsonb_agg(jsonb_build_object('query', g.query, 'clicks', g.clicks, 'impressions', g.impressions, 'position', g.position) order by g.impressions desc)
                from (select * from app.gsc_page_queries gq where gq.page = s.path order by gq.impressions desc limit 8) g), '[]'::jsonb)) order by s.clicks desc, s.path), '[]'::jsonb)
    into v_stale
    from (select t.* from app.gsc_page_totals t
           where t.clicks >= 3
             and ((t.path ~ '^/car-rental/[a-z0-9]+(-[a-z0-9]+)*$' and exists (select 1 from seo_pages sp where sp.slug = substr(t.path, 13) and sp.content_updated_at < p_now - interval '180 days'))
               or (t.path ~ '^/guides/[a-z0-9]+(-[a-z0-9]+)*$' and exists (select 1 from articles ar where ar.slug = substr(t.path, 9) and ar.content_updated_at < p_now - interval '180 days')))
           order by t.clicks desc, t.path limit 50) s;
  p := p || v_stale;
  v_room := ps.gsc_rewrite_daily_max - (select count(*) from app.gsc_rewrite_queue where queued_day = v_day);
  for x in select e from jsonb_array_elements(p) with ordinality t(e, n) order by n limit 200 loop
    exit when v_room <= 0;
    v_path := x ->> 'path';
    if (x ->> 'reason') not in ('position', 'low_ctr', 'stale') or v_path is null then continue; end if;
    if v_path ~ '^/car-rental/[a-z0-9]+(-[a-z0-9]+)*$' then
      v_kind := 'page'; v_ref := substr(v_path, 13);
      continue when not exists (select 1 from seo_pages where slug = v_ref and is_active and status = 'published');
    elsif v_path ~ '^/guides/[a-z0-9]+(-[a-z0-9]+)*$' then
      v_kind := 'article'; v_ref := substr(v_path, 9);
      continue when not exists (select 1 from articles where slug = v_ref and is_published and status = 'published');
    else
      continue;
    end if;
    continue when exists (select 1 from app.gsc_rewrite_queue q where q.kind = v_kind and q.ref = v_ref and q.queued_at > p_now - interval '28 days');
    -- the searches, cleaned again here: only letters, digits and plain punctuation ever reach the writer
    v_queries := coalesce((select jsonb_agg(jsonb_build_object('query', t.q, 'clicks', t.c, 'impressions', t.i, 'position', t.pos) order by t.n)
        from (select btrim(regexp_replace(regexp_replace(left(lower(e ->> 'query'), 80), '[^[:alnum:] ''&.+-]', ' ', 'g'), '\s+', ' ', 'g')) q, n,
                     greatest(coalesce((e ->> 'clicks')::numeric, 0), 0)::int c, greatest(coalesce((e ->> 'impressions')::numeric, 0), 0)::int i, nullif(e ->> 'position', '')::numeric pos
                from jsonb_array_elements(case when jsonb_typeof(x -> 'queries') = 'array' then x -> 'queries' else '[]'::jsonb end) with ordinality u(e, n) where n <= 8) t
       where length(t.q) >= 3), '[]'::jsonb);
    insert into app.gsc_rewrite_queue (kind, ref, path, reason, clicks, impressions, ctr, position, queries, queued_at, queued_day)
    values (v_kind, v_ref, v_path, x ->> 'reason', greatest(coalesce((x ->> 'clicks')::numeric, 0), 0)::int, greatest(coalesce((x ->> 'impressions')::numeric, 0), 0)::int,
            nullif(x ->> 'ctr', '')::numeric, nullif(x ->> 'position', '')::numeric, v_queries, p_now, v_day);
    if v_kind = 'page' then update seo_pages set status = 'pending', next_attempt_at = p_now, attempts = 0 where slug = v_ref;
    else update articles set status = 'pending', next_attempt_at = p_now, attempts = 0 where slug = v_ref; end if;
    v_room := v_room - 1; v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
