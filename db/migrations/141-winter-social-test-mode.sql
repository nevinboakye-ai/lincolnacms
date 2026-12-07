-- 141: Winter Social test mode.
-- Lets the committee run the real treasure hunt on their own phones before it opens: a committee member
-- (signed in, with Winter Social HQ access) starts a "test run", then scans the real printed QR codes, takes
-- photos and opens every scroll, at any time, even while the hunt is closed. Test hunters never count:
-- they're hidden from the public race and the numbers, can't claim the gift card, and HQ marks them "Test".
-- Run after 140-winter-social.sql. Safe to run more than once.

alter table public.ws_players add column if not exists is_test boolean not null default false;

create or replace function public.ws__claimed()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('name', public.ws__first_name(p.name), 'course', p.course, 'at', p.finished_at)
  from public.ws_players p where p.finish_position = 1 and not p.is_test limit 1;
$$;
revoke all on function public.ws__claimed() from public, anon, authenticated;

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
    'position', case when p.is_test and p.finished_at is not null then 1 else p.finish_position end,
    'test', p.is_test,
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
  if not (public.ws__hunt_live() or me.is_test) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  return jsonb_build_object('ok', true, 'status', 'next', 'stage', st.stage, 'final', st.stage = 6, 'photo_required', s.photo_required);
end;
$$;
revoke all on function public.ws_hunt_scan(text, text) from public;
grant execute on function public.ws_hunt_scan(text, text) to anon, authenticated;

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
  -- Lock the hunter's row so two quick taps can't check in twice.
  select * into me from public.ws_players p where public.ws__key_ok(p_token) and p.token_hash = public.ws__hash('player:' || p_token) for update;
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'no_player'); end if;
  if not (public.ws__hunt_live() or me.is_test) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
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
  if st.stage = 6 and me.is_test then
    update public.ws_players set stage = 6, stage_at = now(), finished_at = now() where id = me.id returning * into me;
  elsif st.stage = 6 then
    perform pg_advisory_xact_lock(hashtext('ws_finish'));
    select coalesce(max(p.finish_position), 0) + 1 into pos from public.ws_players p where p.finish_position is not null and not p.is_test;
    update public.ws_players set stage = 6, stage_at = now(), finished_at = now(), finish_position = pos where id = me.id returning * into me;
  else
    update public.ws_players set stage = st.stage, stage_at = now() where id = me.id returning * into me;
  end if;
  return jsonb_build_object('ok', true, 'status', 'moved', 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_checkin(text, text, text) from public;
grant execute on function public.ws_hunt_checkin(text, text, text) to anon, authenticated;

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
        'position', p.finish_position, 'hints', to_jsonb(p.hints), 'flagged', p.flagged, 'test', p.is_test, 'note', p.note, 'col', p.colour,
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


-- ---------------------------------------------------------------------
-- Start a test run (committee only). The key is kept on the tester's phone, like a real hunter's.
create or replace function public.ws_test_join(p_token text, p_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.ws_players; nm text; uid uuid := auth.uid();
begin
  if not public.ws_can_manage() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if not public.ws__key_ok(p_token) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  if (select count(*) from public.ws_stages where clue is not null) < 7 then return jsonb_build_object('ok', false, 'error', 'not_ready'); end if;
  nm := left(coalesce(nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), ''), 'Test Hunter'), 60);
  if char_length(nm) < 2 then nm := 'Test Hunter'; end if;
  insert into public.ws_players (token_hash, name, course, year_group, email, email_norm, is_test, note)
  values (public.ws__hash('player:' || p_token), nm, 'Committee test', 'Test', 'test run', 'test:' || gen_random_uuid(), true,
          'Test run started by ' || coalesce(uid::text, 'the committee'))
  returning * into me;
  return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_test_join(text, text) from public, anon;
grant execute on function public.ws_test_join(text, text) to authenticated;

-- Move a test hunter to any stop (to try a particular scroll), or end the test run.
-- Only works on test hunters, using the key on that phone.
create or replace function public.ws_test_control(p_token text, p_action text, p_stage int default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.ws_players; files jsonb;
begin
  me := public.ws__player(p_token);
  if me.id is null or not me.is_test then return jsonb_build_object('ok', false, 'error', 'not_test'); end if;
  if p_action = 'end' then
    select coalesce(jsonb_agg(c.photo_path), '[]'::jsonb) into files from public.ws_checkins c where c.player_id = me.id and c.photo_path is not null;
    delete from public.ws_players where id = me.id;
    return jsonb_build_object('ok', true, 'files', files);
  elsif p_action = 'stage' then
    if p_stage is null or p_stage < 0 or p_stage > 6 then return jsonb_build_object('ok', false, 'error', 'stage'); end if;
    delete from public.ws_checkins c where c.player_id = me.id and c.stage > p_stage;
    update public.ws_players set stage = p_stage, stage_at = now() - interval '1 hour',
      finished_at = case when p_stage = 6 then now() else null end, hints = '{}'
    where id = me.id returning * into me;
    return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
  end if;
  return jsonb_build_object('ok', false, 'error', 'action');
end;
$$;
revoke all on function public.ws_test_control(text, text, int) from public;
grant execute on function public.ws_test_control(text, text, int) to anon, authenticated;
