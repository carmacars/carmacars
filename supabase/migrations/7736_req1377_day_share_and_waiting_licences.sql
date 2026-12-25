-- 7736 (REQ-1377, REQ-836). The free AI allowance of a day (10,000 units of Cloudflare, about US$0.11, new at midnight UTC) is
-- one for all. Background photo and speech reads stop once 40% of it is used, so at least 60% (about 40 licence photos) stays
-- for licences and other reads a person waits on. When licences wait because the day's amount ran out, one To do on the
-- website list says so and how many; it closes by itself when a licence is read again.
-- SCHEMA_MARKER 7736.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7736: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.ai_spend(timestamptz)'::regprocedure, $o$'stopped', v_usd >= v_stop,$o$,
  $n$'stopped', v_usd >= v_stop,
    'day_share_used', (select coalesce(sum(usd), 0) >= 0.044 from app.ai_served   -- 7736: 40% of the free day
                        where provider = 'workers_ai' and usd is not null and at >= date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC' and at <= p_now),$n$);

create function app.licences_wait_for_ai(p_used_up boolean) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  if not p_used_up then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Settled: licences are read again'
     where dedupe_key = 'licences_wait_for_ai' and status in ('open', 'in_progress', 'waiting');
    return;
  end if;
  select count(*) into n from verification_uploads u where u.status = 'submitted' and u.kind in ('licence_front', 'licence_back') and app.licence_read_open(u.id);
  perform app.raise_task(p_type => 'site_alert', p_title => 'Licences wait: today''s AI amount is used up',
    p_detail => format('%s licence photo(s) wait to be read. The amount starts again at %s and they are read then. A pickup before that, or soon after: field staff check the licence at the car. It ends for good with the paid Cloudflare Workers plan.',
                       greatest(n, 1), app.fmt_at((date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC')),
    p_priority => 'high', p_queue => 'tech', p_dedupe => 'licences_wait_for_ai');
end $$;
revoke all on function app.licences_wait_for_ai(boolean) from public, anon, authenticated;
grant execute on function app.licences_wait_for_ai(boolean) to service_role;

select pg_temp.patch_fn('app.licence_read_record(jsonb)'::regprocedure,
  $o$in ('unavailable', 'quota', 'allowance')$o$, $n$in ('unavailable', 'quota', 'allowance', 'off')$n$);
select pg_temp.patch_fn('app.licence_read_record(jsonb)'::regprocedure,
  $o$    if p ->> 'error' in ('allowance', 'no_barcode') then$o$,
  $n$    if p ->> 'error' = 'allowance' then perform app.licences_wait_for_ai(true); end if;   -- 7736
    if p ->> 'error' in ('allowance', 'no_barcode', 'off') then$n$);
select pg_temp.patch_fn('app.licence_read_record(jsonb)'::regprocedure,
  $o$  if p ->> 'source' = 'vision' then
$o$,
  $n$  if p ->> 'source' = 'vision' then
    if p ->> 'model' is distinct from 'ocr' then perform app.licences_wait_for_ai(false); end if;   -- 7736
$n$);
