-- 152: Likes and comments on Gallery photos.
--
-- LACMS members (anyone signed in with a row in public.members) can like and comment on
-- every photo in the main Gallery slideshow (gallery.html) and in event albums
-- (event-album.html). A photo is either:
--   * 'gallery' - a row in gallery_photos (migration 029/030), or
--   * 'event'   - a row in event_photos (migration 146). Event photos also show in the
--                 Gallery slideshow, and they share one set of likes and comments in both places.
--
-- Who sees what:
--   * Everyone (signed in or not) sees how many likes and comments a photo has.
--   * Only members see who liked a photo and read the comments (names stay inside the society).
--   * Only members can like, comment, edit or delete their own comments, and report other people's.
--   * Moderators (president, Executive Committee, and anyone with the "Gallery" or "Events"
--     dashboard section in Hub Access) can delete any comment, and hide or restore one.
--   * A comment reported by 3 different members is hidden straight away until a moderator
--     restores or deletes it.
--   * Comments: 1-500 characters, at most 5 a minute and 100 a day per person, and the same
--     comment can't be posted twice on a photo within two minutes.
--   * When a photo, member account or event is deleted, its likes and comments go with it.
--
-- Nothing here can be read or written directly: the tables have no policies, and everything
-- goes through the functions below, which check every rule. Read functions are named get_* so
-- the president's "View the website as" preview lets them through and refuses the writes.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run.
-- Needs 029/030 (gallery_photos) and 146 (event_photos). Safe to run again.

begin;

-- =====================================================================================================================
-- 1. Tables
-- =====================================================================================================================

