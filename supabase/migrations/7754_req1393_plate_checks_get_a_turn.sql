-- 7754 (REQ-1393): the plate checks get their turn in the photo queue.
-- Live, Dec 25: the plate finder was up and no photo was checked. The claim (2530, 5400) gave half of every claim to the studio
-- steps, let the other studio steps fill the rest (kind rank 3) and put plate_auto after them (rank 4). There are always more
-- studio steps due (24) than one run takes (12), so a plate check was never handed out and the photo stayed private.
-- Now a plate check has the rank of the other steps, by its due time, and the studio steps past their half come after them.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7754: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.worker_claim_listing_jobs_pre5370(text, integer, timestamptz)'::regprocedure,
  'when ''plate_auto'' then 4 else 3 end', 'when ''photo_r45'' then 4 else 3 end');

-- the render queue's "ahead": every due step that is not a studio step now comes before the studio steps past their half
select pg_temp.patch_fn('app.photo_claim_ahead(timestamptz)'::regprocedure,
  '(r.k < 3 or (r.k = 3 and r.t <= o.t))', 'r.k is not null');
