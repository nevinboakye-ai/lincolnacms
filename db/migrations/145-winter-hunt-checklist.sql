-- 145: Winter Treasure Hunt becomes a checklist.
-- Hunters can start at any of the six strips and check them off in any order. Every scan checks off that stop and
-- opens the scroll for the hunter's next unchecked stop, going round the ring Medical School -> Arts Bridge -> ATB ->
-- Minerva -> Library -> Towers -> back round. Signing up from the link or a poster gives the Medical School scroll first.
-- Once all six are checked off, the last scroll (stage 6's victory scroll) says where the gift card is hidden.
--
-- How the scrolls are stored doesn't change: the scroll that leads TO stop k is stage (k - 1)'s clue, hint and voice,
-- and stage 6's clue is the final scroll. The private winter-hunt-checklist.sql fills in the new wording.
-- ws_players.stage now means "how many stops checked off" (0 to 6), so the race board and HQ keep working.
-- Run after 140 to 144. Safe to run more than once.

alter table public.ws_players add column if not exists found int[] not null default '{}';
alter table public.ws_players add column if not exists target int check (target is null or target between 1 and 6);
alter table public.ws_players alter column target set default 6;

-- The ring the stops go round: Medical School first.
create or replace function public.ws__ring()
returns int[]
language sql
immutable
as $$ select array[6, 1, 2, 3, 4, 5] $$;

-- The next stop after `after` (going round the ring) that isn't in `found`. Null once all six are found.
create or replace function public.ws__next_stop(p_found int[], p_after int)
returns int
language plpgsql
immutable
as $$
declare
  r int[] := public.ws__ring(); n int := array_length(r, 1); i int; startat int := 0; k int;
begin
  if p_after is not null then
    for i in 1..n loop if r[i] = p_after then startat := i; end if; end loop;
  end if;
  for k in 1..n loop
    i := ((startat + k - 1) % n) + 1;
    if not (r[i] = any (coalesce(p_found, '{}'))) then return r[i]; end if;
  end loop;
  return null;
end;
$$;

-- Hunters already on the trail: everything up to their stage counts as found, and they carry on round the ring.
-- (Their next stop is the same as before, except those still at the start, who now get the Medical School scroll.)
-- Hints used to be stored by the stage whose clue they were on; now they're stored by the stop they're looking for.
do $$
begin
  if exists (select 1 from public.ws_players x where x.found = '{}' and x.stage > 0) or exists (select 1 from public.ws_players x where x.target is null and x.finished_at is null and x.found = '{}') then
    update public.ws_players p set
      found = coalesce((select array_agg(g order by g) from generate_series(1, p.stage) g), '{}'),
      hints = coalesce((select array_agg(h + 1) from unnest(p.hints) h where h between 0 and 5), '{}')
    where p.found = '{}' and p.stage > 0;
    update public.ws_players p set hints = coalesce((select array_agg(h + 1) from unnest(p.hints) h where h between 0 and 5), '{}')
    where p.stage = 0 and p.found = '{}' and p.target is null;
    update public.ws_players p set target = case when p.finished_at is not null then null else public.ws__next_stop(p.found, nullif(p.stage, 0)) end
    where p.target is null or p.stage = 0;
  end if;
end $$;

create or replace function public.ws__my_hunt(p public.ws_players)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  st public.ws_stages; s public.ws_settings; wait_s int; t int; done boolean;
begin
  select * into s from public.ws_settings where id = 1;
  done := p.finished_at is not null;
  t := case when done then null else coalesce(p.target, public.ws__next_stop(p.found, null)) end;
  -- The scroll leading to stop t lives on stage t - 1; the final scroll lives on stage 6.
  select * into st from public.ws_stages where stage = case when done then 6 else t - 1 end;
  wait_s := greatest(0, (s.hint_wait_minutes * 60) - extract(epoch from (now() - p.stage_at))::int);
  return jsonb_build_object(
    'name', public.ws__first_name(p.name),
    'stage', p.stage,
    'total', 6,
    'target', t,
    'found', to_jsonb(p.found),
    'stage_at', p.stage_at,
    'started_at', p.started_at,
    'finished_at', p.finished_at,
    'position', case when p.is_test and p.finished_at is not null then 1 else p.finish_position end,
    'test', p.is_test,
    -- Someone else got all six first: no final scroll for them, just the news that it's been won.
    'beaten', done and not p.is_test and coalesce(p.finish_position, 0) > 1,
    'clue_title', case when done and not p.is_test and coalesce(p.finish_position, 0) > 1 then null else st.clue_title end,
    'clue', case when done and not p.is_test and coalesce(p.finish_position, 0) > 1 then null else st.clue end,
    -- The final scroll's voice is s7.bin (the old fourth-floor recording); the others are s0 to s5.
    'audio', case when st.audio_key is null or (done and not p.is_test and coalesce(p.finish_position, 0) > 1) then null
                  else jsonb_build_object('file', 'Media/winter-social/voice/s' || case when st.stage = 6 then 7 else st.stage end || '.bin', 'key', st.audio_key) end,
    'hint', case when done then null when t = any (p.hints) then st.hint else null end,
    'has_hint', st.hint is not null and not done,
    'hint_in', case when done or t = any (p.hints) then 0 else wait_s end,
    'places_done', coalesce((select jsonb_agg(x.place order by array_position(p.found, x.stage)) from public.ws_stages x where x.stage = any (p.found)), '[]'::jsonb),
    'flagged', p.flagged
  );
end;
$$;
revoke all on function public.ws__my_hunt(public.ws_players) from public, anon, authenticated;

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
  if st.stage = any (me.found) or me.finished_at is not null then return jsonb_build_object('ok', true, 'status', 'done', 'stage', st.stage, 'me', public.ws__my_hunt(me)); end if;
  if not (public.ws__hunt_live() or me.is_test) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  return jsonb_build_object('ok', true, 'status', 'next', 'stage', st.stage, 'count', cardinality(me.found) + 1,
    'final', cardinality(me.found) + 1 >= 6, 'photo_required', s.photo_required);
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
  me public.ws_players; st public.ws_stages; s public.ws_settings; pos int; f int[];
begin
  select * into s from public.ws_settings where id = 1;
  select * into st from public.ws_stages x where x.secret = lower(btrim(coalesce(p_secret, ''))) and x.stage between 1 and 6;
  if st.stage is null then return jsonb_build_object('ok', false, 'error', 'unknown'); end if;
  -- Lock the hunter's row so two quick taps can't check in twice.
  select * into me from public.ws_players p where public.ws__key_ok(p_token) and p.token_hash = public.ws__hash('player:' || p_token) for update;
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'no_player'); end if;
  if not (public.ws__hunt_live() or me.is_test) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if st.stage = any (me.found) or me.finished_at is not null then return jsonb_build_object('ok', true, 'status', 'done', 'me', public.ws__my_hunt(me)); end if;
  if p_photo is not null then
    if p_photo !~ '^c/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then return jsonb_build_object('ok', false, 'error', 'bad_photo'); end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'winter-hunt' and o.name = p_photo) then return jsonb_build_object('ok', false, 'error', 'missing_photo'); end if;
    if exists (select 1 from public.ws_checkins c where c.photo_path = p_photo) then return jsonb_build_object('ok', false, 'error', 'bad_photo'); end if;
  elsif s.photo_required then
    return jsonb_build_object('ok', false, 'error', 'photo_needed');
  end if;

  delete from public.ws_checkins c where c.player_id = me.id and c.stage = st.stage; -- a leftover from an undone check-in
  insert into public.ws_checkins (player_id, stage, photo_path) values (me.id, st.stage, p_photo);
  f := array_append(me.found, st.stage);
  if cardinality(f) >= 6 and me.is_test then
    update public.ws_players set found = f, stage = 6, target = null, stage_at = now(), finished_at = now() where id = me.id returning * into me;
  elsif cardinality(f) >= 6 then
    -- All six checked off: their place is the order they finished in, and the final scroll opens.
    perform pg_advisory_xact_lock(hashtext('ws_finish'));
    select coalesce(max(p.finish_position), 0) + 1 into pos from public.ws_players p where p.finish_position is not null and not p.is_test;
    update public.ws_players set found = f, stage = 6, target = null, stage_at = now(), finished_at = now(), finish_position = pos where id = me.id returning * into me;
  else
    update public.ws_players set found = f, stage = cardinality(f), target = public.ws__next_stop(f, st.stage), stage_at = now() where id = me.id returning * into me;
  end if;
  return jsonb_build_object('ok', true, 'status', 'moved', 'stage', st.stage, 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_checkin(text, text, text) from public;
grant execute on function public.ws_hunt_checkin(text, text, text) to anon, authenticated;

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
  if me.finished_at is not null or me.target is null then return jsonb_build_object('ok', false, 'error', 'finished'); end if;
  if not (me.target = any (me.hints)) then
    if now() < me.stage_at + make_interval(mins => s.hint_wait_minutes) then return jsonb_build_object('ok', false, 'error', 'too_soon'); end if;
    update public.ws_players set hints = array_append(hints, me.target) where id = me.id returning * into me;
  end if;
  return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
end;
$$;
revoke all on function public.ws_hunt_hint(text) from public;
grant execute on function public.ws_hunt_hint(text) to anon, authenticated;

-- HQ "move back" and the committee test controls: n stops found = the first n of the ring.
create or replace function public.ws__set_found(p_id uuid, n int, p_finished boolean)
returns public.ws_players
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.ws_players; f int[];
begin
  f := coalesce((public.ws__ring())[1:n], '{}');
  delete from public.ws_checkins c where c.player_id = p_id and not (c.stage = any (f));
  update public.ws_players set found = f, stage = cardinality(f), target = case when p_finished then null else public.ws__next_stop(f, f[cardinality(f)]) end,
    stage_at = now() - interval '1 hour', finished_at = case when p_finished then now() else null end,
    finish_position = case when p_finished then finish_position else null end, hints = '{}'
  where id = p_id returning * into me;
  return me;
end;
$$;
revoke all on function public.ws__set_found(uuid, int, boolean) from public, anon, authenticated;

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
    -- Keeps the stops they've really found, up to that many, in the order they found them.
    update public.ws_players p set found = coalesce(p.found[1:p_value::int], '{}') where p.id = p_id;
    delete from public.ws_checkins c where c.player_id = p_id and not (c.stage = any (coalesce(me.found[1:p_value::int], '{}')));
    update public.ws_players p set stage = cardinality(p.found), target = public.ws__next_stop(p.found, p.found[cardinality(p.found)]),
      stage_at = now(), finished_at = null, finish_position = null where id = p_id;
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
    me := public.ws__set_found(me.id, p_stage, p_stage = 6);
    return jsonb_build_object('ok', true, 'me', public.ws__my_hunt(me));
  end if;
  return jsonb_build_object('ok', false, 'error', 'action');
end;
$$;
revoke all on function public.ws_test_control(text, text, int) from public;
grant execute on function public.ws_test_control(text, text, int) to anon, authenticated;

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
        'reached', (select count(*) from public.ws_players p where x.stage = any (p.found) and not p.flagged and not p.is_test)) order by x.stage)
      from public.ws_stages x), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'course', p.course, 'year', p.year_group,
        'email', p.email, 'stage', p.stage, 'found', to_jsonb(p.found), 'target', p.target, 'stage_at', p.stage_at, 'started_at', p.started_at, 'finished_at', p.finished_at,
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
