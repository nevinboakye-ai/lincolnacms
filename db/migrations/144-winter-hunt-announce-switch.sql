-- 144: Winter Treasure Hunt: a switch for announcing the winner on the portal.
-- Off (the default): the portal doesn't say the treasure has been found or who found it. No "treasure found" banner,
-- no finish count or positions on the race board, and other hunters' progress shows at most stop 5.
-- The winner still sees their own "You found the treasure!" screen. Turn it on in Winter Social HQ -> The hunt.
-- Run after 140 to 143. Safe to run more than once.

alter table public.ws_settings add column if not exists announce_winner boolean not null default false;
update public.ws_settings set announce_winner = false, updated_at = now() where id = 1;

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
    announce_winner = coalesce((p ->> 'announce_winner')::boolean, announce_winner),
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
  -- While the winner isn't announced, nobody else can tell the treasure has been found:
  -- no finish count, no positions, and other hunters' progress stops at stop 5 on the race board.
  if not s.announce_winner then finished := null; end if;
  if s.public_race then
    select coalesce(jsonb_agg(r order by (r ->> 'stage')::int desc, (r ->> 'pos')::int nulls last, r ->> 'at'), '[]'::jsonb) into race
    from (
      select jsonb_build_object('n', public.ws__first_name(p.name), 'c', p.course,
                                'stage', case when s.announce_winner or (me.id is not null and p.id = me.id) then p.stage else least(p.stage, 5) end,
                                'at', p.stage_at,
                                'pos', case when s.announce_winner then p.finish_position
                                            when me.id is not null and p.id = me.id and p.finish_position = 1 then 1 else null end,
                                'col', p.colour, 'me', (me.id is not null and p.id = me.id)) as r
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
      'ig_post_url', s.ig_post_url, 'announce_winner', s.announce_winner),
    'hunt', jsonb_build_object('live', public.ws__hunt_live(), 'players', total, 'finished', finished,
      'claimed', case when s.announce_winner then public.ws__claimed() else null end, 'stops', (select count(*) from public.ws_stages where stage between 1 and 6),
      'ready', (select count(*) = 7 from public.ws_stages where clue is not null)),
    'race', race,
    -- A finisher who isn't first only learns their place once the winner is announced.
    'me', case when me.id is null then null
               when not s.announce_winner and coalesce((public.ws__my_hunt(me) ->> 'position')::int, 0) <> 1 then public.ws__my_hunt(me) || jsonb_build_object('position', null)
               else public.ws__my_hunt(me) end,
    'games', games,
    'feedback_done', vh is not null and exists (select 1 from public.ws_feedback f where f.voter_hash = vh)
  );
end;
$$;
revoke all on function public.ws_state(text, text) from public;
grant execute on function public.ws_state(text, text) to anon, authenticated;
