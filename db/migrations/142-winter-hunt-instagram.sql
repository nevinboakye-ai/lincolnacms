-- 142: Winter Treasure Hunt entry rule: follow @lincolnacms on Instagram and like the Winter Social post.
-- Instagram doesn't let websites check follows or likes, so hunters give their Instagram username when they join
-- and tick that they've done both. The committee checks the winner's account in Winter Social HQ ("Verify")
-- before handing over the gift card. The post's link is set in HQ -> Settings.
-- Run after 140 and 141. Safe to run more than once.

alter table public.ws_players add column if not exists instagram text check (instagram is null or instagram ~ '^[a-z0-9._]{1,30}$');
alter table public.ws_players add column if not exists ig_verified boolean not null default false;
alter table public.ws_settings add column if not exists ig_post_url text check (ig_post_url is null or (char_length(ig_post_url) <= 300 and ig_post_url ~* '^https://(www\.)?instagram\.com/'));

-- The old join (without Instagram) is replaced, so nobody can skip the rule.
drop function if exists public.ws_hunt_join(text, text, text, text, text);

create or replace function public.ws_hunt_join(p_name text, p_course text, p_year text, p_email text, p_token text, p_instagram text)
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
  ig text := lower(regexp_replace(btrim(coalesce(p_instagram, '')), '^@+|^https?://(www\.)?instagram\.com/|/.*$', '', 'g'));
  me public.ws_players;
begin
  if not public.ws__key_ok(p_token) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  if char_length(nm) < 2 or char_length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  if char_length(co) < 2 or char_length(co) > 60 then return jsonb_build_object('ok', false, 'error', 'course'); end if;
  if char_length(yr) < 1 or char_length(yr) > 30 then return jsonb_build_object('ok', false, 'error', 'year'); end if;
  if ig !~ '^[a-z0-9._]{1,30}$' then return jsonb_build_object('ok', false, 'error', 'instagram'); end if;
  if em !~ '^[a-z0-9._%+-]+@(students\.)?lincoln\.ac\.uk$' then return jsonb_build_object('ok', false, 'error', 'email'); end if;
  if not public.ws__hunt_live() then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if (select count(*) from public.ws_stages where clue is not null) < 7 then return jsonb_build_object('ok', false, 'error', 'not_ready'); end if;
  norm := split_part(split_part(em, '@', 1), '+', 1) || '@' || split_part(em, '@', 2);
  if exists (select 1 from public.ws_players p where p.email_norm = norm) then
    return jsonb_build_object('ok', false, 'error', 'already_joined');
  end if;
  insert into public.ws_players (token_hash, name, course, year_group, email, email_norm, instagram)
  values (public.ws__hash('player:' || p_token), nm, co, yr, em, norm, ig)
  returning * into me;
  return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_join(text, text, text, text, text, text) from public;
grant execute on function public.ws_hunt_join(text, text, text, text, text, text) to anon, authenticated;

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
  elsif p_action = 'verify' then update public.ws_players set ig_verified = true where id = p_id;
  elsif p_action = 'unverify' then update public.ws_players set ig_verified = false where id = p_id;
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
    ig_post_url = case when p ? 'ig_post_url' then nullif(left(btrim(coalesce(p ->> 'ig_post_url', '')), 300), '') else ig_post_url end,
    updated_at = now()
  where id = 1;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ws_admin_save_settings(jsonb) from public, anon;
grant execute on function public.ws_admin_save_settings(jsonb) to authenticated;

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

  select count(*), count(*) filter (where p.finished_at is not null) into total, finished from public.ws_players p where not p.flagged and not p.is_test;
  if s.public_race then
    select coalesce(jsonb_agg(r order by (r ->> 'stage')::int desc, (r ->> 'pos')::int nulls last, r ->> 'at'), '[]'::jsonb) into race
    from (
      select jsonb_build_object('n', public.ws__first_name(p.name), 'c', p.course, 'stage', p.stage, 'at', p.stage_at,
                                'pos', p.finish_position, 'col', p.colour, 'me', (me.id is not null and p.id = me.id)) as r
      from public.ws_players p where not p.flagged and (not p.is_test or p.id = me.id)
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
      'photo_required', s.photo_required, 'hint_wait', s.hint_wait_minutes,
      'ig_post_url', s.ig_post_url),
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
        'reached', (select count(*) from public.ws_players p where p.stage >= x.stage and not p.flagged and not p.is_test)) order by x.stage)
      from public.ws_stages x), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'course', p.course, 'year', p.year_group,
        'email', p.email, 'stage', p.stage, 'stage_at', p.stage_at, 'started_at', p.started_at, 'finished_at', p.finished_at,
        'position', p.finish_position, 'hints', to_jsonb(p.hints), 'flagged', p.flagged, 'test', p.is_test, 'instagram', p.instagram, 'ig_verified', p.ig_verified, 'note', p.note, 'col', p.colour,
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
