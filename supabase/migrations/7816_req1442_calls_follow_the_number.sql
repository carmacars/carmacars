-- 7816 (REQ-1442, Dec 26 2026): a phone number that sat on the wrong renter's driver record filed another renter's calls
-- and texts under them, and an agent answered with the wrong name. When a renter's number is corrected, the number it
-- replaced is matched again and its calls and texts go to the renter who has it and was renting at the time.
-- A conversation a person tied by hand is left as they set it.
-- SCHEMA_MARKER 7816.
do $$ begin perform set_config('lock_timeout', '8s', true); end $$;

create function app.phone_calls_follow_number(p_number text) returns integer
    language plpgsql security definer
    set search_path to 'public', 'app', 'pg_temp'
    as $$
declare
  n text := app.phone_e164(p_number);
  t phone_threads;
  v_n integer;
begin
  select * into t from phone_threads where number = n;
  if t.id is null or t.staff_user_id is not null then return 0; end if;
  if not t.manual then t := app.phone_thread_for(n); end if;
  if t.renter_id is null then return 0; end if;
  update phone_activity a set renter_id = t.renter_id, booking_id = app.comms_booking_at(t.renter_id, a.started_at)
   where a.thread_id = t.id and a.renter_id is not null and a.renter_id <> t.renter_id
     and app.comms_booking_at(t.renter_id, a.started_at) is not null
     -- never away from someone who still has this number
     and not exists (select 1 from renters r left join users u on u.id = r.user_id
                      where r.id = a.renter_id and (app.phone_e164(r.mobile) = n or app.phone_e164(u.phone) = n
                            or exists (select 1 from drivers d where d.renter_id = r.id and d.is_account_holder and app.phone_e164(d.mobile) = n)));
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into audit_log (action, entity_table, entity_id, after)
    values ('comms_auto_link', 'phone_threads', t.id::text, jsonb_build_object('renter_id', t.renter_id, 'how', 'number_corrected', 'moved', v_n));
  end if;
  return v_n;
end $$;
revoke all on function app.phone_calls_follow_number(text) from public, anon, authenticated;
grant execute on function app.phone_calls_follow_number(text) to service_role;

do $$
declare
  d text := pg_get_functiondef('app.renter_contact_update(uuid,jsonb)'::regprocedure);
  a text := E'      perform app.phone_thread_for(v_old);\n    end if;\n';
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '7816: renter_contact_update has changed'; end if;
  execute replace(d, a, a || E'    -- 7816: the calls and texts of a number taken off this renter go to the renter who has it\n'
    || E'    if v_old is distinct from v_new then perform app.phone_calls_follow_number(v_old); end if;\n'
    || E'    if app.phone_e164(v_before ->> \'driver_phone\') is distinct from v_new then perform app.phone_calls_follow_number(v_before ->> \'driver_phone\'); end if;\n');
end $$;

-- once: the calls and texts filed under a renter who does not have the number
do $$
declare x record;
begin
  for x in select distinct t.number from phone_threads t join phone_activity a on a.thread_id = t.id
            where not t.manual and t.staff_user_id is null and a.renter_id is not null
              and a.renter_id::text is distinct from app.phone_match(t.number) ->> 'renter_id' and app.phone_match(t.number) ->> 'kind' = 'renter' loop
    perform app.phone_calls_follow_number(x.number);
  end loop;
end $$;
