-- REQ-1202: a placeholder model year never reaches photo names or the studio's car facts.
begin;
do $$
declare v_car uuid; v_year int;
begin
  select id, year into v_car, v_year from vehicles where year is not null order by created_at, id limit 1;
  update vehicles set year_approximate = true where id = v_car;
  if app.photo_alt_text(v_car, 'left') like '%' || v_year || '%' then raise exception 'placeholder year in alt text'; end if;
  if app.photo_r45_car(v_car) ? 'year' then raise exception 'placeholder year in studio car facts'; end if;
  update vehicles set year_approximate = false where id = v_car;
  if app.photo_alt_text(v_car, 'left') not like v_year || ' %' then raise exception 'real year missing from alt text'; end if;
  if (app.photo_r45_car(v_car) ->> 'year')::int is distinct from v_year then raise exception 'real year missing from car facts'; end if;
end $$;
rollback;
