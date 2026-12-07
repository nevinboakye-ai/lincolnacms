-- 140: LACMS Winter Social portal (winter-social.html) and the Winter Treasure Hunt
--
-- The Winter Social (Wednesday 9 December 2026, LMS0008, 6.30pm to 9.30pm) gets its own portal, and on the Tuesday
-- before it the LACMS Winter Treasure Hunt runs through the same page. Everything here is open to people without an
-- account, the same way the Unity Cup and LACMS Wrapped are.
--
-- What is in here
--   ws_settings      one row: when the hunt opens and closes, the event times, when feedback opens, a live
--                    announcement banner, whether the public race board shows, and an optional phase override
--   ws_stages        the hunt: stage 0 is the clue people get when they sign up; stages 1 to 6 are the six places
--                    with a printed QR strip. Each stage has a secret that only its printed QR code carries, the
--                    clue that leads to the NEXT place, a hint, and the key for the encrypted Santa voice file.
--                    THE CLUES AND SECRETS ARE NOT IN THIS FILE: this repository is public, so they are loaded by a
--                    separate private file (winter-hunt-secrets.sql) that the committee runs once in the SQL Editor.
--   ws_players       one row per hunter (name, course, year, university email). Their progress is "stage".
--   ws_checkins      every arrival at a place, with the photo they took there (private bucket "winter-hunt")
--   ws_games         the games on the night (musical chairs, karaoke, charades, sip & paint, FIFA, best festive fit)
--   ws_nominees      who can be voted for in each game. Paintings can be entered by attendees with a photo
--                    (public bucket "winter-paint", shown only once the committee approves them)
--   ws_votes         one vote per phone per game (the phone's random key is stored scrambled)
--   ws_feedback      the after-event feedback form, one per phone
--   + tracked QR codes in the QR studio (Dashboard -> QR codes) for the poster, the door and the donation table,
--     so their scans are counted like every other LACMS code. The six location strips are added by the private file.
--   + a Hub Access feature "dash_winter" for the committee HQ (winter-social-hq.html); the president always has it.
--
-- Privacy
--   * Hunters give their name, course, year and university email so the committee can contact the winner. The
--     public race board only ever shows a first name and course. Photos are private: only the committee can see them.
--   * Votes and feedback are anonymous: they are saved against a scrambled phone key, never a name.
--   * Dashboard -> Winter Social HQ -> Settings has "Tidy up" to delete the hunt's personal data and photos once the
--     prize has been handed over.
--
-- Needs 060 (Hub Access), 102 (QR codes) and 025 (is_president). Safe to run more than once.

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Tables
create table if not exists public.ws_settings (
  id int primary key default 1 check (id = 1),
  hunt_opens_at timestamptz not null default '2026-12-08 09:00:00 Europe/London',
  hunt_closes_at timestamptz not null default '2026-12-08 21:00:00 Europe/London',
  hunt_paused boolean not null default false,
  event_starts_at timestamptz not null default '2026-12-09 18:30:00 Europe/London',
  event_ends_at timestamptz not null default '2026-12-09 21:30:00 Europe/London',
  feedback_opens_at timestamptz not null default '2026-12-09 20:30:00 Europe/London',
  phase_override text check (phase_override is null or phase_override in ('promo', 'hunt', 'live', 'after')),
  announcement text check (announcement is null or char_length(announcement) <= 160),
  public_race boolean not null default true,
  hint_wait_minutes int not null default 4 check (hint_wait_minutes between 0 and 60),
  photo_required boolean not null default true,
  salt text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  updated_at timestamptz not null default now()
);
insert into public.ws_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.ws_stages (
  stage int primary key check (stage between 0 and 6),
  place text not null check (char_length(place) between 1 and 80),
  clue_title text check (clue_title is null or char_length(clue_title) <= 80),
  clue text check (clue is null or char_length(clue) <= 2000),
  hint text check (hint is null or char_length(hint) <= 400),
  secret text unique check (secret is null or secret ~ '^[a-z0-9]{10,40}$'),
  audio_key text check (audio_key is null or audio_key ~ '^[A-Za-z0-9_-]{20,64}$'),
  updated_at timestamptz not null default now()
);
-- The places only (no clues): the private file fills in the rest.
insert into public.ws_stages (stage, place) values
  (0, 'Start: a hunt poster'),
  (1, 'Arts Bridge: the first noticeboard'),
  (2, 'Alfred Tennyson Building: the lift'),
  (3, 'Minerva Building: the dining room booth'),
  (4, 'Library: second floor, by the new computers'),
  (5, 'Towers: upstairs by the darts'),
  (6, 'Medical School: fourth floor, under the side desks (the gift card)')
on conflict (stage) do nothing;

create table if not exists public.ws_players (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  name text not null check (char_length(name) between 2 and 60),
  course text not null check (char_length(course) between 2 and 60),
  year_group text not null check (char_length(year_group) between 1 and 30),
  email text not null check (char_length(email) <= 254),
  email_norm text not null unique,
  stage int not null default 0 check (stage between 0 and 6),
  stage_at timestamptz not null default now(),
  hints int[] not null default '{}',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  finish_position int,
  flagged boolean not null default false,
  note text check (note is null or char_length(note) <= 300),
  colour int not null default floor(random() * 8)::int
);
create index if not exists ws_players_progress on public.ws_players (stage desc, stage_at);

create table if not exists public.ws_checkins (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.ws_players (id) on delete cascade,
  stage int not null check (stage between 1 and 6),
  photo_path text unique,
  status text not null default 'ok' check (status in ('ok', 'rejected')),
  created_at timestamptz not null default now(),
  unique (player_id, stage)
);
create index if not exists ws_checkins_recent on public.ws_checkins (created_at desc);

create table if not exists public.ws_games (
  key text primary key check (key ~ '^[a-z0-9_]{2,30}$'),
  title text not null check (char_length(title) between 1 and 40),
  emoji text check (emoji is null or char_length(emoji) <= 8),
  blurb text check (blurb is null or char_length(blurb) <= 160),
  kind text not null default 'vote' check (kind in ('vote', 'judged')),
  status text not null default 'soon' check (status in ('soon', 'live', 'closed', 'revealed')),
  attendee_entries boolean not null default false,
  winner_nominee uuid,
  winner_text text check (winner_text is null or char_length(winner_text) <= 80),
  runner_up_text text check (runner_up_text is null or char_length(runner_up_text) <= 80),
  revealed_at timestamptz,
  sort int not null default 0
);
insert into public.ws_games (key, title, emoji, blurb, kind, attendee_entries, sort) values
  ('musical_chairs', 'Musical Chairs', '🪑', 'When the music stops, so does your excuse. Last one sitting takes it.', 'judged', false, 1),
  ('karaoke', 'Karaoke', '🎤', 'Vote for the voice (or the confidence) that stole the night.', 'vote', false, 2),
  ('charades', 'Charades', '🎭', 'No words, all drama. The winning team is crowned here.', 'judged', false, 3),
  ('sip_paint', 'Sip & Paint', '🎨', 'Best painting of the night. Enter yours with a photo, then vote.', 'vote', true, 4),
  ('fifa', 'FIFA Tournament', '🎮', 'Bragging rights on the line. One champion, zero excuses.', 'judged', false, 5),
  ('festive_fit', 'Best Festive Fit', '🧣', 'Christmas jumpers, sparkle, full Santa: who dressed the part?', 'vote', false, 6)
on conflict (key) do nothing;

create table if not exists public.ws_nominees (
  id uuid primary key default gen_random_uuid(),
  game_key text not null references public.ws_games (key) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  sub text check (sub is null or char_length(sub) <= 80),
  photo_path text check (photo_path is null or photo_path ~ '^p/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'),
  status text not null default 'approved' check (status in ('pending', 'approved', 'hidden')),
  source text not null default 'committee' check (source in ('committee', 'attendee')),
  entry_key text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ws_nominees_game on public.ws_nominees (game_key, status, sort, created_at);
create unique index if not exists ws_nominees_one_entry on public.ws_nominees (game_key, entry_key) where entry_key is not null;

do $$ begin
  alter table public.ws_games add constraint ws_games_winner_fk foreign key (winner_nominee) references public.ws_nominees (id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.ws_votes (
  game_key text not null references public.ws_games (key) on delete cascade,
  voter_hash text not null,
  nominee_id uuid not null references public.ws_nominees (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (game_key, voter_hash)
);
create index if not exists ws_votes_nominee on public.ws_votes (nominee_id);

create table if not exists public.ws_feedback (
  id uuid primary key default gen_random_uuid(),
  voter_hash text not null unique,
  overall int not null check (overall between 1 and 5),
  ratings jsonb not null default '{}'::jsonb check (jsonb_typeof(ratings) = 'object' and pg_column_size(ratings) < 4000),
  favourite text check (favourite is null or char_length(favourite) <= 40),
  again text check (again is null or again in ('yes', 'maybe', 'no')),
  member_status text check (member_status is null or member_status in ('member', 'not_member', 'unsure')),
  best text check (best is null or char_length(best) <= 500),
  improve text check (improve is null or char_length(improve) <= 500),
  next_idea text check (next_idea is null or char_length(next_idea) <= 300),
  created_at timestamptz not null default now()
);

alter table public.ws_settings enable row level security;
alter table public.ws_stages enable row level security;
alter table public.ws_players enable row level security;
alter table public.ws_checkins enable row level security;
alter table public.ws_games enable row level security;
alter table public.ws_nominees enable row level security;
alter table public.ws_votes enable row level security;
alter table public.ws_feedback enable row level security;
revoke all on public.ws_settings, public.ws_stages, public.ws_players, public.ws_checkins, public.ws_games,
  public.ws_nominees, public.ws_votes, public.ws_feedback from anon, authenticated;
-- (no policies on purpose: only the functions below read or change these tables)

-- ---------------------------------------------------------------------
-- 2. Who runs it: Hub Access -> "Dashboard: Winter Social HQ" (closed by default; the president always can)
do $$
declare
  names text;
begin
  select string_agg(quote_literal(f), ', ') into names
  from (
    select feature as f from public.hub_access_rules
    union
    select 'dash_winter'
  ) x;
  alter table public.hub_access_rules drop constraint if exists hub_access_rules_feature_check;
  execute 'alter table public.hub_access_rules add constraint hub_access_rules_feature_check check (feature in (' || names || '))';
end;
$$;

insert into public.hub_access_rules (feature, allow_members, allow_professionals, member_types, courses, titles, blocked_display)
values ('dash_winter', true, false, array['executive_committee'], null, null, 'hidden')
on conflict (feature) do nothing;

create or replace function public.ws_can_manage()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.is_president(), false) or coalesce(public.has_hub_access('dash_winter'), false);
$$;
revoke all on function public.ws_can_manage() from public, anon;
grant execute on function public.ws_can_manage() to authenticated;

create or replace function public.ws__require_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.ws_can_manage() then raise exception 'Not allowed.' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.ws__require_admin() from public, anon;

-- ---------------------------------------------------------------------
-- 3. Helpers (not callable by the public)
create or replace function public.ws__hash(p text)
returns text
language sql
stable
security definer
set search_path = public, extensions
as $$
  select encode(extensions.digest(coalesce(p, '') || (select s.salt from public.ws_settings s where s.id = 1), 'sha256'), 'hex');
$$;
revoke all on function public.ws__hash(text) from public, anon, authenticated;

-- A phone's random key (made by the page, kept in the browser) must look like one.
create or replace function public.ws__key_ok(p text)
returns boolean
language sql
immutable
as $$ select p is not null and p ~ '^[A-Za-z0-9_-]{16,64}$'; $$;
revoke all on function public.ws__key_ok(text) from public, anon, authenticated;

create or replace function public.ws__player(p_token text)
returns public.ws_players
language sql
stable
security definer
set search_path = public
as $$
  select * from public.ws_players p where public.ws__key_ok(p_token) and p.token_hash = public.ws__hash('player:' || p_token);
$$;
revoke all on function public.ws__player(text) from public, anon, authenticated;

create or replace function public.ws__first_name(p text)
returns text
language sql
immutable
as $$ select initcap(split_part(btrim(coalesce(p, '')), ' ', 1)); $$;
revoke all on function public.ws__first_name(text) from public, anon, authenticated;

create or replace function public.ws__hunt_live()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not s.hunt_paused and now() >= s.hunt_opens_at and now() < s.hunt_closes_at from public.ws_settings s where s.id = 1;
$$;
revoke all on function public.ws__hunt_live() from public, anon, authenticated;

create or replace function public.ws__claimed()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('name', public.ws__first_name(p.name), 'course', p.course, 'at', p.finished_at)
  from public.ws_players p where p.finish_position = 1 limit 1;
$$;
revoke all on function public.ws__claimed() from public, anon, authenticated;

-- What a hunter sees for their current stage: the clue that leads to the next place (or the victory note at the end).
create or replace function public.ws__my_hunt(p public.ws_players)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  st public.ws_stages; s public.ws_settings; wait_s int;
begin
  select * into s from public.ws_settings where id = 1;
  select * into st from public.ws_stages where stage = p.stage;
  wait_s := greatest(0, (s.hint_wait_minutes * 60) - extract(epoch from (now() - p.stage_at))::int);
  return jsonb_build_object(
    'name', public.ws__first_name(p.name),
    'stage', p.stage,
    'stage_at', p.stage_at,
    'started_at', p.started_at,
    'finished_at', p.finished_at,
    'position', p.finish_position,
    'clue_title', st.clue_title,
    'clue', st.clue,
    'audio', case when st.audio_key is not null then jsonb_build_object('file', 'Media/winter-social/voice/s' || p.stage || '.bin', 'key', st.audio_key) else null end,
    'hint', case when p.stage = any (p.hints) then st.hint else null end,
    'has_hint', st.hint is not null and p.stage < 6,
    'hint_in', case when p.stage = any (p.hints) then 0 else wait_s end,
    'places_done', coalesce((select jsonb_agg(x.place order by x.stage) from public.ws_stages x where x.stage between 1 and p.stage), '[]'::jsonb),
    'flagged', p.flagged
  );
end;
$$;
revoke all on function public.ws__my_hunt(public.ws_players) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. The public page: one call returns everything the portal shows
create or replace function public.ws_state(p_token text default null, p_voter text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s public.ws_settings; me public.ws_players; vh text; games jsonb; race jsonb; total int; finished int;
begin
  select * into s from public.ws_settings where id = 1;
  if p_token is not null then me := public.ws__player(p_token); end if;
  if public.ws__key_ok(p_voter) then vh := public.ws__hash('voter:' || p_voter); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'key', g.key, 'title', g.title, 'emoji', g.emoji, 'blurb', g.blurb, 'kind', g.kind, 'status', g.status,
      'entries', g.attendee_entries,
      'nominees', case when g.kind = 'vote' then coalesce((
          select jsonb_agg(jsonb_build_object('id', n.id, 'label', n.label, 'sub', n.sub, 'photo', n.photo_path,
                   'votes', case when g.status = 'revealed' then (select count(*) from public.ws_votes v where v.nominee_id = n.id) else null end)
                 order by n.sort, n.created_at)
          from public.ws_nominees n where n.game_key = g.key and n.status = 'approved'), '[]'::jsonb) else '[]'::jsonb end,
      'total_votes', case when g.status = 'revealed' then (select count(*) from public.ws_votes v where v.game_key = g.key) else null end,
      'my_vote', case when vh is null then null else (select v.nominee_id from public.ws_votes v where v.game_key = g.key and v.voter_hash = vh) end,
      'my_entry', case when vh is null or not g.attendee_entries then null else (
          select jsonb_build_object('id', n.id, 'status', n.status, 'label', n.label) from public.ws_nominees n where n.game_key = g.key and n.entry_key = vh) end,
      'winner', case when g.status = 'revealed' then jsonb_build_object(
          'text', coalesce(g.winner_text, (select n.label from public.ws_nominees n where n.id = g.winner_nominee)),
          'sub', (select n.sub from public.ws_nominees n where n.id = g.winner_nominee),
          'photo', (select n.photo_path from public.ws_nominees n where n.id = g.winner_nominee),
          'runner_up', g.runner_up_text, 'at', g.revealed_at) else null end
    ) order by g.sort), '[]'::jsonb)
  into games from public.ws_games g;

  select count(*), count(*) filter (where p.finished_at is not null) into total, finished from public.ws_players p where not p.flagged;
  if s.public_race then
    select coalesce(jsonb_agg(r order by (r ->> 'stage')::int desc, (r ->> 'pos')::int nulls last, r ->> 'at'), '[]'::jsonb) into race
    from (
      select jsonb_build_object('n', public.ws__first_name(p.name), 'c', p.course, 'stage', p.stage, 'at', p.stage_at,
                                'pos', p.finish_position, 'col', p.colour, 'me', (me.id is not null and p.id = me.id)) as r
      from public.ws_players p where not p.flagged
      order by p.stage desc, p.finish_position nulls last, p.stage_at
      limit 40
    ) x;
  end if;

  return jsonb_build_object(
    'now', now(),
    'settings', jsonb_build_object(
      'hunt_opens_at', s.hunt_opens_at, 'hunt_closes_at', s.hunt_closes_at, 'hunt_paused', s.hunt_paused,
      'event_starts_at', s.event_starts_at, 'event_ends_at', s.event_ends_at, 'feedback_opens_at', s.feedback_opens_at,
      'phase', s.phase_override, 'announcement', s.announcement, 'public_race', s.public_race,
      'photo_required', s.photo_required, 'hint_wait', s.hint_wait_minutes),
    'hunt', jsonb_build_object('live', public.ws__hunt_live(), 'players', total, 'finished', finished,
      'claimed', public.ws__claimed(), 'stops', (select count(*) from public.ws_stages where stage between 1 and 6),
      'ready', (select count(*) = 7 from public.ws_stages where clue is not null)),
    'race', race,
    'me', case when me.id is null then null else public.ws__my_hunt(me) end,
    'games', games,
    'feedback_done', vh is not null and exists (select 1 from public.ws_feedback f where f.voter_hash = vh)
  );
end;
$$;
revoke all on function public.ws_state(text, text) from public;
grant execute on function public.ws_state(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. The hunt
-- Join: name, course, year and a University of Lincoln email. Returns the hunter's private key (kept on their phone).
create or replace function public.ws_hunt_join(p_name text, p_course text, p_year text, p_email text, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  nm text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  co text := btrim(coalesce(p_course, ''));
  yr text := btrim(coalesce(p_year, ''));
  em text := lower(btrim(coalesce(p_email, '')));
  norm text;
  me public.ws_players;
begin
  if not public.ws__key_ok(p_token) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  if char_length(nm) < 2 or char_length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  if char_length(co) < 2 or char_length(co) > 60 then return jsonb_build_object('ok', false, 'error', 'course'); end if;
  if char_length(yr) < 1 or char_length(yr) > 30 then return jsonb_build_object('ok', false, 'error', 'year'); end if;
  if em !~ '^[a-z0-9._%+-]+@(students\.)?lincoln\.ac\.uk$' then return jsonb_build_object('ok', false, 'error', 'email'); end if;
  if not public.ws__hunt_live() then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if (select count(*) from public.ws_stages where clue is not null) < 7 then return jsonb_build_object('ok', false, 'error', 'not_ready'); end if;
  norm := split_part(split_part(em, '@', 1), '+', 1) || '@' || split_part(em, '@', 2);
  if exists (select 1 from public.ws_players p where p.email_norm = norm) then
    return jsonb_build_object('ok', false, 'error', 'already_joined');
  end if;
  insert into public.ws_players (token_hash, name, course, year_group, email, email_norm)
  values (public.ws__hash('player:' || p_token), nm, co, yr, em, norm)
  returning * into me;
  return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_join(text, text, text, text, text) from public;
grant execute on function public.ws_hunt_join(text, text, text, text, text) to anon, authenticated;

-- Carry on with a new phone (or after clearing the browser): the same email and the same first name.
create or replace function public.ws_hunt_resume(p_email text, p_name text, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  em text := lower(btrim(coalesce(p_email, '')));
  norm text; me public.ws_players;
begin
  if not public.ws__key_ok(p_token) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  norm := split_part(split_part(em, '@', 1), '+', 1) || '@' || split_part(em, '@', 2);
  select * into me from public.ws_players p where p.email_norm = norm;
  if me.id is null or lower(public.ws__first_name(me.name)) <> lower(public.ws__first_name(p_name)) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  update public.ws_players set token_hash = public.ws__hash('player:' || p_token) where id = me.id returning * into me;
  return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_resume(text, text, text) from public;
grant execute on function public.ws_hunt_resume(text, text, text) to anon, authenticated;

-- A scanned strip: is this the hunter's next stop? (Nothing is saved: the photo comes next.)
create or replace function public.ws_hunt_scan(p_token text, p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me public.ws_players; st public.ws_stages; s public.ws_settings;
begin
  select * into s from public.ws_settings where id = 1;
  select * into st from public.ws_stages x where x.secret = lower(btrim(coalesce(p_secret, ''))) and x.stage between 1 and 6;
  if st.stage is null then return jsonb_build_object('ok', false, 'error', 'unknown'); end if;
  me := public.ws__player(p_token);
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'no_player', 'stage', st.stage); end if;
  if me.stage >= st.stage then return jsonb_build_object('ok', true, 'status', 'done', 'stage', st.stage, 'me', public.ws__my_hunt(me)); end if;
  if st.stage > me.stage + 1 then return jsonb_build_object('ok', true, 'status', 'ahead', 'stage', st.stage, 'mine', me.stage); end if;
  if not public.ws__hunt_live() then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  return jsonb_build_object('ok', true, 'status', 'next', 'stage', st.stage, 'final', st.stage = 6, 'photo_required', s.photo_required);
end;
$$;
revoke all on function public.ws_hunt_scan(text, text) from public;
grant execute on function public.ws_hunt_scan(text, text) to anon, authenticated;

-- Check in at a place (with the photo already uploaded to winter-hunt/c/<uuid>.jpg). Unlocks the next clue.
create or replace function public.ws_hunt_checkin(p_token text, p_secret text, p_photo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.ws_players; st public.ws_stages; s public.ws_settings; pos int;
begin
  select * into s from public.ws_settings where id = 1;
  select * into st from public.ws_stages x where x.secret = lower(btrim(coalesce(p_secret, ''))) and x.stage between 1 and 6;
  if st.stage is null then return jsonb_build_object('ok', false, 'error', 'unknown'); end if;
  if not public.ws__hunt_live() then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  -- Lock the hunter's row so two quick taps can't check in twice.
  select * into me from public.ws_players p where public.ws__key_ok(p_token) and p.token_hash = public.ws__hash('player:' || p_token) for update;
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'no_player'); end if;
  if me.stage >= st.stage then return jsonb_build_object('ok', true, 'status', 'done', 'me', public.ws__my_hunt(me)); end if;
  if st.stage <> me.stage + 1 then return jsonb_build_object('ok', false, 'error', 'ahead'); end if;
  if p_photo is not null then
    if p_photo !~ '^c/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then return jsonb_build_object('ok', false, 'error', 'bad_photo'); end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'winter-hunt' and o.name = p_photo) then return jsonb_build_object('ok', false, 'error', 'missing_photo'); end if;
    if exists (select 1 from public.ws_checkins c where c.photo_path = p_photo) then return jsonb_build_object('ok', false, 'error', 'bad_photo'); end if;
  elsif s.photo_required then
    return jsonb_build_object('ok', false, 'error', 'photo_needed');
  end if;

  insert into public.ws_checkins (player_id, stage, photo_path) values (me.id, st.stage, p_photo);
  if st.stage = 6 then
    perform pg_advisory_xact_lock(hashtext('ws_finish'));
    select coalesce(max(p.finish_position), 0) + 1 into pos from public.ws_players p where p.finish_position is not null;
    update public.ws_players set stage = 6, stage_at = now(), finished_at = now(), finish_position = pos where id = me.id returning * into me;
  else
    update public.ws_players set stage = st.stage, stage_at = now() where id = me.id returning * into me;
  end if;
  return jsonb_build_object('ok', true, 'status', 'moved', 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_checkin(text, text, text) from public;
grant execute on function public.ws_hunt_checkin(text, text, text) to anon, authenticated;

-- A hint for the current clue, once the hunter has been stuck for a few minutes.
create or replace function public.ws_hunt_hint(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.ws_players; s public.ws_settings;
begin
  select * into s from public.ws_settings where id = 1;
  me := public.ws__player(p_token);
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'no_player'); end if;
  if me.stage >= 6 then return jsonb_build_object('ok', false, 'error', 'finished'); end if;
  if not (me.stage = any (me.hints)) then
    if now() < me.stage_at + make_interval(mins => s.hint_wait_minutes) then return jsonb_build_object('ok', false, 'error', 'too_soon'); end if;
    update public.ws_players set hints = array_append(hints, me.stage) where id = me.id returning * into me;
  end if;
  return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_hint(text) from public;
grant execute on function public.ws_hunt_hint(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. On the night: votes, painting entries and feedback
create or replace function public.ws_vote(p_voter text, p_game text, p_nominee uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.ws_games; vh text;
begin
  if not public.ws__key_ok(p_voter) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  select * into g from public.ws_games where key = p_game;
  if g.key is null or g.kind <> 'vote' then return jsonb_build_object('ok', false, 'error', 'unknown'); end if;
  if g.status <> 'live' then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if not exists (select 1 from public.ws_nominees n where n.id = p_nominee and n.game_key = g.key and n.status = 'approved') then
    return jsonb_build_object('ok', false, 'error', 'unknown');
  end if;
  vh := public.ws__hash('voter:' || p_voter);
  insert into public.ws_votes (game_key, voter_hash, nominee_id) values (g.key, vh, p_nominee)
  on conflict (game_key, voter_hash) do update set nominee_id = excluded.nominee_id, created_at = now();
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_vote(text, text, uuid) from public;
grant execute on function public.ws_vote(text, text, uuid) to anon, authenticated;

create or replace function public.ws_enter(p_voter text, p_game text, p_label text, p_sub text, p_photo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.ws_games; vh text; lb text := btrim(coalesce(p_label, '')); new_id uuid;
begin
  if not public.ws__key_ok(p_voter) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  select * into g from public.ws_games where key = p_game;
  if g.key is null or not g.attendee_entries then return jsonb_build_object('ok', false, 'error', 'unknown'); end if;
  if g.status not in ('soon', 'live') then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if char_length(lb) < 1 or char_length(lb) > 60 then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  if p_photo is null or p_photo !~ '^p/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'winter-paint' and o.name = p_photo) then
    return jsonb_build_object('ok', false, 'error', 'photo');
  end if;
  vh := public.ws__hash('voter:' || p_voter);
  if exists (select 1 from public.ws_nominees n where n.game_key = g.key and n.entry_key = vh) then
    return jsonb_build_object('ok', false, 'error', 'already');
  end if;
  insert into public.ws_nominees (game_key, label, sub, photo_path, status, source, entry_key, sort)
  values (g.key, lb, nullif(left(btrim(coalesce(p_sub, '')), 80), ''), p_photo, 'pending', 'attendee', vh, 100)
  returning id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;
revoke all on function public.ws_enter(text, text, text, text, text) from public;
grant execute on function public.ws_enter(text, text, text, text, text) to anon, authenticated;

create or replace function public.ws_feedback_submit(p_voter text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.ws_settings; vh text; ov int; rt jsonb := '{}'::jsonb; k text; v jsonb;
begin
  select * into s from public.ws_settings where id = 1;
  if not public.ws__key_ok(p_voter) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  if now() < s.feedback_opens_at and coalesce(s.phase_override, '') <> 'after' then return jsonb_build_object('ok', false, 'error', 'not_open'); end if;
  if jsonb_typeof(p) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad'); end if;
  ov := case when (p ->> 'overall') ~ '^[1-5]$' then (p ->> 'overall')::int else null end;
  if ov is null then return jsonb_build_object('ok', false, 'error', 'overall'); end if;
  if jsonb_typeof(p -> 'ratings') = 'object' then
    for k, v in select * from jsonb_each(p -> 'ratings') loop
      if k ~ '^[a-z_]{2,30}$' and v::text ~ '^"?[0-5]"?$' then rt := rt || jsonb_build_object(k, (v #>> '{}')::int); end if;
    end loop;
  end if;
  vh := public.ws__hash('voter:' || p_voter);
  insert into public.ws_feedback (voter_hash, overall, ratings, favourite, again, member_status, best, improve, next_idea)
  values (vh, ov, rt,
    nullif(left(btrim(coalesce(p ->> 'favourite', '')), 40), ''),
    case when p ->> 'again' in ('yes', 'maybe', 'no') then p ->> 'again' else null end,
    case when p ->> 'member' in ('member', 'not_member', 'unsure') then p ->> 'member' else null end,
    nullif(left(btrim(coalesce(p ->> 'best', '')), 500), ''),
    nullif(left(btrim(coalesce(p ->> 'improve', '')), 500), ''),
    nullif(left(btrim(coalesce(p ->> 'next_idea', '')), 300), ''))
  on conflict (voter_hash) do update set overall = excluded.overall, ratings = excluded.ratings, favourite = excluded.favourite,
    again = excluded.again, member_status = excluded.member_status, best = excluded.best, improve = excluded.improve,
    next_idea = excluded.next_idea, created_at = now();
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_feedback_submit(text, jsonb) from public;
grant execute on function public.ws_feedback_submit(text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. Photos
--   winter-hunt   private: anyone can drop a hunt photo in (they can't list or read any); only the committee can see them
--   winter-paint  public: painting entries. Only approved ones are ever shown on the page.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('winter-hunt', 'winter-hunt', false, 8388608, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('winter-paint', 'winter-paint', true, 8388608, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anyone can drop a Winter hunt photo" on storage.objects;
create policy "Anyone can drop a Winter hunt photo"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'winter-hunt' and name ~ '^c/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$');
drop policy if exists "Anyone can drop a Winter painting" on storage.objects;
create policy "Anyone can drop a Winter painting"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'winter-paint' and name ~ '^p/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$');
drop policy if exists "Committee can see Winter Social photos" on storage.objects;
create policy "Committee can see Winter Social photos"
  on storage.objects for select to authenticated
  using (bucket_id in ('winter-hunt', 'winter-paint') and public.ws_can_manage());
drop policy if exists "Committee can remove Winter Social photos" on storage.objects;
create policy "Committee can remove Winter Social photos"
  on storage.objects for delete to authenticated
  using (bucket_id in ('winter-hunt', 'winter-paint') and public.ws_can_manage());

-- ---------------------------------------------------------------------
-- 8. Winter Social HQ (the committee)
create or replace function public.ws_admin_get()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s public.ws_settings;
begin
  perform public.ws__require_admin();
  select * into s from public.ws_settings where id = 1;
  return jsonb_build_object(
    'ok', true,
    'now', now(),
    'settings', to_jsonb(s) - 'salt',
    'hunt_live', public.ws__hunt_live(),
    'stages', coalesce((select jsonb_agg(jsonb_build_object('stage', x.stage, 'place', x.place, 'clue_title', x.clue_title, 'clue', x.clue,
        'hint', x.hint, 'has_secret', x.secret is not null, 'has_audio', x.audio_key is not null,
        'reached', (select count(*) from public.ws_players p where p.stage >= x.stage and not p.flagged)) order by x.stage)
      from public.ws_stages x), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'course', p.course, 'year', p.year_group,
        'email', p.email, 'stage', p.stage, 'stage_at', p.stage_at, 'started_at', p.started_at, 'finished_at', p.finished_at,
        'position', p.finish_position, 'hints', to_jsonb(p.hints), 'flagged', p.flagged, 'note', p.note, 'col', p.colour,
        'checkins', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'stage', c.stage, 'photo', c.photo_path, 'status', c.status, 'at', c.created_at) order by c.stage)
            from public.ws_checkins c where c.player_id = p.id), '[]'::jsonb))
        order by p.stage desc, p.finish_position nulls last, p.stage_at)
      from public.ws_players p), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(jsonb_build_object('key', g.key, 'title', g.title, 'emoji', g.emoji, 'blurb', g.blurb, 'kind', g.kind,
        'status', g.status, 'entries', g.attendee_entries, 'winner_nominee', g.winner_nominee, 'winner_text', g.winner_text,
        'runner_up_text', g.runner_up_text, 'revealed_at', g.revealed_at, 'sort', g.sort,
        'total_votes', (select count(*) from public.ws_votes v where v.game_key = g.key),
        'nominees', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'label', n.label, 'sub', n.sub, 'photo', n.photo_path,
            'status', n.status, 'source', n.source, 'sort', n.sort, 'created_at', n.created_at,
            'votes', (select count(*) from public.ws_votes v where v.nominee_id = n.id)) order by n.sort, n.created_at)
          from public.ws_nominees n where n.game_key = g.key), '[]'::jsonb)) order by g.sort)
      from public.ws_games g), '[]'::jsonb),
    'feedback', jsonb_build_object(
      'count', (select count(*) from public.ws_feedback),
      'overall', (select round(avg(f.overall)::numeric, 2) from public.ws_feedback f),
      'list', coalesce((select jsonb_agg(to_jsonb(f) - 'voter_hash' order by f.created_at desc) from public.ws_feedback f), '[]'::jsonb)),
    'qr', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'code', q.code, 'scans', q.scan_count, 'last', q.last_scan_at, 'active', q.is_active) order by q.name)
      from public.qr_codes q where q.code like 'ws%'), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.ws_admin_get() from public, anon;
