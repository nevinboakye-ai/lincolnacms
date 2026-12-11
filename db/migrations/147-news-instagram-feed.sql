-- 147: LACMS News becomes an Instagram-style feed.
--
-- What this adds
--   * news_posts gets the Instagram fields: post type (photo/carousel post, reel or text update), the shape the
--     photos are shown at (1:1, 4:5, 1.91:1 or 9:16), location, a link to the original Instagram post, the number of
--     likes it had on Instagram, collaborators, a related event, comments on/off and "hide like count".
--     title is now optional (Instagram posts don't have one); older posts keep theirs.
--     published_at is the date the post shows as posted. It can be set to any date, so old Instagram posts can be
--     added with their real date. A date in the future schedules the post: it stays hidden until then.
--   * news_media           - the photos and videos in a post, in order (one row each, so a post can be a carousel).
--   * news_highlights      - story highlights (the circles under the profile header).
--   * news_highlight_items - the stories inside each highlight, with the date each was posted on Instagram.
--   * news-media           - public storage bucket for all of it. Photos are resized in the browser before upload
--                            (which also removes location and camera data); videos are uploaded as they are,
--                            up to 50 MB, with a still frame saved as their thumbnail.
--   * news_comments can now hold comments copied over from Instagram (source = 'instagram'): the Instagram username,
--     the comment, the date it was written and its likes. They have no member account behind them. Comments can be
--     replies (parent_id), one level deep like Instagram.
--     Comments copied from Instagram are already public there, so everyone can read them here. Comments written on
--     the website by members stay visible to signed-in members only, as before.
--   * A Hub Access feature "dash_news" (News feed: post and edit). The president always has it; the Executive
--     Committee has it by default.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run.
-- Needs 013 (news), 025 (is_president), 060 (Hub Access) and 123 (notifications). Safe to run again.

begin;

-- ---------------------------------------------------------------------
-- 1. Who can post and edit: Hub Access -> "News feed: post and edit"
do $$
declare
  names text;
begin
  select string_agg(quote_literal(f), ', ') into names
  from (
    select feature as f from public.hub_access_rules
    union
    select 'dash_news'
  ) x;
  alter table public.hub_access_rules drop constraint if exists hub_access_rules_feature_check;
  execute 'alter table public.hub_access_rules add constraint hub_access_rules_feature_check check (feature in (' || names || '))';
end;
$$;

insert into public.hub_access_rules (feature, allow_members, allow_professionals, member_types, courses, titles, blocked_display)
values ('dash_news', true, false, array['executive_committee'], null, null, 'hidden')
on conflict (feature) do nothing;

create or replace function public.news_can_manage()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and (coalesce(public.is_president(), false) or coalesce(public.has_hub_access('dash_news'), false));
$$;
revoke all on function public.news_can_manage() from public, anon;
grant execute on function public.news_can_manage() to authenticated;

-- A post anyone can see: switched on and its posted date has arrived.
create or replace function public.news_post_is_public(p_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.news_posts p where p.id = p_post and p.is_active and p.published_at <= now());
$$;
revoke all on function public.news_post_is_public(uuid) from public;
grant execute on function public.news_post_is_public(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Posts
alter table public.news_posts alter column title drop not null;
alter table public.news_posts alter column body set default '';

alter table public.news_posts add column if not exists post_type text not null default 'post';
alter table public.news_posts add column if not exists aspect text not null default '4:5';
alter table public.news_posts add column if not exists location text;
alter table public.news_posts add column if not exists instagram_url text;
alter table public.news_posts add column if not exists ig_like_count int not null default 0;
alter table public.news_posts add column if not exists collaborators text[] not null default '{}';
alter table public.news_posts add column if not exists event_id uuid references public.site_events(id) on delete set null;
alter table public.news_posts add column if not exists comments_enabled boolean not null default true;
alter table public.news_posts add column if not exists hide_like_count boolean not null default false;
alter table public.news_posts add column if not exists created_by uuid default auth.uid();
alter table public.news_posts add column if not exists updated_at timestamptz not null default now();

-- Posts from before this migration that have no photo are text updates.
update public.news_posts set post_type = 'text' where post_type = 'post' and image_url is null
  and not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'news_media');

alter table public.news_posts drop constraint if exists news_posts_post_type_check;
alter table public.news_posts add constraint news_posts_post_type_check check (post_type in ('post', 'reel', 'text'));
alter table public.news_posts drop constraint if exists news_posts_aspect_check;
alter table public.news_posts add constraint news_posts_aspect_check check (aspect in ('1:1', '4:5', '1.91:1', '9:16'));
alter table public.news_posts drop constraint if exists news_posts_location_check;
alter table public.news_posts add constraint news_posts_location_check check (location is null or char_length(location) <= 120);
alter table public.news_posts drop constraint if exists news_posts_instagram_url_check;
alter table public.news_posts add constraint news_posts_instagram_url_check
  check (instagram_url is null or instagram_url ~* '^https://(www\.)?instagram\.com/[A-Za-z0-9_./?=&%-]+$');
alter table public.news_posts drop constraint if exists news_posts_ig_like_count_check;
alter table public.news_posts add constraint news_posts_ig_like_count_check check (ig_like_count between 0 and 100000000);
alter table public.news_posts drop constraint if exists news_posts_collaborators_check;
alter table public.news_posts add constraint news_posts_collaborators_check check (cardinality(collaborators) <= 5);
alter table public.news_posts drop constraint if exists news_posts_body_check;
alter table public.news_posts add constraint news_posts_body_check check (char_length(body) <= 2200);
alter table public.news_posts drop constraint if exists news_posts_title_check;
alter table public.news_posts add constraint news_posts_title_check check (title is null or char_length(title) <= 150);

comment on column public.news_posts.published_at is 'The date the post shows as posted. Can be any past date (old Instagram posts); a future date keeps it hidden until then.';
comment on column public.news_posts.post_type is 'post (photos/videos, one or a carousel), reel (one video) or text (an update with no media).';
comment on column public.news_posts.aspect is 'The shape every slide is shown at, like Instagram: 1:1, 4:5, 1.91:1 or 9:16 (reels).';
comment on column public.news_posts.ig_like_count is 'Likes the post had on Instagram. Shown added to the likes from the website.';
comment on column public.news_posts.collaborators is 'Instagram usernames of collab accounts, shown next to lincolnacms.';
comment on column public.news_posts.image_url is 'Older posts only: a public image URL. New posts use news_media.';

create index if not exists news_posts_feed_idx on public.news_posts (pinned desc, published_at desc);

create or replace function public.news_posts_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists news_posts_touch on public.news_posts;
create trigger news_posts_touch before update on public.news_posts
  for each row execute function public.news_posts_touch();

drop policy if exists "Anyone can view active news posts" on public.news_posts;
create policy "Anyone can view active news posts"
  on public.news_posts for select
  to anon, authenticated
  using (is_active and published_at <= now());

drop policy if exists "Committee can view all news posts" on public.news_posts;
create policy "Committee can view all news posts"
  on public.news_posts for select
  to authenticated
  using (public.news_can_manage());

drop policy if exists "Committee can add news posts" on public.news_posts;
create policy "Committee can add news posts"
  on public.news_posts for insert
  to authenticated
  with check (public.news_can_manage());

drop policy if exists "Committee can change news posts" on public.news_posts;
create policy "Committee can change news posts"
  on public.news_posts for update
  to authenticated
  using (public.news_can_manage())
  with check (public.news_can_manage());

drop policy if exists "Committee can delete news posts" on public.news_posts;
create policy "Committee can delete news posts"
  on public.news_posts for delete
  to authenticated
  using (public.news_can_manage());

grant select on public.news_posts to anon, authenticated;
grant insert, update, delete on public.news_posts to authenticated;

-- ---------------------------------------------------------------------
-- 3. The photos and videos in a post
create table if not exists public.news_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.news_posts(id) on delete cascade,
  kind text not null default 'image' check (kind in ('image', 'video')),
  storage_path text not null unique,
  thumb_path text not null,
  width int not null check (width between 1 and 20000),
  height int not null check (height between 1 and 20000),
  duration_s numeric(8, 2) check (duration_s is null or duration_s between 0 and 3600),
  alt_text text check (alt_text is null or char_length(alt_text) <= 500),
  display_order int not null default 0,
  created_at timestamptz not null default now()
);