create table if not exists public.photo_likes (
  id bigint generated always as identity primary key,
  gallery_photo_id uuid references public.gallery_photos (id) on delete cascade,
  event_photo_id uuid references public.event_photos (id) on delete cascade,
  user_id uuid not null references public.members (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint photo_likes_one_photo check (num_nonnulls(gallery_photo_id, event_photo_id) = 1)
);
create unique index if not exists photo_likes_gallery_user on public.photo_likes (gallery_photo_id, user_id) where gallery_photo_id is not null;
create unique index if not exists photo_likes_event_user on public.photo_likes (event_photo_id, user_id) where event_photo_id is not null;
create index if not exists photo_likes_user_idx on public.photo_likes (user_id);

create table if not exists public.photo_comments (
  id uuid primary key default gen_random_uuid(),
  gallery_photo_id uuid references public.gallery_photos (id) on delete cascade,
  event_photo_id uuid references public.event_photos (id) on delete cascade,
  user_id uuid not null references public.members (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  hidden_at timestamptz,
  hidden_reason text check (hidden_reason is null or hidden_reason in ('reports', 'moderator')),
  constraint photo_comments_one_photo check (num_nonnulls(gallery_photo_id, event_photo_id) = 1)
);
create index if not exists photo_comments_gallery_idx on public.photo_comments (gallery_photo_id, created_at) where gallery_photo_id is not null;
create index if not exists photo_comments_event_idx on public.photo_comments (event_photo_id, created_at) where event_photo_id is not null;
create index if not exists photo_comments_user_idx on public.photo_comments (user_id, created_at);

create table if not exists public.photo_comment_reports (
  comment_id uuid not null references public.photo_comments (id) on delete cascade,
  user_id uuid not null references public.members (id) on delete cascade,
  reason text check (reason is null or char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

comment on table public.photo_likes is 'One row per member per liked Gallery / event-album photo (migration 152). Read and written only through the photo social functions.';
comment on table public.photo_comments is 'Comments on Gallery / event-album photos (migration 152). hidden_at is set by 3 member reports or a moderator.';
comment on table public.photo_comment_reports is 'Members reporting a photo comment (migration 152). 3 reports hide the comment until a moderator looks at it.';

alter table public.photo_likes enable row level security;
alter table public.photo_comments enable row level security;
alter table public.photo_comment_reports enable row level security;
revoke all on public.photo_likes from anon, authenticated;
revoke all on public.photo_comments from anon, authenticated;
revoke all on public.photo_comment_reports from anon, authenticated;

-- =====================================================================================================================
-- 2. Internal helpers (not callable from the site)
-- =====================================================================================================================

-- Is the signed-in person an LACMS member?
create or replace function public.ps__member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (select 1 from public.members m where m.id = auth.uid());
$$;
revoke all on function public.ps__member() from public, anon, authenticated;

-- Can the signed-in person moderate photo comments?
create or replace function public.ps__moderator()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return false; end if;
  if auth.uid() = '22044cd2-6804-4142-96c4-5c475ce9347a'::uuid then return true; end if; -- the president (same as is_president())
  if exists (select 1 from public.members m where m.id = auth.uid() and m.member_type = 'executive_committee') then return true; end if;
  if to_regprocedure('public.has_hub_access(text)') is not null then
    return coalesce(public.has_hub_access('dash_gallery'), false) or coalesce(public.has_hub_access('dash_events'), false);
  end if;
  return false;
end;
$$;
revoke all on function public.ps__moderator() from public, anon, authenticated;

-- Is this photo showing on the website? Likes and comments only work on visible photos.
create or replace function public.ps__visible(p_kind text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case p_kind
    when 'gallery' then exists (select 1 from public.gallery_photos g where g.id = p_id and g.is_active)
    when 'event' then exists (
      select 1 from public.event_photos ph join public.site_events e on e.id = ph.event_id
       where ph.id = p_id and ph.is_active and e.is_active)
    else false
  end;
$$;
revoke all on function public.ps__visible(text, uuid) from public, anon, authenticated;

create or replace function public.ps__check_photo(p_kind text, p_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_kind is null or p_kind not in ('gallery', 'event') or p_id is null then
    raise exception 'That photo couldn''t be found.' using errcode = '22023';
  end if;
  if not public.ps__visible(p_kind, p_id) then
    raise exception 'That photo has been taken down.' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.ps__check_photo(text, uuid) from public, anon, authenticated;

-- Name, initials and badge shown next to a comment or like.
create or replace function public.ps__who(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select jsonb_build_object(
      'name', coalesce(nullif(btrim(m.full_name), ''), 'LACMS member'),
      'badge', case when m.member_type in ('executive_committee', 'supporting_committee') then 'Committee' else null end)
      from public.members m where m.id = p_user), jsonb_build_object('name', 'LACMS member'));
$$;
revoke all on function public.ps__who(uuid) from public, anon, authenticated;

create or replace function public.ps__comment_json(c public.photo_comments, p_mod boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.ps__who(c.user_id) || jsonb_build_object(
    'id', c.id,
    'body', c.body,
    'created_at', c.created_at,
    'edited', c.edited_at is not null,
    'mine', c.user_id = auth.uid(),
    'hidden', c.hidden_at is not null,
    'hidden_reason', case when p_mod then c.hidden_reason else null end,
    'reports', case when p_mod then (select count(*) from public.photo_comment_reports r where r.comment_id = c.id) else null end,
    'reported', exists (select 1 from public.photo_comment_reports r where r.comment_id = c.id and r.user_id = auth.uid()),
    'can_edit', c.user_id = auth.uid() and c.hidden_at is null,
    'can_delete', c.user_id = auth.uid() or p_mod,
    'can_report', c.user_id <> auth.uid() and not p_mod,
    'can_moderate', p_mod);
$$;
revoke all on function public.ps__comment_json(public.photo_comments, boolean) from public, anon, authenticated;

-- Cleans up what someone typed: trims, drops control and invisible characters (keeps line breaks),
-- collapses runs of spaces and of blank lines.
create or replace function public.ps__clean(p_body text)
returns text
language sql
immutable
set search_path = public
as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p_body, ''),
    '[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]', '', 'g'),        -- control + invisible / direction-changing characters
    '[ ]{2,}', ' ', 'g'),                                 -- runs of spaces
    '[ ]*\n([ ]*\n)+[ ]*', E'\n\n', 'g'), E' \n');   -- at most one blank line in a row
$$;
revoke all on function public.ps__clean(text) from public, anon, authenticated;

-- =====================================================================================================================
-- 3. Reading (named get_* so the president's "View as" preview allows them)
-- =====================================================================================================================

-- Counts for many photos at once (the Gallery slideshow and album grid call this once on load).
-- Anyone can call it; "liked" is only ever true for a signed-in member.
-- Returns { viewer: {member, moderator}, photos: { "<kind>:<id>": {likes, comments, liked} } }.
-- Photos with no likes or comments are left out to keep the reply small.
create or replace function public.get_photo_social(p_gallery uuid[] default '{}', p_event uuid[] default '{}')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  g uuid[] := coalesce(p_gallery, '{}');
  e uuid[] := coalesce(p_event, '{}');
  me uuid := auth.uid();
  out jsonb;
begin
  if cardinality(g) > 2000 or cardinality(e) > 2000 then
    raise exception 'Too many photos in one request.' using errcode = '22023';
  end if;
  with ids as (
    select 'gallery'::text as kind, x.id from unnest(g) as x(id)
      join public.gallery_photos gp on gp.id = x.id and gp.is_active
    union
    select 'event', x.id from unnest(e) as x(id)
      join public.event_photos ph on ph.id = x.id and ph.is_active
      join public.site_events se on se.id = ph.event_id and se.is_active
  ), likes as (
    select case when l.gallery_photo_id is not null then 'gallery' else 'event' end as kind,
           coalesce(l.gallery_photo_id, l.event_photo_id) as id,
           count(*) as n, bool_or(me is not null and l.user_id = me) as mine
      from public.photo_likes l
     where l.gallery_photo_id = any (g) or l.event_photo_id = any (e)
     group by 1, 2
  ), comments as (
    select case when c.gallery_photo_id is not null then 'gallery' else 'event' end as kind,
           coalesce(c.gallery_photo_id, c.event_photo_id) as id,
           count(*) as n
      from public.photo_comments c
     where (c.gallery_photo_id = any (g) or c.event_photo_id = any (e)) and c.hidden_at is null
     group by 1, 2
  )
  select coalesce(jsonb_object_agg(ids.kind || ':' || ids.id, jsonb_build_object(
           'likes', coalesce(likes.n, 0), 'comments', coalesce(comments.n, 0), 'liked', coalesce(likes.mine, false))), '{}'::jsonb)
    into out
    from ids
    left join likes on likes.kind = ids.kind and likes.id = ids.id
    left join comments on comments.kind = ids.kind and comments.id = ids.id
   where likes.n is not null or comments.n is not null;

  return jsonb_build_object(
    'viewer', jsonb_build_object('member', public.ps__member(), 'moderator', public.ps__moderator()),
    'photos', out);
end;
$$;
revoke all on function public.get_photo_social(uuid[], uuid[]) from public;
grant execute on function public.get_photo_social(uuid[], uuid[]) to anon, authenticated;

-- Everything for one photo's comments panel: counts, whether I liked it, the first few people who
-- liked it (me first), and a page of comments (oldest first). p_before pages back through older comments.
-- Members only. Moderators also get hidden comments, marked as hidden.
create or replace function public.get_photo_thread(p_kind text, p_id uuid, p_before timestamptz default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  mod boolean := public.ps__moderator();
  lim int := greatest(1, least(coalesce(p_limit, 30), 100));
  gid uuid := case when p_kind = 'gallery' then p_id end;
  eid uuid := case when p_kind = 'event' then p_id end;
  page jsonb;
  more boolean;
begin
  if not public.ps__member() then raise exception 'Log in with your LACMS account to see comments.' using errcode = '42501'; end if;
  perform public.ps__check_photo(p_kind, p_id);

  with c as (
    select * from public.photo_comments c
     where (c.gallery_photo_id = gid or c.event_photo_id = eid)
       and (c.hidden_at is null or mod or c.user_id = auth.uid())
       and (p_before is null or c.created_at < p_before)
     order by c.created_at desc
     limit lim + 1
  )
  select coalesce(jsonb_agg(public.ps__comment_json(x, mod) order by x.created_at), '[]'::jsonb),
         (select count(*) from c) > lim
    into page, more
    from (select * from c order by created_at desc limit lim) x;

  return jsonb_build_object(
    'likes', (select count(*) from public.photo_likes l where l.gallery_photo_id = gid or l.event_photo_id = eid),
    'liked', exists (select 1 from public.photo_likes l where (l.gallery_photo_id = gid or l.event_photo_id = eid) and l.user_id = auth.uid()),
    'comments', (select count(*) from public.photo_comments c where (c.gallery_photo_id = gid or c.event_photo_id = eid) and c.hidden_at is null),
    'likers', coalesce((select jsonb_agg(jsonb_build_object('name', public.ps__who(l.user_id)->>'name', 'mine', l.user_id = auth.uid())
                                         order by (l.user_id = auth.uid()) desc, l.created_at desc)
                          from (select * from public.photo_likes l2
                                 where l2.gallery_photo_id = gid or l2.event_photo_id = eid
                                 order by (l2.user_id = auth.uid()) desc, l2.created_at desc limit 3) l), '[]'::jsonb),
    'items', page,
    'has_more', more,
    'moderator', mod);
end;
$$;
revoke all on function public.get_photo_thread(text, uuid, timestamptz, int) from public, anon;
grant execute on function public.get_photo_thread(text, uuid, timestamptz, int) to authenticated;

-- Everyone who liked a photo, newest first. Members only.
create or replace function public.get_photo_likers(p_kind text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.ps__member() then raise exception 'Log in with your LACMS account to see who liked this.' using errcode = '42501'; end if;
  perform public.ps__check_photo(p_kind, p_id);
  return coalesce((
    select jsonb_agg(public.ps__who(l.user_id) || jsonb_build_object('mine', l.user_id = auth.uid()) order by l.created_at desc)
      from (select * from public.photo_likes l2
             where (p_kind = 'gallery' and l2.gallery_photo_id = p_id) or (p_kind = 'event' and l2.event_photo_id = p_id)
             order by l2.created_at desc limit 500) l), '[]'::jsonb);
end;
$$;
revoke all on function public.get_photo_likers(text, uuid) from public, anon;
grant execute on function public.get_photo_likers(text, uuid) to authenticated;

-- =====================================================================================================================
-- 4. Writing (members only)
-- =====================================================================================================================

-- Like or unlike. Takes the state the person wants (not a toggle), so a double tap or a retried
-- request can never flip it the wrong way.
create or replace function public.photo_set_like(p_kind text, p_id uuid, p_liked boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  gid uuid := case when p_kind = 'gallery' then p_id end;
  eid uuid := case when p_kind = 'event' then p_id end;
begin
  if not public.ps__member() then raise exception 'Log in with your LACMS account to like photos.' using errcode = '42501'; end if;
  perform public.ps__check_photo(p_kind, p_id);
  if coalesce(p_liked, true) then
    if gid is not null then
      insert into public.photo_likes (gallery_photo_id, user_id) values (gid, auth.uid())
        on conflict (gallery_photo_id, user_id) where gallery_photo_id is not null do nothing;
    else
      insert into public.photo_likes (event_photo_id, user_id) values (eid, auth.uid())
        on conflict (event_photo_id, user_id) where event_photo_id is not null do nothing;
    end if;
  else
    delete from public.photo_likes l
     where l.user_id = auth.uid() and (l.gallery_photo_id = gid or l.event_photo_id = eid);
  end if;
  return jsonb_build_object(
    'liked', exists (select 1 from public.photo_likes l where (l.gallery_photo_id = gid or l.event_photo_id = eid) and l.user_id = auth.uid()),
    'likes', (select count(*) from public.photo_likes l where l.gallery_photo_id = gid or l.event_photo_id = eid));
end;
$$;
revoke all on function public.photo_set_like(text, uuid, boolean) from public, anon;
grant execute on function public.photo_set_like(text, uuid, boolean) to authenticated;

create or replace function public.photo_add_comment(p_kind text, p_id uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  b text := public.ps__clean(p_body);
  gid uuid := case when p_kind = 'gallery' then p_id end;
  eid uuid := case when p_kind = 'event' then p_id end;
  c public.photo_comments;
begin
  if not public.ps__member() then raise exception 'Log in with your LACMS account to comment.' using errcode = '42501'; end if;
  perform public.ps__check_photo(p_kind, p_id);
  if char_length(b) < 1 then raise exception 'Write something first.' using errcode = '22023'; end if;
  if char_length(b) > 500 then raise exception 'Keep comments to 500 characters.' using errcode = '22023'; end if;
  if (select count(*) from public.photo_comments where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 5 then
    raise exception 'You''re commenting quickly - wait a minute and try again.' using errcode = '53400';
  end if;
  if (select count(*) from public.photo_comments where user_id = auth.uid() and created_at > now() - interval '1 day') >= 100 then
    raise exception 'You''ve reached today''s comment limit. Try again tomorrow.' using errcode = '53400';
  end if;
  if exists (select 1 from public.photo_comments x
              where x.user_id = auth.uid() and (x.gallery_photo_id = gid or x.event_photo_id = eid)
                and lower(x.body) = lower(b) and x.created_at > now() - interval '2 minutes') then
    raise exception 'You''ve just posted that.' using errcode = '23505';
  end if;
  insert into public.photo_comments (gallery_photo_id, event_photo_id, user_id, body)
  values (gid, eid, auth.uid(), b)
  returning * into c;
  return public.ps__comment_json(c, public.ps__moderator());
end;
$$;
revoke all on function public.photo_add_comment(text, uuid, text) from public, anon;
grant execute on function public.photo_add_comment(text, uuid, text) to authenticated;

-- Edit your own comment (not one that has been hidden).
create or replace function public.photo_edit_comment(p_comment uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare b text := public.ps__clean(p_body); c public.photo_comments;
begin
  if not public.ps__member() then raise exception 'Log in with your LACMS account to edit comments.' using errcode = '42501'; end if;
  if char_length(b) < 1 then raise exception 'Write something first.' using errcode = '22023'; end if;
  if char_length(b) > 500 then raise exception 'Keep comments to 500 characters.' using errcode = '22023'; end if;
  update public.photo_comments x
     set body = b, edited_at = case when x.body = b then x.edited_at else now() end
   where x.id = p_comment and x.user_id = auth.uid() and x.hidden_at is null
  returning * into c;
  if c.id is null then
    if exists (select 1 from public.photo_comments x where x.id = p_comment and x.user_id = auth.uid()) then
      raise exception 'This comment is hidden while the committee reviews it, so it can''t be edited.' using errcode = '42501';
    end if;
    raise exception 'You can only edit your own comments.' using errcode = '42501';
  end if;
  return public.ps__comment_json(c, public.ps__moderator());
end;
$$;
revoke all on function public.photo_edit_comment(uuid, text) from public, anon;
grant execute on function public.photo_edit_comment(uuid, text) to authenticated;

-- Delete your own comment, or any comment as a moderator.
create or replace function public.photo_delete_comment(p_comment uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.ps__member() and not public.ps__moderator() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  delete from public.photo_comments c
   where c.id = p_comment and (c.user_id = auth.uid() or public.ps__moderator());
  if not found then raise exception 'That comment has already gone, or isn''t yours to delete.' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.photo_delete_comment(uuid) from public, anon;
grant execute on function public.photo_delete_comment(uuid) to authenticated;

-- Report someone else's comment. 3 reports from different members hide it until a moderator looks.
create or replace function public.photo_report_comment(p_comment uuid, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare owner uuid; n int; hid boolean;
begin
  if not public.ps__member() then raise exception 'Log in with your LACMS account to report comments.' using errcode = '42501'; end if;
  select c.user_id into owner from public.photo_comments c where c.id = p_comment;
  if owner is null then raise exception 'That comment has already gone.' using errcode = 'P0002'; end if;
  if owner = auth.uid() then raise exception 'You can''t report your own comment - delete it instead.' using errcode = '22023'; end if;
  insert into public.photo_comment_reports (comment_id, user_id, reason)
  values (p_comment, auth.uid(), nullif(left(public.ps__clean(p_reason), 200), ''))
  on conflict (comment_id, user_id) do nothing;
  select count(*) into n from public.photo_comment_reports where comment_id = p_comment;
  if n >= 3 then
    update public.photo_comments set hidden_at = coalesce(hidden_at, now()), hidden_reason = coalesce(hidden_reason, 'reports')
     where id = p_comment;
  end if;
  select hidden_at is not null into hid from public.photo_comments where id = p_comment;
  return jsonb_build_object('reported', true, 'hidden', coalesce(hid, false));
end;
$$;
revoke all on function public.photo_report_comment(uuid, text) from public, anon;
grant execute on function public.photo_report_comment(uuid, text) to authenticated;

-- Moderators: hide a comment, or restore one (which also clears its reports).
create or replace function public.photo_moderate_comment(p_comment uuid, p_action text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare c public.photo_comments;
begin
  if not public.ps__moderator() then raise exception 'Only the committee can do that.' using errcode = '42501'; end if;
  if p_action = 'hide' then
    update public.photo_comments set hidden_at = now(), hidden_reason = 'moderator' where id = p_comment returning * into c;
  elsif p_action = 'restore' then
    delete from public.photo_comment_reports where comment_id = p_comment;
    update public.photo_comments set hidden_at = null, hidden_reason = null where id = p_comment returning * into c;
  else
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  if c.id is null then raise exception 'That comment has already gone.' using errcode = 'P0002'; end if;
  return public.ps__comment_json(c, true);
end;
$$;
revoke all on function public.photo_moderate_comment(uuid, text) from public, anon;
grant execute on function public.photo_moderate_comment(uuid, text) to authenticated;

commit;
