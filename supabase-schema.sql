-- ============================================================
--  Meshkat's Gaming World — Supabase schema
--  Paste this whole file into Supabase → SQL Editor → Run.
--  Safe to re-run (uses if not exists / create or replace).
-- ============================================================

-- 0. Extensions -------------------------------------------------
create extension if not exists pgcrypto;

-- 1. Profiles ---------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text not null,
  avatar      text not null default '🐉',
  invite_code text not null,
  created_at  timestamptz not null default now()
);
create unique index if not exists profiles_username_key on public.profiles (lower(username));
create unique index if not exists profiles_invite_key   on public.profiles (invite_code);

alter table public.profiles enable row level security;

drop policy if exists "profiles_own_read"   on public.profiles;
drop policy if exists "profiles_own_insert" on public.profiles;
drop policy if exists "profiles_own_update" on public.profiles;

create policy "profiles_own_read"   on public.profiles for select to authenticated using (auth.uid() = id);
create policy "profiles_own_insert" on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "profiles_own_update" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Public-safe view (id, username, avatar only — invite codes stay private)
drop view if exists public.public_profiles;
create view public.public_profiles as
  select id, username, avatar from public.profiles;
grant select on public.public_profiles to authenticated;

-- Display fields are trimmed and length-capped server-side, so a client cannot
-- store a megabyte of text in its own profile row.
create or replace function public.tg_profile_clean()
returns trigger language plpgsql set search_path = public as $$
begin
  new.username := left(btrim(coalesce(new.username, 'Player')), 16);
  if char_length(new.username) < 2 then new.username := 'Player'; end if;
  new.avatar   := left(coalesce(new.avatar, '🐉'), 16);
  return new;
end $$;
drop trigger if exists profile_clean on public.profiles;
create trigger profile_clean before insert or update on public.profiles
  for each row execute function public.tg_profile_clean();

-- 2. Friendships (invite-code only) ----------------------------
create table if not exists public.friendships (
  id         bigserial primary key,
  requester  uuid not null references public.profiles(id) on delete cascade,
  addressee  uuid not null references public.profiles(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  unique (requester, addressee)
);
alter table public.friendships enable row level security;

drop policy if exists "friends_read" on public.friendships;
drop policy if exists "friends_delete" on public.friendships;
create policy "friends_read" on public.friendships for select to authenticated
  using (auth.uid() = requester or auth.uid() = addressee);
create policy "friends_delete" on public.friendships for delete to authenticated
  using (auth.uid() = requester or auth.uid() = addressee);

-- Writes go only through security-definer functions below.
revoke insert, update on public.friendships from authenticated;

-- 3. Groups -----------------------------------------------------
create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 32),
  owner       uuid not null references public.profiles(id) on delete cascade,
  invite_code text not null unique,
  created_at  timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id  uuid not null references public.groups(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.groups enable row level security;
alter table public.group_members enable row level security;

-- Helper: is the caller a member of this group? (security definer avoids RLS recursion)
create or replace function public.is_group_member(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members gm where gm.group_id = gid and gm.user_id = auth.uid());
$$;

drop policy if exists "groups_read"  on public.groups;
drop policy if exists "members_read" on public.group_members;
create policy "groups_read" on public.groups for select to authenticated
  using (public.is_group_member(id) or owner = auth.uid());
create policy "members_read" on public.group_members for select to authenticated
  using (public.is_group_member(group_id));
revoke insert, update, delete on public.groups from authenticated;
revoke insert, update, delete on public.group_members from authenticated;

-- 4. Messages ---------------------------------------------------
create table if not exists public.dm_messages (
  id         bigserial primary key,
  sender     uuid not null references public.profiles(id) on delete cascade,
  recipient  uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists dm_pair_idx on public.dm_messages (sender, recipient, id desc);

create table if not exists public.group_messages (
  id         bigserial primary key,
  group_id   uuid not null references public.groups(id) on delete cascade,
  sender     uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists gm_group_idx on public.group_messages (group_id, id desc);

alter table public.dm_messages enable row level security;
alter table public.group_messages enable row level security;

drop policy if exists "dm_read" on public.dm_messages;
drop policy if exists "dm_send" on public.dm_messages;
create policy "dm_read" on public.dm_messages for select to authenticated
  using (sender = auth.uid() or recipient = auth.uid());
create policy "dm_send" on public.dm_messages for insert to authenticated
  with check (sender = auth.uid());

drop policy if exists "gm_read" on public.group_messages;
drop policy if exists "gm_send" on public.group_messages;
create policy "gm_read" on public.group_messages for select to authenticated
  using (public.is_group_member(group_id));
create policy "gm_send" on public.group_messages for insert to authenticated
  with check (sender = auth.uid() and public.is_group_member(group_id));

-- 5. Signup hook: create a profile automatically ----------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  uname text;
  code  text;
begin
  uname := coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), 'player_' || substr(new.id::text, 1, 6));
  uname := left(uname, 16);
  code  := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.profiles (id, username, avatar, invite_code)
  values (new.id, uname, coalesce(nullif(trim(new.raw_user_meta_data->>'avatar'), ''), '🐉'), code)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 6. RPC: friend operations -------------------------------------
create or replace function public.add_friend_by_code(p_code text)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); target uuid;
begin
  if me is null then return 'auth'; end if;
  select id into target from public.profiles where invite_code = upper(trim(p_code));
  if target is null then return 'not_found'; end if;
  if target = me  then return 'self'; end if;
  if exists (select 1 from public.friendships where requester = me and addressee = target) then
    return 'already';
  end if;
  -- If they already invited me, accept immediately
  if exists (select 1 from public.friendships
             where requester = target and addressee = me and status = 'pending') then
    update public.friendships set status = 'accepted'
      where requester = target and addressee = me;
    return 'accepted';
  end if;
  insert into public.friendships (requester, addressee) values (me, target);
  return 'pending';