comment on table public.news_media is 'Photos and videos in a news post, in order (news.html). Files live in the public news-media bucket.';
comment on column public.news_media.thumb_path is 'Small version for the grid; for a video, a still frame from it.';

create index if not exists news_media_post_idx on public.news_media (post_id, display_order);

alter table public.news_media enable row level security;

drop policy if exists "Anyone can view news media" on public.news_media;
create policy "Anyone can view news media"
  on public.news_media for select
  to anon, authenticated
  using (public.news_post_is_public(post_id));

drop policy if exists "Committee can view all news media" on public.news_media;
create policy "Committee can view all news media"
  on public.news_media for select
  to authenticated
  using (public.news_can_manage());

drop policy if exists "Committee can add news media" on public.news_media;
create policy "Committee can add news media"
  on public.news_media for insert
  to authenticated
  with check (public.news_can_manage());

drop policy if exists "Committee can change news media" on public.news_media;
create policy "Committee can change news media"
  on public.news_media for update
  to authenticated
  using (public.news_can_manage())
  with check (public.news_can_manage());

drop policy if exists "Committee can delete news media" on public.news_media;
create policy "Committee can delete news media"
  on public.news_media for delete
  to authenticated
  using (public.news_can_manage());

grant select on public.news_media to anon, authenticated;
grant insert, update, delete on public.news_media to authenticated;

