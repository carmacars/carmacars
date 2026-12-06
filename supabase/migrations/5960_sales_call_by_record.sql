-- 5960 (Sales calling; owner Dec 4/5: "I believe that the phone calls for salespeople weren't working because the numbers were
-- hidden. So make sure there's a workaround for that."). A Sales Call or Text button sits on a lead and sends the masked
-- number it was shown plus the lead id. phone_unmask_for (4700) found the number only when that masked text matched the
-- lead's current number or a mask kept for the person; any mismatch (a number edited after the page loaded, a page cached
-- before the mask was kept, a different spelling of the same number) raised "Open the record again and press Call or Text
-- there" and the call never started (BR-455: three 400 answers in a row).
-- Now a lead that the person holds (assigned to them, or claimed by them and the claim is live) gives its own number
-- whatever the masked text says. Nobody gets a number of a lead they do not hold; the browser still never sees it.
-- No applied migration is edited: the function is replaced from its live definition (4700).
set local check_function_bodies = off;

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5960: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.phone_unmask_for(uuid,jsonb,boolean)'::regprocedure,
  $o$  if v_lead is not null then
    select app.phone_e164(l.phone) into v_pick from leads l where l.id = v_lead and app.phone_mask_display(l.phone) = v_masked;
    if v_pick is not null then return v_pick; end if;
  end if;$o$,
  $n$  if v_lead is not null then
    select app.phone_e164(l.phone) into v_pick from leads l where l.id = v_lead and app.phone_mask_display(l.phone) = v_masked;
    if v_pick is not null then return v_pick; end if;
    -- 5960: a lead this person holds gives its number whatever masked text the page sent
    select app.phone_e164(l.phone) into v_pick from leads l
     where l.id = v_lead and (l.assigned_to = p_user
            or exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by = p_user and c.expires_at > now()));
    if v_pick is not null then return v_pick; end if;
  end if;$n$);

revoke all on function app.phone_unmask_for(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function app.phone_unmask_for(uuid, jsonb, boolean) to service_role;
