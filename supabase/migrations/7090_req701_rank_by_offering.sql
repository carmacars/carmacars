-- 7090 (REQ-701, Dec 1): the rank report per offering. The owner: "It seems like the SEO, AEO, and GEO are only working
-- for car rentals, when in reality we also do chauffeur services, and we allow owners to list their cars with us as well,
-- and we also offer the vehicle trackers with kill switches. Make sure that all of these efforts and all of these product
-- offerings are ranking extremely highly for everything." Done when: each offering has its page family live and a rank
-- report. The page families are live (/chauffeur, /list-your-car, /trackers, /accident-help, /partners); this adds the
-- report: Marketing > SEO, the Search Console card (Admin, and Sales read only) gains "Search by offering": per offering
-- the pages Google showed, clicks, impressions and the average position of the last 28 days (impression weighted), from
-- the daily Search Console rows by page (app.gsc_page_totals, 2640). An offering with no row yet shows 0, never hidden.
-- The rest of app.gsc_card is as 2640 wrote it. No applied migration is edited.

create or replace function app.gsc_offering(p_path text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when p_path ~ '^(/[a-z]{2})?/chauffeur(/|$)' then 'chauffeur'
    when p_path ~ '^(/[a-z]{2})?/list-your-car(/|$)' then 'owner'
    when p_path ~ '^(/[a-z]{2})?/trackers?(/|$)' then 'trackers'
    when p_path ~ '^(/[a-z]{2})?/accident-help(/|$)' then 'accident'
    when p_path ~ '^(/[a-z]{2})?/partners(/|$)' then 'partners'
    else 'rental' end
$$;
comment on function app.gsc_offering(text) is 'REQ-701 (7090): the offering a public page belongs to, for the rank report by offering on Marketing > SEO.';

create or replace function app.gsc_card(p_read_only boolean default true, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'status', l.status, 'account_email', case when p_read_only then null else l.account_email end, 'property', l.property,
    'connected_at', l.connected_at, 'last_sync_at', l.last_sync_at, 'last_error', l.last_error, 'last_error_at', l.last_error_at,
    'sync_on', ps.gsc_sync_on, 'rewrite_on', ps.gsc_rewrite_on, 'rewrite_daily_max', ps.gsc_rewrite_daily_max,
    'totals', case when l.last_sync_at is null then null else jsonb_build_object('clicks', l.clicks, 'impressions', l.impressions, 'ctr', l.ctr, 'position', l.position,
                'window_start', l.window_start, 'window_end', l.window_end) end,
    'sitemap', jsonb_build_object('path', l.sitemap_path, 'at', l.sitemap_at, 'error', l.sitemap_error),
    'inspected_last', l.inspected_last,
    'top_queries', coalesce((select jsonb_agg(jsonb_build_object('key', q.query, 'clicks', q.c, 'impressions', q.i, 'ctr', case when q.i > 0 then round(q.c::numeric / q.i, 4) end, 'position', q.pos)
                               order by q.c desc, q.i desc, q.query)
        from (select query, sum(clicks) c, sum(impressions) i, round(sum(position * impressions) / nullif(sum(impressions), 0), 1) pos
                from app.gsc_page_queries group by query order by sum(clicks) desc, sum(impressions) desc, query limit 10) q), '[]'::jsonb),
    -- REQ-701: the rank report by offering (every offering listed, in this order, 0 when Google showed none of its pages)
    'by_offering', (select jsonb_agg(jsonb_build_object('key', o.label, 'offering', o.code, 'pages', coalesce(t.n, 0), 'clicks', coalesce(t.c, 0), 'impressions', coalesce(t.i, 0),
                                       'ctr', case when t.i > 0 then round(t.c::numeric / t.i, 4) end, 'position', t.pos) order by o.ord)
        from (values (1, 'rental', 'Car rental'), (2, 'chauffeur', 'Chauffeur'), (3, 'owner', 'Owner program (list your car)'),
                     (4, 'trackers', 'Trackers and kill switches'), (5, 'accident', 'Accident help'), (6, 'partners', 'Partner program')) o(ord, code, label)
        left join (select app.gsc_offering(path) code, count(*) n, sum(clicks) c, sum(impressions) i, round(sum(position * impressions) / nullif(sum(impressions), 0), 1) pos
                     from app.gsc_page_totals where impressions > 0 group by 1) t on t.code = o.code),
    'queued', coalesce((select jsonb_agg(jsonb_build_object('path', r.path, 'kind', r.kind, 'reason', r.reason, 'status', r.status, 'queued_at', r.queued_at, 'done_at', r.done_at,
                                 'impressions', r.impressions, 'ctr', r.ctr, 'position', r.position,
                                 'queries', coalesce((select jsonb_agg(e ->> 'query') from (select e from jsonb_array_elements(r.queries) e limit 3) t), '[]'::jsonb)) order by r.queued_at desc, r.id desc)
        from (select * from app.gsc_rewrite_queue where queued_at > p_now - interval '28 days' order by queued_at desc, id desc limit 20) r), '[]'::jsonb),
    'queued_waiting', (select count(*) from app.gsc_rewrite_queue where status = 'queued'))
    from app.gsc_link l, app.settings(app.local_date(p_now)) ps
$$;

revoke all on function app.gsc_offering(text) from public, anon, authenticated;
grant execute on function app.gsc_offering(text) to service_role;
revoke all on function app.gsc_card(boolean, timestamptz) from public, anon, authenticated;
grant execute on function app.gsc_card(boolean, timestamptz) to service_role;
