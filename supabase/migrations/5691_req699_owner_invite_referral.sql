-- 5691_req699_owner_invite_referral.sql
-- REQ-699 (owner, Dec 1): "Why is the owner invite link gone? Bring that back. But have it lead to the site but with a tracker
-- of who referred it and make it their lead right away."
-- The link is /r/<code>?to=owner (an owner's referral code from the Rewards page, or a salesperson's code): it kept the code in a
-- cookie, but only the short program form read it; the full application (/list-your-car/apply) did not, so an owner who
-- applied after following a link was nobody's lead. The website now calls this with the cookie's code as soon as the
-- application is in:
--   an owner's code      the application gets a lead (kind owner_program, source referral) with referred_by_owner_id set by the
--                        owner pipeline trigger (0217); the pipeline then makes the referral credit as for any lead.
--   a salesperson's code the application is credited to them as their personal link does (owner_sales_credit, 0340) and
--                        the lead is theirs.
-- It never fails the application, never credits a person for their own application, and the first credit stands.
-- No applied migration is edited.

create function public.server_owner_referral_link(p_application uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  a owner_applications; o owners; v_ref uuid; v_staff uuid; v_lead uuid; v_email text;
begin
  if v_code !~ '^[A-Z0-9]{4,12}$' then return jsonb_build_object('ok', false, 'reason', 'code'); end if;
  select * into a from owner_applications where id = p_application;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'no application'); end if;
  select * into o from owners where id = a.owner_id;
  select id into v_ref from owners where upper(referral_code) = v_code and id <> o.id;
  select sp.user_id into v_staff from staff_profiles sp where upper(sp.referral_code) = v_code and sp.user_id is distinct from o.user_id;
  if v_ref is null and v_staff is null then return jsonb_build_object('ok', false, 'reason', 'unknown code'); end if;
  v_lead := a.lead_id;
  if v_lead is null then
    select lower(btrim(coalesce(o.email, (select u.email from users u where u.id = o.user_id)))) into v_email;
    if v_email is null and nullif(btrim(coalesce(o.phone, '')), '') is null then return jsonb_build_object('ok', false, 'reason', 'no contact'); end if;
    insert into leads (kind, name, email, phone, message, source, status, owner_id, assigned_to, payload)
    values ('owner_program', coalesce(nullif(btrim(o.legal_name), ''), 'Owner applicant'), v_email, nullif(btrim(coalesce(o.phone, '')), ''),
            'Applied through a referral link.', 'referral', 'converted', o.id, v_staff,
            jsonb_build_object('referral_code', v_code, 'application', a.id))
    returning id into v_lead;
    update owner_applications set lead_id = v_lead where id = a.id and lead_id is null;
  elsif v_ref is not null then
    update leads set payload = payload || jsonb_build_object('referral_code', v_code),
                     referred_by_owner_id = coalesce(referred_by_owner_id, v_ref)
     where id = v_lead and kind in ('owner_program', 'owner_recruit');
  end if;
  if v_staff is not null then
    update leads set assigned_to = coalesce(assigned_to, v_staff) where id = v_lead;
    return jsonb_build_object('ok', true, 'lead', v_lead, 'to', 'staff') || app.owner_sales_credit(a.id, v_staff, v_lead, 'link');
  end if;
  return jsonb_build_object('ok', true, 'lead', v_lead, 'to', 'owner');
end $$;
revoke all on function public.server_owner_referral_link(uuid, text) from public, anon, authenticated;
grant execute on function public.server_owner_referral_link(uuid, text) to service_role;
