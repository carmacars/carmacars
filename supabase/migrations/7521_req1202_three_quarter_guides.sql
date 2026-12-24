-- REQ-1202 (Abbas, Dec 14: "i want the exact same angles"): the two three-quarter views get their own camera drawing
-- (web/src/features/car/quarter.ts, stored as <body>-q-front.jpg and <body>-q-rear.jpg by scripts/r48-references.mjs; new
-- names, since the old <body>-lead.jpg and <body>-rear34.jpg files are side profiles); the wheel view names its drawing too. Run the r48-references workflow
-- before this is applied: a source that is not in storage is marked dead and not offered again (REQ-1150).
create or replace function app.photo_r48_guide(p_vehicle uuid, p_shot text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'site/r48/guides/' || coalesce(app.sample_body_key(p_vehicle), 'sedan') || '-' || g || '.jpg'
    from (select case p_shot when 'front' then 'front' when 'left' then 'side' when 'rear' then 'rear'
                             when 'front_left' then 'q-front' when 'rear_left' then 'q-rear'
                             when 'dashboard' then 'dash' when 'front_seats' then 'seats' when 'wheel' then 'wheel' end as g) x
   where g is not null
$$;
comment on function app.photo_r48_guide(uuid, text) is 'REQ-144 (5270), REQ-1202 (7521): the drawing sent as the camera of a view. Every view names one: the three-quarters have their own (q-front, q-rear), and the wheel its drawing.';
