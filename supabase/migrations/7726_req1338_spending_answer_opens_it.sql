-- REQ-1338, REQ-653 (Dec 25): the answer about a field driver's spending opens Money you spent, not their home page (7554).
do $$
declare d text := pg_get_functiondef('app.staff_request_path(tasks,uuid)'::regprocedure);
  o text := 'then ''/staff/field/profile'' else ''/staff/field'' end';
begin
  if position(o in d) = 0 then raise exception '7726: the text to change was not found in app.staff_request_path'; end if;
  execute replace(d, o, 'then ''/staff/field/profile'' when t.related_table = ''field_spends'' then ''/staff/field/shifts?tab=money#spending'' else ''/staff/field'' end');
end $$;
