-- 5290 (R50 hotfix 2, REQ-153). The owner, Nov 28 16:15: "There should be no old refer an owner credits. Also, Karan
-- doesn't qualify for the refer an owner credit thing because he's getting commission on those rentals."
--
-- 1. A referrer who earns a commission on the referred owner's cars earns no refer-an-owner credit (3262, 5250) for that
--    owner. A commission on those cars is either of:
--      a. an owner referral link (0543) from the referrer to the referred owner with a share above 0: the referrer gets a
--         "Referral share" of every rental of the referred owner's cars (Karan's case);
--      b. a staff commission request (0340, owner_recruit_requests) of the referrer's own user for the referred owner that
--         is pending or approved: a flat or percent commission on the owner's cars.
--    app.owner_referral_counts (5250) is replaced: it also says no for these, so app.owner_reward_sync never credits them
--    and the Rewards tab marks them as not counting.
-- 2. Old credits. Every refer-an-owner credit not yet paid out is voided with the reason when its referral was made before
--    the cutoff (Program settings owner_reward_refer_from), it was made before the cutoff, or the referrer earns a
--    commission on the referred owner's cars:
--      - the reward credit (owner_credits, kind reward_credit, status open: not yet on a final statement) becomes waived;
--        its expense in the books (company_expenses) is voided with the reason; its line on the Rewards tab says Voided,
--        with the reason and the amount 0 (the audit log keeps the row before). A draft statement that carried it is
--        built again without it.
--      - the older owner referral credit (0217, owner_referral_credits: a kickback of the first rental), waiting or due,
--        becomes void with the reason.
--    A credit already paid (owner_credits credited on a final statement, owner_referral_credits paid) is never touched.
--    Every change is in audit_log through the audit triggers of these tables (0013, 0217).
-- No applied migration is edited.
set local check_function_bodies = off;

-- ================================================================ 1. a referrer with a commission on the cars
create function app.owner_referral_has_commission(p_referrer uuid, p_referred uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from owner_referral_links k
                  where k.referrer_owner_id = p_referrer and k.referred_owner_id = p_referred and k.share_bps > 0)
      or exists (select 1 from owner_recruit_requests q join owners ro on ro.id = p_referrer
                  where q.owner_id = p_referred and q.staff_id = ro.user_id and q.status in ('pending', 'approved'))
$$;
comment on function app.owner_referral_has_commission(uuid, uuid) is 'REQ-153 (5290): true when the referrer earns a commission on the referred owner''s cars (a referral share link above 0, or a pending or approved staff commission request of the referrer''s user). Such a referrer earns no refer-an-owner credit.';

create or replace function app.owner_referral_counts(p_referrer uuid, p_referred uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.local_date(app.owner_referral_made_at(p_referrer, p_referred)) >= (app.settings()).owner_reward_refer_from, false)
     and not app.owner_referral_has_commission(p_referrer, p_referred)
$$;

-- ================================================================ 2. the credits not paid out
-- run once below; a function so the 99_ test can run it on its own fixtures. Returns how many credits it voided.
create function app.refer_owner_void_old() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_from date := (app.settings()).owner_reward_refer_from;
  v_old text := format('Voided (REQ-153): the referral was made before %s. The refer-an-owner credit is for referrals from then on.', app.fmt_day((app.settings()).owner_reward_refer_from));
  v_comm text := 'Voided (REQ-153): the referrer earns a commission on this owner''s cars, so no refer-an-owner credit.';
  v record;
  r record;
  n integer := 0;
  m integer;
begin
  for v in
    select g.id as ledger_id, g.owner_credit_id, g.expense_id, g.amount_cents,
           case when app.owner_referral_has_commission(g.owner_id, g.ref_key::uuid) then v_comm else v_old end as reason
      from owner_reward_ledger g
      join owner_credits c on c.id = g.owner_credit_id
     where g.kind = 'refer_owner' and c.status = 'open'
       and g.ref_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and (app.local_date(g.created_at) < v_from or not app.owner_referral_counts(g.owner_id, g.ref_key::uuid))
  loop
    update owner_credits set status = 'waived' where id = v.owner_credit_id and status = 'open';
    update company_expenses set voided_at = now(), void_reason = v.reason where id = v.expense_id and voided_at is null;
    update owner_reward_ledger set amount_cents = 0, title = left('Voided: ' || title, 200),
           detail = left(format('%s credit voided. %s', app.fmt_money(v.amount_cents), v.reason), 400)
     where id = v.ledger_id;
    -- a draft statement that carried it is built again without it (a final one never carries an open credit)
    for r in select distinct s.owner_id, s.statement_month from owner_statements s join owner_statement_lines l on l.owner_statement_id = s.id
              where l.owner_credit_id = v.owner_credit_id and s.status = 'draft' loop
      begin
        perform app.build_owner_statement(r.owner_id, r.statement_month, null);
      exception when others then raise warning '5290: draft statement of % for % not built again: %', r.owner_id, r.statement_month, sqlerrm;
      end;
    end loop;
    n := n + 1;
  end loop;
  -- the older owner referral credit (0217): waiting or due
  update owner_referral_credits c set status = 'void', updated_at = now(),
         note = left(case when c.referred_owner_id is not null and app.owner_referral_has_commission(c.referrer_owner_id, c.referred_owner_id) then v_comm else v_old end, 500)
   where c.status in ('waiting', 'due')
     and (app.local_date(c.created_at) < v_from
          or (c.referred_owner_id is not null and not app.owner_referral_counts(c.referrer_owner_id, c.referred_owner_id)));
  get diagnostics m = row_count;
  return n + m;
end $$;
select app.refer_owner_void_old();

revoke all on function app.owner_referral_has_commission(uuid, uuid), app.refer_owner_void_old() from public, anon, authenticated;
grant execute on function app.owner_referral_has_commission(uuid, uuid), app.refer_owner_void_old() to service_role;
