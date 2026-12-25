-- REQ-1318 (Dec 25): the sign-in page asks whether email is at its daily limit (/api/email-status). The answer took 1.3 to
-- 1.6 seconds: app.email_usage and the counts per email service each read the whole outbox, about 20 times for one answer.
-- The same counts now come from small indexes. What is counted does not change.

create index if not exists notification_outbox_meter_idx on public.notification_outbox (sent_at) include (provider_id) where status in ('sent', 'sending');
create index if not exists notification_outbox_waiting_idx on public.notification_outbox (status) where status in ('sending', 'queued', 'delayed');
create index if not exists notification_outbox_failed_idx on public.notification_outbox (updated_at) where status = 'failed';

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '7745: the text to change was not found in %', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.email_usage(timestamptz)'::regprocedure,
$o$       o as (select count(*) filter (where status = 'sent' and sent_at >= app.local_midnight(app.local_date(p_now))) as sent,
                    count(*) filter (where status = 'sending') as sending,$o$,
$n$       o as (select (select count(*) from notification_outbox d where d.status = 'sent' and d.sent_at >= app.local_midnight(app.local_date(p_now))) as sent,
                    count(*) filter (where status = 'sending') as sending,$n$);
select pg_temp.patch_fn('app.email_usage(timestamptz)'::regprocedure,
$o$                    count(*) filter (where status = 'failed' and updated_at >= app.local_midnight(app.local_date(p_now))) as failed_today
               from notification_outbox),$o$,
$n$                    (select count(*) from notification_outbox f where f.status = 'failed' and f.updated_at >= app.local_midnight(app.local_date(p_now))) as failed_today
               from notification_outbox where status in ('sending', 'queued', 'delayed')),$n$);
