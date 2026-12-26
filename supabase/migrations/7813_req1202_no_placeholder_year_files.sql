-- REQ-1202: 7809 left the placeholder year (vehicles.year_approximate) in the public photo file names, in the metadata
-- written inside each file, and in studio jobs made before it.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7813: not exactly once in %: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn(f, $o$app.slugify(concat_ws(' ', v.year::text, v.make, v.model,$o$,
  $n$app.slugify(concat_ws(' ', case when not v.year_approximate then v.year::text end, v.make, v.model,$n$)
  from unnest(array['app.listing_job_context_pre0073(uuid)', 'app.photo_recompose_get(uuid, jsonb)', 'public.cover_name_due(integer)']::regprocedure[]) f;
select pg_temp.patch_fn('app.photo_file_meta(text)'::regprocedure, $o$'year', v.year,$o$, $n$'year', case when not v.year_approximate then v.year end,$n$);
-- jobs made before 7809 keep their own copy of the car's facts (the studio's heading and prompt read it)
update listing_jobs j set input = j.input #- '{r45,car,year}'
  from vehicles v where v.id = j.vehicle_id and v.year_approximate and j.input #> '{r45,car,year}' is not null;