-- ---------------------------------------------------------------------
-- 4. Story highlights
create table if not exists public.news_highlights (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 30),
  cover_path text,
  display_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.news_highlights is 'Story highlights shown as circles at the top of news.html.';
comment on column public.news_highlights.cover_path is 'Optional cover image in news-media; if empty, the first story is used.';

create table if not exists public.news_highlight_items (
  id uuid primary key default gen_random_uuid(),
  highlight_id uuid not null references public.news_highlights(id) on delete cascade,
  kind text not null default 'image' check (kind in ('image', 'video')),
  storage_path text not null unique,
  thumb_path text not null,
  width int not null check (width between 1 and 20000),
  height int not null check (height between 1 and 20000),
  duration_s numeric(8, 2) check (duration_s is null or duration_s between 0 and 3600),
  caption text check (caption is null or char_length(caption) <= 300),
  link_url text check (link_url is null or (link_url ~* '^https://[^\s]+$' and char_length(link_url) <= 500)),
  link_label text check (link_label is null or char_length(link_label) <= 40),
  posted_at timestamptz not null default now(),
  display_order int not null default 0,
  created_at timestamptz not null default now()
);

comment on column public.news_highlight_items.posted_at is 'When the story was posted on Instagram (shown in the viewer).';
comment on column public.news_highlight_items.link_url is 'Optional link sticker shown at the bottom of the story.';

create index if not exists news_highlight_items_idx on public.news_highlight_items (highlight_id, display_order, posted_at);

drop trigger if exists news_highlights_touch on public.news_highlights;
create trigger news_highlights_touch before update on public.news_highlights
  for each row execute function public.news_posts_touch();

alter table public.news_highlights enable row level security;
alter table public.news_highlight_items enable row level security;

drop policy if exists "Anyone can view highlights" on public.news_highlights;
create policy "Anyone can view highlights"
  on public.news_highlights for select to anon, authenticated using (is_active);
drop policy if exists "Committee can view all highlights" on public.news_highlights;
create policy "Committee can view all highlights"
  on public.news_highlights for select to authenticated using (public.news_can_manage());
drop policy if exists "Committee can add highlights" on public.news_highlights;
create policy "Committee can add highlights"
  on public.news_highlights for insert to authenticated with check (public.news_can_manage());
drop policy if exists "Committee can change highlights" on public.news_highlights;
create policy "Committee can change highlights"
  on public.news_highlights for update to authenticated
  using (public.news_can_manage()) with check (public.news_can_manage());
drop policy if exists "Committee can delete highlights" on public.news_highlights;
create policy "Committee can delete highlights"
  on public.news_highlights for delete to authenticated using (public.news_can_manage());

drop policy if exists "Anyone can view highlight stories" on public.news_highlight_items;
create policy "Anyone can view highlight stories"
  on public.news_highlight_items for select to anon, authenticated
  using (exists (select 1 from public.news_highlights h where h.id = highlight_id and h.is_active));
drop policy if exists "Committee can view all highlight stories" on public.news_highlight_items;
create policy "Committee can view all highlight stories"
  on public.news_highlight_items for select to authenticated using (public.news_can_manage());
drop policy if exists "Committee can add highlight stories" on public.news_highlight_items;
create policy "Committee can add highlight stories"
  on public.news_highlight_items for insert to authenticated with check (public.news_can_manage());
drop policy if exists "Committee can change highlight stories" on public.news_highlight_items;
create policy "Committee can change highlight stories"
  on public.news_highlight_items for update to authenticated
  using (public.news_can_manage()) with check (public.news_can_manage());
