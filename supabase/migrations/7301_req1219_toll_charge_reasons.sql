-- 7301 (REQ-1219 hotfix, Dec 18 2026): live, the first run of app.job_recover_charges opened the pay To do for 34 renter
-- 407 tolls but charged none and said nothing: it only picked notices with the notice attached and a confirmed match, so
-- tolls read from a 407 file without the statement were skipped in silence. Now every renter notice that is due is
-- picked; one without the notice attached, or with a match nobody confirmed, gets the Finance To do with that reason
-- (the Finance agent attaches the 407 statement or confirms the match), and the rest are charged as before.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7301: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
$o$              where tt.matched_to = 'renter' and tt.status = 'matched' and tt.amount_line_item_id is null and tt.document_id is not null
                and not app.toll_dispute_open(tt.id) and bk.status in ('returned', 'closed')
                and (tt.matched_by is not null or tt.match_confidence = 'high')
              group by tt.booking_id
    loop
      begin
        v := app.charge_toll_ticket(r.ids, null, p_now);
        n_tolls := n_tolls + (select count(*) from jsonb_array_elements(v) x where x ->> 'result' = 'charged')::integer;
        v_fail := (select string_agg(distinct x ->> 'reason', '; ') from jsonb_array_elements(v) x where x ->> 'result' <> 'charged');
      exception when others then
        v_fail := sqlerrm;
      end;$o$,
$n$              where tt.matched_to = 'renter' and tt.status = 'matched' and tt.amount_line_item_id is null
                and not app.toll_dispute_open(tt.id) and bk.status in ('returned', 'closed')
              group by tt.booking_id
    loop
      v_fail := null;
      -- REQ-1219 (7301): a notice the job cannot charge is never skipped in silence: Finance gets the reason
      select string_agg(x, '; ') into v_fail from (
        select format('%s notice(s) have no copy of the notice or 407 statement attached (%s): attach it on each notice (Read a notice, or the notice page)',
                      count(*), string_agg(coalesce(tt.notice_number, tt.id::text), ', ' order by tt.occurred_at)) as x
          from toll_tickets tt where tt.id = any (r.ids) and tt.document_id is null having count(*) > 0
        union all
        select format('%s notice(s) are matched to this booking but nobody confirmed the match (%s): confirm it on the notice page (Tie it to its booking)',
                      count(*), string_agg(coalesce(tt.notice_number, tt.id::text), ', ' order by tt.occurred_at))
          from toll_tickets tt where tt.id = any (r.ids) and tt.matched_by is null and coalesce(tt.match_confidence, 'none') <> 'high' having count(*) > 0) q;
      if v_fail is null then
        begin
          v := app.charge_toll_ticket(r.ids, null, p_now);
          n_tolls := n_tolls + (select count(*) from jsonb_array_elements(v) x where x ->> 'result' = 'charged')::integer;
          v_fail := (select string_agg(distinct x ->> 'reason', '; ') from jsonb_array_elements(v) x where x ->> 'result' <> 'charged');
        exception when others then
          v_fail := sqlerrm;
        end;
      end if;$n$);
