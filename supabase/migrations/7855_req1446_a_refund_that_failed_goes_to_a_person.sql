-- REQ-1446 (review of 7852, before the switch can be turned on).
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch of % does not match once', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. A card refund of a deposit that failed or was cancelled is held again, and a person finishes it: they may already have
-- given it back another way (an e-Transfer cannot be recorded against a card deposit), so the checklist never takes it again.
select pg_temp.patch_fn('app.money_auto_deposit_checks(uuid)', $o$    || app.mc('once', 'Never sent by the checklist before'$o$,
  $n$    || app.mc('card_refund_tried', 'No card refund of this deposit has failed or been cancelled: a person finishes that one', not exists (
         select 1 from payments p where p.booking_id = b.id and p.server_action = 'refund_deposit' and p.status in ('failed', 'cancelled')))
    || app.mc('once', 'Never sent by the checklist before'$n$);

-- 2. The processor says a refund failed that the site had already marked failed after no answer (so it was still shown as
-- returned): held again. deposit_refund_put_back does nothing the second time.
select pg_temp.patch_fn('public.server_airwallex_refund_event(jsonb)', $o$    return jsonb_build_object('refund', v_ref, 'unchanged', true);$o$,
  $n$    if v_status = 'failed' and rp.status = 'failed' then perform app.deposit_refund_put_back(rp.id, true); end if;
    return jsonb_build_object('refund', v_ref, 'unchanged', true);$n$);
