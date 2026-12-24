-- 7231 (REQ-1190): a per-person daily cap on speech to text clips (the spend rule: one runaway form must not cost money).
-- server_voice_use(p_user, p_cap) counts one clip for today (Toronto) and answers false once the person is over p_cap.
set local check_function_bodies = off;

create table voice_uses (
  user_id uuid not null references users (id) on delete cascade,
  day     date not null,
  n       integer not null default 0,
  primary key (user_id, day)
);
alter table voice_uses enable row level security;
revoke all on voice_uses from public, anon, authenticated;
comment on table voice_uses is 'REQ-1190: speech to text clips per person per Toronto day (the cap). No audio and no words are kept here.';

create function public.server_voice_use(p_user uuid, p_cap integer) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_day date := (now() at time zone 'America/Toronto')::date; v_n integer;
begin
  insert into voice_uses (user_id, day, n) values (p_user, v_day, 1)
    on conflict (user_id, day) do update set n = voice_uses.n + 1 returning n into v_n;
  delete from voice_uses where day < v_day - 7;
  return v_n <= p_cap;
end $$;
revoke all on function public.server_voice_use(uuid, integer) from public, anon, authenticated;
grant execute on function public.server_voice_use(uuid, integer) to service_role;