grant execute on function public.ws_admin_get() to authenticated;

create or replace function public.ws_admin_save_settings(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ws__require_admin();
  update public.ws_settings set
    hunt_opens_at = coalesce((p ->> 'hunt_opens_at')::timestamptz, hunt_opens_at),
    hunt_closes_at = coalesce((p ->> 'hunt_closes_at')::timestamptz, hunt_closes_at),
    hunt_paused = coalesce((p ->> 'hunt_paused')::boolean, hunt_paused),
    event_starts_at = coalesce((p ->> 'event_starts_at')::timestamptz, event_starts_at),
    event_ends_at = coalesce((p ->> 'event_ends_at')::timestamptz, event_ends_at),
    feedback_opens_at = coalesce((p ->> 'feedback_opens_at')::timestamptz, feedback_opens_at),
    phase_override = case when p ? 'phase' then nullif(p ->> 'phase', '') else phase_override end,
    announcement = case when p ? 'announcement' then nullif(left(btrim(coalesce(p ->> 'announcement', '')), 160), '') else announcement end,
    public_race = coalesce((p ->> 'public_race')::boolean, public_race),
    photo_required = coalesce((p ->> 'photo_required')::boolean, photo_required),
    hint_wait_minutes = coalesce((p ->> 'hint_wait')::int, hint_wait_minutes),
    updated_at = now()
  where id = 1;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_admin_save_settings(jsonb) from public, anon;
grant execute on function public.ws_admin_save_settings(jsonb) to authenticated;

create or replace function public.ws_admin_save_stage(p_stage int, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ws__require_admin();
  update public.ws_stages set
    place = coalesce(nullif(left(btrim(coalesce(p ->> 'place', '')), 80), ''), place),
    clue_title = case when p ? 'clue_title' then nullif(left(btrim(coalesce(p ->> 'clue_title', '')), 80), '') else clue_title end,
    clue = case when p ? 'clue' then nullif(left(btrim(coalesce(p ->> 'clue', '')), 2000), '') else clue end,
    hint = case when p ? 'hint' then nullif(left(btrim(coalesce(p ->> 'hint', '')), 400), '') else hint end,
    -- An edited clue no longer matches the recorded voice, so the voice switches to the phone's own reader.
    audio_key = case when p ? 'clue' and coalesce(p ->> 'clue', '') is distinct from coalesce(clue, '') then null else audio_key end,
    updated_at = now()
  where stage = p_stage;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_admin_save_stage(int, jsonb) from public, anon;
grant execute on function public.ws_admin_save_stage(int, jsonb) to authenticated;

-- flag / unflag (hide from the race), note, set stage by hand, delete
create or replace function public.ws_admin_player(p_id uuid, p_action text, p_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.ws_players; files jsonb;
begin
  perform public.ws__require_admin();
  select * into me from public.ws_players where id = p_id;
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_action = 'flag' then update public.ws_players set flagged = true where id = p_id;
  elsif p_action = 'unflag' then update public.ws_players set flagged = false where id = p_id;
  elsif p_action = 'note' then update public.ws_players set note = nullif(left(btrim(coalesce(p_value, '')), 300), '') where id = p_id;
  elsif p_action = 'stage' and p_value ~ '^[0-5]$' then
    delete from public.ws_checkins where player_id = p_id and stage > p_value::int;
    update public.ws_players set stage = p_value::int, stage_at = now(), finished_at = null, finish_position = null where id = p_id;
  elsif p_action = 'delete' then
    select coalesce(jsonb_agg(c.photo_path), '[]'::jsonb) into files from public.ws_checkins c where c.player_id = p_id and c.photo_path is not null;
    delete from public.ws_players where id = p_id;
    return jsonb_build_object('ok', true, 'files', files);
  else
    return jsonb_build_object('ok', false, 'error', 'action');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_admin_player(uuid, text, text) from public, anon;
grant execute on function public.ws_admin_player(uuid, text, text) to authenticated;

create or replace function public.ws_admin_checkin(p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ws__require_admin();
  if p_status not in ('ok', 'rejected') then return jsonb_build_object('ok', false); end if;
  update public.ws_checkins set status = p_status where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_admin_checkin(uuid, text) from public, anon;
grant execute on function public.ws_admin_checkin(uuid, text) to authenticated;

create or replace function public.ws_admin_save_game(p_key text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.ws_games; new_status text;
begin
  perform public.ws__require_admin();
  select * into g from public.ws_games where key = p_key;
  if g.key is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  new_status := coalesce(p ->> 'status', g.status);
  if new_status not in ('soon', 'live', 'closed', 'revealed') then return jsonb_build_object('ok', false, 'error', 'status'); end if;
  update public.ws_games set
    title = coalesce(nullif(left(btrim(coalesce(p ->> 'title', '')), 40), ''), title),
    blurb = case when p ? 'blurb' then nullif(left(btrim(coalesce(p ->> 'blurb', '')), 160), '') else blurb end,
    emoji = case when p ? 'emoji' then nullif(left(btrim(coalesce(p ->> 'emoji', '')), 8), '') else emoji end,
    kind = case when p ->> 'kind' in ('vote', 'judged') then p ->> 'kind' else kind end,
    attendee_entries = coalesce((p ->> 'entries')::boolean, attendee_entries),
    status = new_status,
    winner_nominee = case when p ? 'winner_nominee' then nullif(p ->> 'winner_nominee', '')::uuid else winner_nominee end,
    winner_text = case when p ? 'winner_text' then nullif(left(btrim(coalesce(p ->> 'winner_text', '')), 80), '') else winner_text end,
    runner_up_text = case when p ? 'runner_up_text' then nullif(left(btrim(coalesce(p ->> 'runner_up_text', '')), 80), '') else runner_up_text end,
    revealed_at = case when new_status = 'revealed' and g.status <> 'revealed' then now() when new_status <> 'revealed' then null else revealed_at end
  where key = p_key;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_admin_save_game(text, jsonb) from public, anon;
grant execute on function public.ws_admin_save_game(text, jsonb) to authenticated;

create or replace function public.ws_admin_save_nominee(p_id uuid, p_game text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lb text := btrim(coalesce(p ->> 'label', '')); new_id uuid := p_id;
begin
  perform public.ws__require_admin();
  if p_id is null then
    if char_length(lb) < 1 or char_length(lb) > 60 then return jsonb_build_object('ok', false, 'error', 'Give them a name (up to 60 characters).'); end if;
    if not exists (select 1 from public.ws_games where key = p_game) then return jsonb_build_object('ok', false, 'error', 'Unknown game.'); end if;
    insert into public.ws_nominees (game_key, label, sub, status, source, sort)
    values (p_game, lb, nullif(left(btrim(coalesce(p ->> 'sub', '')), 80), ''), 'approved', 'committee',
            coalesce((select max(n.sort) + 1 from public.ws_nominees n where n.game_key = p_game), 1))
    returning id into new_id;
  else
    update public.ws_nominees set
      label = coalesce(nullif(left(lb, 60), ''), label),
      sub = case when p ? 'sub' then nullif(left(btrim(coalesce(p ->> 'sub', '')), 80), '') else sub end,
      status = case when p ->> 'status' in ('pending', 'approved', 'hidden') then p ->> 'status' else status end
    where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;
revoke all on function public.ws_admin_save_nominee(uuid, text, jsonb) from public, anon;
grant execute on function public.ws_admin_save_nominee(uuid, text, jsonb) to authenticated;

create or replace function public.ws_admin_delete_nominee(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  f text;
begin
  perform public.ws__require_admin();
  delete from public.ws_nominees where id = p_id returning photo_path into f;
  return jsonb_build_object('ok', true, 'file', f);
end;
$$;
revoke all on function public.ws_admin_delete_nominee(uuid) from public, anon;
grant execute on function public.ws_admin_delete_nominee(uuid) to authenticated;

-- Reset a game's votes (e.g. after a test run)
create or replace function public.ws_admin_reset_votes(p_game text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ws__require_admin();
  delete from public.ws_votes where game_key = p_game;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_admin_reset_votes(text) from public, anon;
grant execute on function public.ws_admin_reset_votes(text) to authenticated;

-- Tidy up: delete the hunters (names, emails) and their photos once the prize has gone; optionally votes and feedback too.
create or replace function public.ws_admin_tidy(p_what text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  files jsonb := '[]'::jsonb;
begin
  perform public.ws__require_admin();
  if p_what in ('hunt', 'all') then
    select coalesce(jsonb_agg(c.photo_path), '[]'::jsonb) into files from public.ws_checkins c where c.photo_path is not null;
    delete from public.ws_players;
  end if;
  if p_what = 'all' then
    delete from public.ws_votes;
    delete from public.ws_feedback;
  end if;
  return jsonb_build_object('ok', true, 'files', files);
end;
$$;
revoke all on function public.ws_admin_tidy(text) from public, anon;
grant execute on function public.ws_admin_tidy(text) to authenticated;

-- ---------------------------------------------------------------------
-- 9. Tracked QR codes in the QR studio (their scans are counted there and in Winter Social HQ)
insert into public.qr_codes (name, kind, mode, code, payload, design)
values
  ('Winter Social: treasure hunt poster', 'link', 'tracked', 'wsposter', 'https://lincolnacms.uk/winter-social.html?from=poster#hunt',
   '{"fg":"#5b1013","fg2":"#c1272d","gradient":"vertical","bg":"#ffffff","shape":"rounded","eyeFrame":"rounded","eyePupil":"circle","eyeColor":"#5b1013","pupilColor":"#1e7a46","frame":"band","frameColor":"#5b1013","caption":"Begin the hunt","ecc":"Q","margin":2}'::jsonb),
  ('Winter Social: door scanner (welcome)', 'link', 'tracked', 'wsdoor', 'https://lincolnacms.uk/winter-social.html?from=door',
   '{"fg":"#5b1013","fg2":"#c1272d","gradient":"vertical","bg":"#ffffff","shape":"rounded","eyeFrame":"rounded","eyePupil":"circle","eyeColor":"#5b1013","pupilColor":"#1e7a46","frame":"band","frameColor":"#5b1013","caption":"Welcome in","ecc":"Q","margin":2}'::jsonb),
  ('Winter Social: donate to the Sickle Cell Society', 'link', 'tracked', 'wsdonate', 'https://www.justgiving.com/page/lincoln-african-caribbean-medical-society-1?utm_medium=FA&utm_source=CL',
   '{"fg":"#5b1013","fg2":"#c1272d","gradient":"vertical","bg":"#ffffff","shape":"rounded","eyeFrame":"rounded","eyePupil":"circle","eyeColor":"#5b1013","pupilColor":"#d4a62b","frame":"band","frameColor":"#5b1013","caption":"Donate","ecc":"Q","margin":2}'::jsonb),
  ('Winter Social: Instagram story link', 'link', 'tracked', 'wsstory', 'https://lincolnacms.uk/winter-social.html?from=story',
   '{"fg":"#5b1013","bg":"#ffffff","shape":"rounded","eyeFrame":"rounded","eyePupil":"circle","ecc":"M","margin":2}'::jsonb),
  ('Winter Social: portal (general)', 'link', 'tracked', 'wsportal', 'https://lincolnacms.uk/winter-social.html',
   '{"fg":"#5b1013","fg2":"#c1272d","gradient":"vertical","bg":"#ffffff","shape":"rounded","eyeFrame":"rounded","eyePupil":"circle","eyeColor":"#5b1013","pupilColor":"#1e7a46","ecc":"Q","margin":2}'::jsonb)
on conflict (code) do nothing;

commit;
