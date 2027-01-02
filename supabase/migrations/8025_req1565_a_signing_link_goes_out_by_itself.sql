-- 8025 (REQ-1565, the owner's standing rule of Dec 31: "I want a permanent fix so that these things never happen again"): a car was on rent for
-- weeks while the agreement for its later days was made again and again, each time kept quiet or within a day of the last email, so the newest one
-- was never sent. Nothing signed for today means the renter must sign, whatever was quiet before:
-- 1. The link of the newest agreement goes out by itself, once for each agreement and at most once a day for a rental.
-- 2. One that waits a day is followed up by customer service: 1, 3 and 7 days after the link.
-- Left out: a rental an insurer pays (only the insurer gets papers), one marked do not email or signed on paper, a renter with no sign-in, and a
-- renter only a person writes to. A rental whose days are signed for is never asked again. The Fleet To do (REQ-1413) stays as it is.

create function app.signing_chase(p_now timestamptz default now(), p_days integer[] default '{1,3,7}') returns integer
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; k record; v_sent timestamptz; v_ref text; n integer := 0; v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
begin
  if v_hour < 9 or v_hour >= 20 then
    update agent_escalations set status = 'cancelled', finished_at = now(), outcome = 'Not run by the evening: due again tomorrow' where source = 'routine' and source_ref like 'sign:%' and status = 'queued';
    return 0;
  end if;
  for r in
    select b.id as booking_id, b.booking_number, b.renter_id, b.return_at, a.id as agreement_id, a.agreement_number, a.opened_at, g.id as signer_id, g.signer_name, g.signer_email, g.user_id, g.link_sent_at
      from bookings b
      join lateral (select x.* from rental_agreements x where x.booking_id = b.id and x.status = 'open' order by x.opened_at desc limit 1) a on true
      join rental_agreement_signers g on g.agreement_id = a.id and g.signer_role = 'renter' and g.signed_at is null
      join renters n on n.id = b.renter_id and n.user_id is not null
     where b.status = 'on_rent' and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false) and not coalesce(b.do_not_email, false) and not coalesce(b.agreement_on_paper, false)
       and coalesce(b.bill_to, 'renter') = 'renter' and b.insurer_id is null and b.insurer_adjuster_id is null and b.insurer_rate_id is null
       and coalesce(b.handed_over_at, b.pickup_at) < p_now - interval '2 hours' and a.opened_at < p_now - interval '30 minutes'
       and nullif(btrim(coalesce(g.signer_email, '')), '') is not null
       and b.return_at > p_now   -- past its return nobody knows that the car is still out: a person looks first
       and not app.booking_is_test(b.id) and not app.agent_leaves(app.convo_person('r:' || b.renter_id))
       and not app.agreement_signed_for(b.id, p_now) and not app.person_only(g.signer_email, n.mobile)
     order by a.opened_at
  loop
    exit when n >= 3;   -- a few an hour, never everybody at once
    begin
      select greatest(r.link_sent_at, max(e.created_at)) into v_sent from app_events e where e.code = 'renter_agreement_ready' and e.entity_id = r.agreement_id and e.payload ->> 'signer_id' = r.signer_id::text;   -- a driver's own link is not the renter's
      if v_sent is null then
        continue when exists (select 1 from app_events e where e.code = 'renter_agreement_ready' and e.payload ->> 'booking_id' = r.booking_id::text and e.created_at > p_now - interval '1 day');
        perform app.emit_event('renter_agreement_ready', 'rental_agreement', r.agreement_id,
          jsonb_build_object('booking_id', r.booking_id, 'booking_number', r.booking_number, 'agreement_number', r.agreement_number, 'signer_id', r.signer_id, 'signer_role', 'renter',
                             'signer_name', r.signer_name, 'signer_email', r.signer_email, 'signer_user_id', r.user_id, 'opened_by_site', true),
          'renter_agreement_ready:' || r.agreement_id || ':' || r.signer_id);
        perform app.log_booking_event(r.booking_id, 'adjusted', 'on_rent', 'on_rent', null, 'Nothing is signed for today: the site sent the renter the link to sign', null, 'system',
          jsonb_build_object('agreement_id', r.agreement_id, 'signing_chase', true));
        n := n + 1;
        continue;
      end if;
      v_ref := 'sign:r:' || r.renter_id || '@' || r.booking_number || ':';
      -- counted for the days it is about, not for one agreement: a new version does not start the follow-ups again
      select count(*) filter (where e.created_at >= coalesce((select max(bp.starts_at) from booking_periods bp where bp.booking_id = r.booking_id and bp.status <> 'cancelled' and bp.starts_at <= p_now), '-infinity'))::integer as c, max(e.created_at) as last_at into k from agent_escalations e
       where e.source = 'routine' and starts_with(e.source_ref, v_ref) and e.status <> 'cancelled' and coalesce(e.outcome, '') not like 'Agents are paused%';
      continue when k.c >= cardinality(p_days)
        or p_now < v_sent + make_interval(days => p_days[1])
        or k.last_at is not null and p_now < k.last_at + make_interval(days => case when k.c = 0 then 2 else p_days[k.c + 1] - p_days[k.c] end)
        or app.agent_has_item(app.convo_person('r:' || r.renter_id), p_now);
      if app.agent_enqueue('cs', 'routine', v_ref || to_char(p_now at time zone 'America/Toronto', 'YYYY-MM-DD'), format('%s: the agreement waits for a signature', r.booking_number),
           concat_ws(E'\n', format('SIGNING LINK WAITS: nothing is signed for today on %s, and the car is out until %s. The link went out %s. Do this as your brief says under SIGNING LINK WAITS.', r.booking_number, app.fmt_at(r.return_at), app.fmt_at(v_sent)),
             format('Conversation: r:%s. This is follow-up %s of %s.', r.renter_id, k.c + 1, cardinality(p_days)),
             format('Where they sign: carmacars.ca/account/bookings/%s/sign', r.booking_number)), null, 3) is not null then n := n + 1; end if;
    exception when others then raise warning 'signing_chase %: %', r.booking_number, sqlerrm;   -- one rental never stops the others
    end;
  end loop;
  return n;
end $$;
comment on function app.signing_chase(timestamptz, integer[]) is 'A car that is out with nothing signed for today: the link goes out, then customer service follows up (REQ-1565).';
revoke all on function app.signing_chase(timestamptz, integer[]) from public, anon, authenticated;
grant execute on function app.signing_chase(timestamptz, integer[]) to service_role;

-- one item at a time for a person, this kind too
do $$
declare d text := pg_get_functiondef('app.agent_has_item(text[],timestamptz,timestamptz)'::regprocedure); a text := '^(call|chase|promise|wait):';
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '8025: app.agent_has_item does not hold the text once'; end if;
  execute replace(d, a, '^(call|chase|promise|wait|sign):');
end $$;

-- only the daily rounds fold into the newest one: a hand-back about one person (a signature, work another round passed on) keeps its own To do
do $$
declare d text := pg_get_functiondef('app.agent_round_fold(text)'::regprocedure); a text := $q$and e.source_ref not like 'chase:%'   -- 7876$q$;
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '8025: app.agent_round_fold does not hold the text once'; end if;
  execute replace(d, a, $q$and e.source_ref like p_role || ':%'   -- 8025$q$);
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('carmacars-signing-chase', '47 * * * *', 'select app.signing_chase()');
  end if;
end $$;