drop policy if exists "Committee can delete highlight stories" on public.news_highlight_items;
create policy "Committee can delete highlight stories"
  on public.news_highlight_items for delete to authenticated using (public.news_can_manage());

grant select on public.news_highlights, public.news_highlight_items to anon, authenticated;
grant insert, update, delete on public.news_highlights, public.news_highlight_items to authenticated;

-- ---------------------------------------------------------------------
-- 5. Comments: replies, and comments copied over from Instagram
alter table public.news_comments alter column member_id drop not null;
alter table public.news_comments add column if not exists source text not null default 'site';
alter table public.news_comments add column if not exists parent_id uuid references public.news_comments(id) on delete cascade;
alter table public.news_comments add column if not exists ig_like_count int not null default 0;

alter table public.news_comments drop constraint if exists news_comments_source_check;
alter table public.news_comments add constraint news_comments_source_check check (
  (source = 'site' and member_id is not null) or (source = 'instagram' and member_id is null)
);
alter table public.news_comments drop constraint if exists news_comments_author_name_check;
alter table public.news_comments add constraint news_comments_author_name_check check (char_length(btrim(author_name)) between 1 and 80);
alter table public.news_comments drop constraint if exists news_comments_body_check;
alter table public.news_comments add constraint news_comments_body_check check (char_length(btrim(body)) between 1 and 2200);
alter table public.news_comments drop constraint if exists news_comments_ig_like_count_check;
alter table public.news_comments add constraint news_comments_ig_like_count_check check (ig_like_count between 0 and 10000000);

comment on column public.news_comments.source is 'site = written on the website by a member; instagram = copied over from the Instagram post by the committee.';
comment on column public.news_comments.author_name is 'For an Instagram comment, the Instagram username.';
comment on column public.news_comments.parent_id is 'The comment this replies to (always a top-level comment, like Instagram).';

create index if not exists news_comments_post_idx on public.news_comments (post_id, created_at);

-- Replies stay on the same post and one level deep. A member's own comment is always dated now; only the committee,
-- copying comments over from Instagram, can set the date.
create or replace function public.news_comments_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  par public.news_comments;
begin
  if new.source = 'site' then
    new.created_at := now();
    new.ig_like_count := 0;
  end if;
  if new.parent_id is not null then
    select * into par from public.news_comments where id = new.parent_id;
    if not found or par.post_id <> new.post_id then
      raise exception 'That comment isn''t on this post.' using errcode = '23514';
    end if;
    if par.parent_id is not null then
      new.parent_id := par.parent_id;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists news_comments_before_insert on public.news_comments;
create trigger news_comments_before_insert before insert on public.news_comments
  for each row execute function public.news_comments_before_insert();

drop policy if exists "Members can view comments" on public.news_comments;
create policy "Members can view comments"
  on public.news_comments for select
  to authenticated
  using (public.is_lacms_member() and public.news_post_is_public(post_id));

drop policy if exists "Anyone can view Instagram comments" on public.news_comments;
create policy "Anyone can view Instagram comments"
  on public.news_comments for select
  to anon, authenticated
  using (source = 'instagram' and public.news_post_is_public(post_id));

drop policy if exists "Committee can view all comments" on public.news_comments;
create policy "Committee can view all comments"
  on public.news_comments for select
  to authenticated
  using (public.news_can_manage());

drop policy if exists "Members can post a comment" on public.news_comments;
create policy "Members can post a comment"
  on public.news_comments for insert
  to authenticated
  with check (
    member_id = auth.uid()
    and source = 'site'
    and public.is_lacms_member()
    and public.news_post_is_public(post_id)
    and exists (select 1 from public.news_posts p where p.id = post_id and p.comments_enabled)
  );

drop policy if exists "Committee can copy Instagram comments" on public.news_comments;
create policy "Committee can copy Instagram comments"
  on public.news_comments for insert
  to authenticated
  with check (source = 'instagram' and member_id is null and public.news_can_manage());

drop policy if exists "Committee can edit Instagram comments" on public.news_comments;
create policy "Committee can edit Instagram comments"
  on public.news_comments for update
  to authenticated
  using (source = 'instagram' and public.news_can_manage())
  with check (source = 'instagram' and member_id is null and public.news_can_manage());

drop policy if exists "Committee can delete any comment" on public.news_comments;
create policy "Committee can delete any comment"
  on public.news_comments for delete
  to authenticated
  using (public.news_can_manage());

grant select on public.news_comments to anon, authenticated;
grant insert, update, delete on public.news_comments to authenticated;

