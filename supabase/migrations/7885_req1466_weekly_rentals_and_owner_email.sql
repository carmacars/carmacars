-- 7885 (REQ-1466): a long-term rental paid weekly stays out until the renter gives notice. With less than a day owed it
-- is waiting for the next week's payment, not late, to the end of the return day (at least 6 hours). And the owner is not
-- emailed that the car is not back while it shows as kept.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7885: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.keeping_until(uuid,timestamptz)'::regprocedure,
  $o$and btrim(t.completion_note) ~* '^extending')$o$,
  $n$and btrim(t.completion_note) ~* '^extending')
                    or exists (select 1 from rolling_rentals r where r.booking_id = b.id and r.stopped_at is null
                                  and (r.end_at is null or r.end_at > b.return_at)
                                  and coalesce(app.booking_part_open(b.id, 'balance'), 0)
                                      < greatest(coalesce((app.booking_all_in(b.id) ->> 'per_day_cents')::bigint, 0), 1))$n$);
select pg_temp.patch_fn('app.job_r49_notices(timestamptz)'::regprocedure,
  $o$continue when not app.owner_mail_booking(b) or app.booking_insurer_open_end(b);$o$,
  $n$continue when not app.owner_mail_booking(b) or app.booking_insurer_open_end(b) or app.keeping_until(b.id, p_now) is not null;$n$);