end $$;

create or replace function public.respond_friend(p_id bigint, p_accept boolean)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return 'auth'; end if;
  if not exists (select 1 from public.friendships where id = p_id and addressee = me) then
    return 'not_found';
  end if;
  if p_accept then
    update public.friendships set status = 'accepted' where id = p_id;
    return 'accepted';
  end if;
  delete from public.friendships where id = p_id;
  return 'declined';
end $$;

create or replace function public.remove_friend(p_other uuid)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return 'auth'; end if;
  delete from public.friendships
    where (requester = me and addressee = p_other)
       or (requester = p_other and addressee = me);
  return 'ok';
end $$;

-- 7. RPC: groups ------------------------------------------------
create or replace function public.create_group(p_name text)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gid uuid; code text;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if char_length(trim(p_name)) < 2 then raise exception 'name too short'; end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.groups (name, owner, invite_code)
    values (left(trim(p_name), 32), me, code) returning id into gid;
  insert into public.group_members (group_id, user_id) values (gid, me);
  return json_build_object('id', gid, 'name', left(trim(p_name), 32), 'invite_code', code);
end $$;

create or replace function public.join_group_by_code(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g record;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into g from public.groups where invite_code = upper(trim(p_code));
  if g.id is null then return json_build_object('status','not_found'); end if;
  insert into public.group_members (group_id, user_id)
    values (g.id, me) on conflict do nothing;
  return json_build_object('status','ok','id',g.id,'name',g.name);
end $$;

-- 8. RPC: peek a profile by invite code (so the UI can show who you are adding)
create or replace function public.peek_code(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select id, username, avatar into p from public.profiles where invite_code = upper(trim(p_code));
  if p.id is null then return json_build_object('status','not_found'); end if;
  return json_build_object('status','ok','id',p.id,'username',p.username,'avatar',p.avatar);
end $$;

-- 9. Grants for RPCs -------------------------------------------
grant execute on function public.add_friend_by_code(text)      to authenticated;
grant execute on function public.respond_friend(bigint, boolean) to authenticated;
grant execute on function public.remove_friend(uuid)           to authenticated;
grant execute on function public.create_group(text)            to authenticated;
grant execute on function public.join_group_by_code(text)      to authenticated;
grant execute on function public.peek_code(text)               to authenticated;
grant execute on function public.is_group_member(uuid)         to authenticated;

-- 10. Table grants (REQUIRED on newer Supabase projects) --------
-- Some projects do not apply default privileges automatically, which makes
-- every query fail with "permission denied for table ...". These grants are
-- safe: row-level security still decides which ROWS each user may touch.
grant usage on schema public to anon, authenticated;

-- profiles: a player may only ever change their own NAME and AVATAR.
-- Never grant table-wide UPDATE here: that would let anyone set is_pro = true
-- (free PRO) or rewrite their own invite_code / created_at. Column grants stop
-- the request before RLS is even consulted.
revoke insert, update on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (id, username, avatar, invite_code) on public.profiles to authenticated;
grant update (username, avatar) on public.profiles to authenticated;

grant select, delete          on public.friendships  to authenticated;
grant select                  on public.groups        to authenticated;
grant select                  on public.group_members to authenticated;
grant select, insert          on public.dm_messages   to authenticated;
grant select, insert          on public.group_messages to authenticated;
grant select                  on public.public_profiles to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- anon (not signed in) may read nothing except through the API key gate.
revoke all on public.profiles from anon;
revoke all on public.friendships from anon;
revoke all on public.dm_messages from anon;
revoke all on public.group_messages from anon;
revoke all on public.groups from anon;
revoke all on public.group_members from anon;

-- 11. GLOBAL LEADERBOARD (server-validated) --------------------
create table if not exists public.scores (
  id         bigserial primary key,
  game       text not null,
  user_id    uuid references public.profiles(id) on delete set null,
  name       text not null,
  score      integer not null check (score >= 0 and score <= 2000000),
  map        text default '',
  created_at timestamptz not null default now()
);
create index if not exists scores_game_idx on public.scores (game, score desc);
create index if not exists scores_user_idx on public.scores (user_id, created_at desc);

alter table public.scores enable row level security;

-- The leaderboard is read through top_scores() only, so account UUIDs never
-- leak to the browser and no client can write the table directly.
revoke all on public.scores from anon, authenticated;

-- Per-game plausibility limits. Raise max_per_sec if a real record is ever
-- rejected with status "implausible".
create table if not exists public.game_limits (
  game        text primary key,
  max_per_sec integer not null default 5000,
  max_score   integer not null default 2000000,
  min_seconds integer not null default 3
);
alter table public.game_limits enable row level security;
revoke all on public.game_limits from anon, authenticated;

insert into public.game_limits (game) values
  ('flappy'),('runner3d'),('stack'),('shadowduel'),('caveexplorer'),
  ('voidblaster'),('zombieoutbreak'),('skyracer'),('candyrush'),
  ('simplewar'),('moto3d'),('archery'),('chess'),('checkers')
on conflict (game) do nothing;

-- A "run" is opened by the server when the page loads, so the elapsed time used
-- to judge a score is measured by Postgres — the browser cannot fake it.
create table if not exists public.run_sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  game            text not null,
  started_at      timestamptz not null default now(),
  submitted_total integer not null default 0,
  submits         integer not null default 0,
  last_submit     timestamptz
);
create index if not exists run_sessions_user_idx on public.run_sessions (user_id, started_at desc);
alter table public.run_sessions enable row level security;
revoke all on public.run_sessions from anon, authenticated;

create or replace function public.begin_run(p_game text)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid;
begin
  if me is null then return json_build_object('status','auth'); end if;
  if not exists (select 1 from public.game_limits where game = p_game) then
    return json_build_object('status','bad_game');
  end if;
  -- de-duplicate double initialisation from the same page load
  select id into rid from public.run_sessions
    where user_id = me and game = p_game and started_at > now() - interval '2 seconds'
    order by started_at desc limit 1;
  if rid is not null then return json_build_object('status','ok','run', rid); end if;

  delete from public.run_sessions where user_id = me and started_at < now() - interval '6 hours';
  insert into public.run_sessions (user_id, game) values (me, p_game) returning id into rid;
  return json_build_object('status','ok','run', rid);
end $$;
grant execute on function public.begin_run(text) to authenticated;

-- The old 3-argument version must not survive: it trusted the browser.
drop function if exists public.submit_score(text, integer, text);

create or replace function public.submit_score(p_game text, p_score integer,
                                               p_map text default '', p_run uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  s public.run_sessions%rowtype;
  lim public.game_limits%rowtype;
  uname text;
  elapsed numeric;
  budget  bigint;
  day_points bigint;
  day_submits int;
begin
  if me is null then return json_build_object('status','auth'); end if;

  select * into lim from public.game_limits where game = p_game;
  if lim.game is null then return json_build_object('status','bad_game'); end if;
  if p_score is null or p_score < 0 or p_score > lim.max_score then
    return json_build_object('status','bad_score');
  end if;

  -- 1. the score must belong to a run the server itself opened for this player
  if p_run is null then return json_build_object('status','no_run'); end if;
  select * into s from public.run_sessions
    where id = p_run and user_id = me and game = p_game;
  if s.id is null then return json_build_object('status','no_run'); end if;

  -- 2. server-measured duration
  elapsed := extract(epoch from (now() - s.started_at));
  if elapsed < lim.min_seconds then return json_build_object('status','too_soon'); end if;
  if elapsed > 21600          then return json_build_object('status','expired'); end if;

  -- 3. spacing between submissions
  if s.last_submit is not null and s.last_submit > now() - interval '3 seconds' then
    return json_build_object('status','rate');
  end if;

  -- 4. the score cannot exceed a plausible points-per-second rate for the elapsed time
  budget := floor(elapsed * lim.max_per_sec)::bigint;
  if s.submitted_total + p_score > budget then
    return json_build_object('status','implausible');
  end if;

  -- 5. per-account daily ceiling (bounds any farming of many sessions)
  select coalesce(sum(score),0), count(*) into day_points, day_submits
    from public.scores where user_id = me and created_at > now() - interval '1 day';
  if day_submits >= 300 or day_points + p_score > 2000000 then
    return json_build_object('status','daily_cap');
  end if;

  update public.run_sessions
     set submitted_total = submitted_total + p_score,
         submits = submits + 1,
         last_submit = now()
   where id = s.id;

  select username into uname from public.profiles where id = me;
  insert into public.scores (game, user_id, name, score, map)
    values (p_game, me, coalesce(uname, 'Player'), p_score, left(coalesce(p_map, ''), 24));
  return json_build_object('status','ok');
end $$;
grant execute on function public.submit_score(text, integer, text, uuid) to authenticated;

-- Best score per player, ranked (name/score only — no user ids).
create or replace function public.top_scores(p_game text, p_limit integer default 100)
returns table(rank integer, name text, score integer, map text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  with best as (
    select distinct on (coalesce(user_id::text, lower(name)))
      coalesce(user_id::text, lower(name)) as who,
      name, score, map, created_at
    from public.scores
    where game = p_game
    order by coalesce(user_id::text, lower(name)), score desc, created_at asc
  )
  select (row_number() over (order by score desc, created_at asc))::int as rank,
         name, score, map, created_at
  from best
  order by score desc, created_at asc
  limit greatest(1, least(p_limit, 100));
$$;
grant execute on function public.top_scores(text, integer) to anon, authenticated;

-- 12. PRO / STRIPE ---------------------------------------------
alter table public.profiles add column if not exists is_pro    boolean not null default false;
alter table public.profiles add column if not exists pro_until timestamptz;

create table if not exists public.pro_orders (
  id             bigserial primary key,
  user_id        uuid references public.profiles(id) on delete set null,
  stripe_session text unique,
  plan           text,
  amount         integer,
  currency       text,
  status         text not null default 'pending',
  created_at     timestamptz not null default now()
);
alter table public.pro_orders enable row level security;

drop policy if exists "orders_own_read" on public.pro_orders;
create policy "orders_own_read" on public.pro_orders
  for select to authenticated using (auth.uid() = user_id);

revoke insert, update, delete on public.pro_orders from anon, authenticated;
grant select on public.pro_orders to authenticated;

-- Called only by the Stripe webhook using the service_role key.
create or replace function public.grant_pro(p_user uuid, p_days integer default 30)
returns text language plpgsql security definer set search_path = public as $$
begin
  update public.profiles
    set is_pro = true,
        pro_until = greatest(coalesce(pro_until, now()), now()) + (p_days || ' days')::interval
  where id = p_user;
  return 'ok';
end $$;
-- Postgres grants EXECUTE to PUBLIC by default; revoke that too, or any role
-- (including anon) could hand itself PRO.
revoke all on function public.grant_pro(uuid, integer) from public, anon, authenticated;

-- 13. GROUP ROLES (R5 = owner/admin, R4 = member) --------------
alter table public.group_members add column if not exists role integer not null default 4;

-- existing owners become R5
update public.group_members gm
   set role = 5
  from public.groups g
 where g.id = gm.group_id and g.owner = gm.user_id;

create or replace function public.create_group(p_name text)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gid uuid; code text;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if char_length(trim(p_name)) < 2 then raise exception 'name too short'; end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.groups (name, owner, invite_code)
    values (left(trim(p_name), 32), me, code) returning id into gid;
  insert into public.group_members (group_id, user_id, role) values (gid, me, 5);
  return json_build_object('id', gid, 'name', left(trim(p_name), 32), 'invite_code', code);
end $$;

create or replace function public.join_group_by_code(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g record;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into g from public.groups where invite_code = upper(trim(p_code));
  if g.id is null then return json_build_object('status','not_found'); end if;
  insert into public.group_members (group_id, user_id, role)
    values (g.id, me, 4) on conflict do nothing;
  return json_build_object('status','ok','id',g.id,'name',g.name);
end $$;

create or replace function public.peek_group_code(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare g record;
begin
  select id, name into g from public.groups where invite_code = upper(trim(p_code));
  if g.id is null then return json_build_object('status','not_found'); end if;
  return json_build_object('status','ok','id',g.id,'name',g.name);
end $$;

create or replace function public.set_group_role(p_group uuid, p_user uuid, p_role integer)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); myrole integer;
begin
  if me is null then return 'auth'; end if;
  if p_role not in (4,5) then return 'bad_role'; end if;
  select role into myrole from public.group_members where group_id = p_group and user_id = me;
  if myrole is null or myrole < 5 then return 'forbidden'; end if;
  if p_user = me then return 'self'; end if;
  update public.group_members set role = p_role
    where group_id = p_group and user_id = p_user;
  return 'ok';
end $$;

create or replace function public.kick_group_member(p_group uuid, p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); myrole integer;
begin
  if me is null then return 'auth'; end if;
  select role into myrole from public.group_members where group_id = p_group and user_id = me;
  if myrole is null or myrole < 5 then return 'forbidden'; end if;
  if p_user = me then return 'self'; end if;
  delete from public.group_members where group_id = p_group and user_id = p_user;
  return 'ok';
end $$;

grant execute on function public.peek_group_code(text) to authenticated;
grant execute on function public.set_group_role(uuid, uuid, integer) to authenticated;
grant execute on function public.kick_group_member(uuid, uuid) to authenticated;

-- 14. REALTIME — instant push for messages and friend requests --
do $$
begin
  begin
    alter publication supabase_realtime add table public.friendships;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.dm_messages;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.group_messages;
  exception when duplicate_object then null;
  end;
end $$;

-- 15. SUPPORT + FEEDBACK --------------------------------------
-- Anyone (even signed out) can send a message, but only the owner
-- can read them. The owner's email never appears in the website.
create table if not exists public.support_messages (
  id         bigserial primary key,
  user_id    uuid references public.profiles(id) on delete set null,
  name       text not null check (char_length(name) between 1 and 40),
  contact    text check (contact is null or char_length(contact) <= 80),
  kind       text not null default 'service' check (kind in ('service','feedback')),
  game       text,
  rating     integer check (rating is null or (rating between 1 and 5)),
  body       text not null check (char_length(body) between 1 and 2000),
  reply      text,
  status     text not null default 'new' check (status in ('new','read','replied')),
  created_at timestamptz not null default now()
);
create index if not exists support_created_idx on public.support_messages (created_at desc);

alter table public.support_messages enable row level security;

-- Owner identity. Matching on the JWT e-mail alone is spoofable while
-- "Confirm email" is switched off, so bind ownership to a real auth uid
-- stored in a schema no client can reach.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.app_owner (
  singleton boolean primary key default true check (singleton),
  owner_uid uuid not null
);
revoke all on private.app_owner from public, anon, authenticated;

-- >>> REPLACE 'owner@example.com' (twice, below and inside is_owner) WITH THE
-- >>> E-MAIL YOU SIGN UP WITH BEFORE RUNNING THIS FILE.
-- This repository is public, so the real owner address is deliberately kept
-- out of it. Without this step the owner inbox will be locked to nobody.
insert into private.app_owner (singleton, owner_uid)
select true, u.id from auth.users u
 where lower(u.email) = 'owner@example.com'
 limit 1
on conflict (singleton) do update set owner_uid = excluded.owner_uid;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = private, public as $$
  select exists (select 1 from private.app_owner o where o.owner_uid = auth.uid())
      or (not exists (select 1 from private.app_owner)
          and lower(coalesce(auth.jwt() ->> 'email', '')) = 'owner@example.com');
$$;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

drop policy if exists "support_insert" on public.support_messages;
create policy "support_insert" on public.support_messages
  for insert to anon, authenticated with check (true);

drop policy if exists "support_owner_read" on public.support_messages;
create policy "support_owner_read" on public.support_messages
  for select to authenticated using (public.is_owner());

drop policy if exists "support_owner_update" on public.support_messages;
create policy "support_owner_update" on public.support_messages
  for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- Column-level insert: a sender cannot forge user_id, cannot pre-set
-- status/reply, and cannot write an oversized payload.
revoke insert on public.support_messages from anon, authenticated;
grant insert (name, contact, kind, game, rating, body) on public.support_messages to anon, authenticated;
grant select, update on public.support_messages to authenticated;
grant usage, select on sequence public.support_messages_id_seq to anon, authenticated;

create or replace function public.tg_support_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.user_id := auth.uid();       -- real sender, never client-supplied
  new.reply   := null;
  new.status  := 'new';
  return new;
end $$;
drop trigger if exists support_stamp on public.support_messages;
create trigger support_stamp before insert on public.support_messages
  for each row execute function public.tg_support_stamp();

-- ============================================================
--  Done. Next:
--   1. Authentication → Providers → Email: turn OFF "Confirm email"
--      (or keep it on and confirm via the link Supabase sends)
--   2. Project Settings → API: copy "Project URL" and "anon public" key
--      into config.js
-- ============================================================