-- ---------------------------------------------------------------------
-- 6. Storage. Public to read (pages show files with a plain URL; every path holds random ids, so a hidden or
-- scheduled post's files can't be guessed), committee-only to write.
-- Paths: posts/<post id>/<uuid>.<ext>, posts/<post id>/<uuid>-thumb.jpg,
--        highlights/<highlight id>/<uuid>.<ext>, highlights/<highlight id>/<uuid>-thumb.jpg / -cover.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('news-media', 'news-media', true, 52428800,
        array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Committee can upload news media" on storage.objects;
create policy "Committee can upload news media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'news-media'
    and public.news_can_manage()
    and name ~ '^(posts|highlights)/[0-9a-f-]{36}/[0-9a-f-]{36}(-thumb|-cover)?\.(jpg|png|webp|mp4|mov|webm)$'
  );

drop policy if exists "Committee can replace news media" on storage.objects;
create policy "Committee can replace news media"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'news-media' and public.news_can_manage())
  with check (bucket_id = 'news-media' and public.news_can_manage());

drop policy if exists "Committee can delete news media" on storage.objects;
create policy "Committee can delete news media"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'news-media' and public.news_can_manage());

-- ---------------------------------------------------------------------
-- 7. Saving a new order in one call (posts' media, highlights, or stories in a highlight).
create or replace function public.news_reorder(p_table text, p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not public.news_can_manage() then
    raise exception 'Only the committee can reorder the news feed' using errcode = '42501';
  end if;
  if p_table = 'media' then
    update public.news_media m set display_order = o.ord::int * 10
      from unnest(p_ids) with ordinality as o(id, ord) where m.id = o.id;
  elsif p_table = 'highlights' then
    update public.news_highlights h set display_order = o.ord::int * 10
      from unnest(p_ids) with ordinality as o(id, ord) where h.id = o.id;
  elsif p_table = 'stories' then
    update public.news_highlight_items s set display_order = o.ord::int * 10
      from unnest(p_ids) with ordinality as o(id, ord) where s.id = o.id;
  else
    raise exception 'Unknown list %', p_table using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.news_reorder(text, uuid[]) from public, anon;
grant execute on function public.news_reorder(text, uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- 8. The notification bell: posts without a title use the start of their caption. Old posts added with their
-- real (past) date don't count as new.
create or replace function public.get_my_notifications()
returns table (section text, new_count int, latest_title text, latest_at timestamptz)
language sql
stable
security invoker
set search_path = public
as $$
  with items as (
    select 'announcements'::text as section, a.title as title, a.published_at as at
      from public.announcements a where a.is_active and a.published_at <= now()
    union all
    select 'perks', d.partner_name, d.created_at
      from public.discounts d where d.is_active
    union all
    select 'perks', o.title, o.created_at
      from public.member_opportunities o where o.is_active
    union all
    select 'events', e.name, e.created_at
      from public.site_events e where e.is_active
    union all
    select 'news', coalesce(nullif(btrim(n.title), ''), nullif(left(regexp_replace(n.body, '\s+', ' ', 'g'), 80), ''), 'New post'), n.published_at
      from public.news_posts n where n.is_active and n.published_at <= now()
    union all
    select 'motm', coalesce(m.full_name, m.month_label), m.created_at
      from public.motm_winners m where m.is_active
    union all
    select 'gallery', coalesce(g.caption, 'New photo'), g.created_at
      from public.gallery_photos g where g.is_active
    union all
    select 'mmg', u.title, u.published_at
      from public.mmg_updates u where u.is_active and u.published_at <= now()
    union all
    select 'mmg', u.title, u.published_at
      from public.mmg_attendee_updates u where u.is_active and u.published_at <= now()
    union all
    select 'mmg', p.partner_name, p.created_at
      from public.mmg_perks p where p.is_active
    union all
    select 'resources', r.title, r.approved_at
      from public.resources r where r.status = 'approved' and not r.is_hidden and r.approved_at is not null
  )
  select i.section,
         count(*)::int,
         (array_agg(i.title order by i.at desc))[1],
         max(i.at)
  from items i
  left join public.notification_seen s
    on s.user_id = auth.uid() and s.section = i.section
  where i.at > coalesce(s.last_seen_at, public.my_account_created_at())
  group by i.section;
$$;
grant execute on function public.get_my_notifications() to authenticated;

-- Live updates for new posts already come through news_posts (migration 071).

commit;
