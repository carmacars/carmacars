-- 7816 (REQ-1442, Dec 26 2026): a phone number that sat on the wrong renter's driver record filed another renter's calls
-- and texts under them, and an agent answered with the wrong name. When the number on a driver record that was never the
-- renter's own phone is corrected, its calls and texts go to the renter who has it and was renting at the time. A phone
-- a renter really had keeps its history, and what a person tied or moved by hand is left as they set it.
-- SCHEMA_MARKER 7816.
do $$ begin perform set_config('lock_timeout', '8s', true); end $$;

create function app.phone_calls_follow_number(p_number text, p_from uuid) returns integer
    language plpgsql security definer
    set search_path to 'public', 'app', 'pg_temp'
    as $$
declare
  n text := app.phone_e164(p_number);
  t phone_threads;
  v_n integer;
begin
  select * into t from phone_threads where number = n;
  if t.id is null or t.staff_user_id is not null or p_from is null then return 0; end if;
  -- never away from someone who still has this number
  if exists (select 1 from renters r left join users u on u.id = r.user_id
              where r.id = p_from and (app.phone_e164(r.mobile) = n or app.phone_e164(u.phone) = n
                    or exists (select 1 from drivers d where d.renter_id = r.id and d.is_account_holder and app.phone_e164(d.mobile) = n))) then return 0; end if;
  if not t.manual then t := app.phone_thread_for(n); end if;
  if t.renter_id is null or t.renter_id = p_from then return 0; end if;
  update phone_activity a set renter_id = t.renter_id, booking_id = b.id
    from bookings b
   where a.thread_id = t.id and a.renter_id = p_from and b.id = app.comms_booking_at(t.renter_id, a.started_at)
     and b.status not in ('tentative', 'expired', 'declined', 'cancelled', 'no_show')
     -- a notice we sent about the other renter's own booking, and a call or text a person moved, stay
     and not exists (select 1 from phone_outbox o where o.id = a.outbox_id and o.kind = 'notify')
     and not exists (select 1 from audit_log l where l.action = 'comms_link' and l.entity_table = 'phone_activity' and l.entity_id = a.id::text);
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into audit_log (action, entity_table, entity_id, after)
    values ('comms_auto_link', 'phone_threads', t.id::text, jsonb_build_object('renter_id', t.renter_id, 'from', p_from, 'how', 'number_corrected', 'moved', v_n));
  end if;
  return v_n;
end $$;
revoke all on function app.phone_calls_follow_number(text, uuid) from public, anon, authenticated;
grant execute on function app.phone_calls_follow_number(text, uuid) to service_role;

do $$
declare
  d text := pg_get_functiondef('app.renter_contact_update(uuid,jsonb)'::regprocedure);
  a text := E'      perform app.phone_thread_for(v_old);\n    end if;\n';
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '7816: renter_contact_update has changed'; end if;
  execute replace(d, a, a || E'    -- 7816: a number that was only on the driver record, never this renter''s own phone\n'
    || E'    if app.phone_e164(v_before ->> \'driver_phone\') is distinct from app.phone_e164(v_before ->> \'phone\') then\n'
    || E'      perform app.phone_calls_follow_number(v_before ->> \'driver_phone\', r.id);\n    end if;\n');
end $$;

-- once: the numbers already corrected this way
do $$
declare x record;
begin
  for x in select distinct l.before ->> 'driver_phone' as number, l.entity_id::uuid as renter_id from audit_log l
            where l.action = 'renter_contact_update' and l.before ->> 'driver_phone' is not null
              and app.phone_e164(l.before ->> 'driver_phone') is distinct from app.phone_e164(l.before ->> 'phone')
              and app.phone_e164(l.before ->> 'driver_phone') is distinct from app.phone_e164(l.after ->> 'driver_phone') loop
    perform app.phone_calls_follow_number(x.number, x.renter_id);
  end loop;
end $$;
