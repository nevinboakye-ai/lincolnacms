-- 150: Instagram posts and stories on each event, and an article for every event.
--
-- What this adds
--   * event_ig_items - the Instagram posts and stories attached to an event, shown on its page
--                      (event-album.html, "From Instagram") and usable inside its article.
--       - A post is a link to a row in news_posts (the News feed, migrations 147-149), so imported posts are reused
--         with their photos, carousel, caption and likes. Hiding or deleting the post on the News page hides it here.
--       - A story is the event's own copy of the photo or video (event-photos bucket, under <event id>/ig/). It can
--         come from the saved story archive, a News highlight, or a file uploaded straight from a phone. Because it's
--         a copy, deleting the original highlight or archived story doesn't break the event.
--       - phase: promo (the build-up), day (on the day) or recap (after). Filled in from the dates when attached;
--         the committee can change it.
--   * event_articles - one article per event, written and edited on the website (event-story.html). The working
--                      copy (draft) and the live copy (published) are kept apart, so edits can be saved as often as
--                      you like and only go live when someone presses Publish. Visitors never see the draft.
--   * event_article_revisions - a copy of the article every time it's published (and before a restore), so an
--                      older version can be brought back.
--   * get_event_article(slug)  - the live article for visitors.
--   * get_event_extras()       - for the Events page: which events have Instagram content and a live article.
--   * save_event_article_draft / publish_event_article / unpublish_event_article - committee saving, with a
--                      check that stops two people silently overwriting each other's edits.
--
-- Who can manage it: anyone with the Events or Gallery section in Hub Access (as for photo albums, migration 146),
-- or with News feed: post and edit (migration 147). The president always can. All of it is enforced here.
--
-- Storage: the event-photos bucket now also takes story videos (mp4, mov, webm up to 50 MB) and article
-- pictures, under <event id>/ig/ and <event id>/article/.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run.
-- Needs 058, 080, 146 and 147 (and 149 for the story archive). Safe to run again.

begin;

-- ---------------------------------------------------------------------
-- 0. Who can manage event content.
create or replace function public.event_content_can_manage()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and (
       coalesce(public.can_manage_event_photos(), false)
       or coalesce(public.news_can_manage(), false)
     );
$$;
revoke all on function public.event_content_can_manage() from public, anon;
grant execute on function public.event_content_can_manage() to authenticated;

-- ---------------------------------------------------------------------
-- 1. Instagram posts and stories on an event.
create table if not exists public.event_ig_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.site_events(id) on delete cascade,
  kind text not null check (kind in ('post', 'story')),
  phase text not null default 'day' check (phase in ('promo', 'day', 'recap')),
  -- posts
  news_post_id uuid references public.news_posts(id) on delete cascade,
  -- stories (the event's own copy)
  media_kind text check (media_kind in ('image', 'video')),
  storage_path text,
  thumb_path text,
  width int check (width is null or width between 1 and 20000),
  height int check (height is null or height between 1 and 20000),
  duration_s numeric(8, 2) check (duration_s is null or duration_s between 0 and 3600),
  posted_at timestamptz,
  source text not null default 'upload' check (source in ('news', 'archive', 'highlight', 'upload')),
  source_ref text check (source_ref is null or char_length(source_ref) <= 200),
  link_url text check (link_url is null or (link_url ~* '^https://[^\s]+$' and char_length(link_url) <= 500)),
  -- both
  note text check (note is null or char_length(note) <= 300),
  display_order int not null default 0,
  is_active boolean not null default true,
  added_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint event_ig_items_shape check (
    (kind = 'post' and news_post_id is not null and storage_path is null)
    or (kind = 'story' and news_post_id is null and storage_path is not null and thumb_path is not null
        and media_kind is not null and width is not null and height is not null and posted_at is not null)
  ),
  constraint event_ig_items_story_path check (
    storage_path is null or (storage_path ~ '^[0-9a-f-]{36}/ig/' and thumb_path ~ '^[0-9a-f-]{36}/ig/')
  )
);

comment on table public.event_ig_items is 'Instagram posts (links to news_posts) and stories (own copies in event-photos/<event>/ig/) attached to an event.';
comment on column public.event_ig_items.phase is 'promo = the build-up, day = on the day, recap = afterwards.';
comment on column public.event_ig_items.source is 'Where a story came from: archive (saved automatically), highlight (a News highlight) or upload. Posts: news.';
comment on column public.event_ig_items.source_ref is 'The archive''s instagram_media_id or the highlight item id, so the same story isn''t attached twice.';
comment on column public.event_ig_items.note is 'Optional line from the committee shown with the post or story.';

create unique index if not exists event_ig_items_post_once on public.event_ig_items (event_id, news_post_id) where news_post_id is not null;
create unique index if not exists event_ig_items_story_once on public.event_ig_items (event_id, source, source_ref) where source_ref is not null;
create index if not exists event_ig_items_event_idx on public.event_ig_items (event_id, phase, display_order, created_at);

alter table public.event_ig_items enable row level security;

drop policy if exists "Anyone can view event Instagram" on public.event_ig_items;
create policy "Anyone can view event Instagram"
  on public.event_ig_items for select
  to anon, authenticated
  using (
    is_active
    and exists (select 1 from public.site_events e where e.id = event_id and e.is_active)
    and (news_post_id is null or public.news_post_is_public(news_post_id))
  );

drop policy if exists "Committee can view all event Instagram" on public.event_ig_items;
create policy "Committee can view all event Instagram"
  on public.event_ig_items for select to authenticated using (public.event_content_can_manage());

drop policy if exists "Committee can add event Instagram" on public.event_ig_items;
create policy "Committee can add event Instagram"
  on public.event_ig_items for insert to authenticated with check (public.event_content_can_manage());

drop policy if exists "Committee can change event Instagram" on public.event_ig_items;
create policy "Committee can change event Instagram"
  on public.event_ig_items for update to authenticated
  using (public.event_content_can_manage()) with check (public.event_content_can_manage());

drop policy if exists "Committee can delete event Instagram" on public.event_ig_items;
create policy "Committee can delete event Instagram"
  on public.event_ig_items for delete to authenticated using (public.event_content_can_manage());

grant select on public.event_ig_items to anon, authenticated;
grant insert, update, delete on public.event_ig_items to authenticated;

-- New order in one call (the page sends every id in the order it should show).
create or replace function public.reorder_event_ig_items(p_event uuid, p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not public.event_content_can_manage() then
    raise exception 'Only the committee can reorder this.' using errcode = '42501';
  end if;
  update public.event_ig_items it
     set display_order = o.ord::int * 10
    from unnest(p_ids) with ordinality as o(id, ord)
   where it.id = o.id and it.event_id = p_event;
end;
$$;
revoke all on function public.reorder_event_ig_items(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_event_ig_items(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Articles.
--
-- A document (draft or published) is JSON:
--   { "title": text, "dek": text, "byline": text, "cover": {"path","w","h"} | null,
--     "chapters": { "before": {"blocks": [...]}, "day": {...}, "after": {...} } }
-- Blocks are built and cleaned by js/event-story.js; the database checks the size and the basic shape.
create table if not exists public.event_articles (
  event_id uuid primary key references public.site_events(id) on delete cascade,
  draft jsonb not null default '{}'::jsonb,
  published jsonb,
  published_at timestamptz,
  first_published_at timestamptz,
  published_by uuid,
  draft_updated_at timestamptz not null default now(),
  draft_updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint event_articles_draft_shape check (jsonb_typeof(draft) = 'object' and pg_column_size(draft) <= 400000),
  constraint event_articles_published_shape check (published is null or (jsonb_typeof(published) = 'object' and pg_column_size(published) <= 400000))
);

comment on table public.event_articles is 'The article for an event (event-story.html): draft = working copy, published = what visitors see.';

alter table public.event_articles enable row level security;

-- Visitors read the live article through get_event_article(), never the table (so drafts stay private).
drop policy if exists "Committee can view event articles" on public.event_articles;
create policy "Committee can view event articles"
  on public.event_articles for select to authenticated using (public.event_content_can_manage());

drop policy if exists "Committee can delete event articles" on public.event_articles;
create policy "Committee can delete event articles"
  on public.event_articles for delete to authenticated using (public.event_content_can_manage());

revoke all on public.event_articles from anon;
revoke insert, update on public.event_articles from authenticated;
grant select, delete on public.event_articles to authenticated;

create table if not exists public.event_article_revisions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.site_events(id) on delete cascade,
  doc jsonb not null,
  reason text not null default 'publish' check (reason in ('publish', 'before_restore', 'unpublish')),
  saved_by uuid default auth.uid(),
  saved_by_name text,
  saved_at timestamptz not null default now()
);
create index if not exists event_article_revisions_idx on public.event_article_revisions (event_id, saved_at desc);

alter table public.event_article_revisions enable row level security;
drop policy if exists "Committee can view article history" on public.event_article_revisions;
create policy "Committee can view article history"
  on public.event_article_revisions for select to authenticated using (public.event_content_can_manage());
revoke all on public.event_article_revisions from anon;
revoke insert, update, delete on public.event_article_revisions from authenticated;
grant select on public.event_article_revisions to authenticated;

-- The name shown in the history list.
create or replace function public.event_article_editor_name()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select nullif(btrim(m.full_name), '') from public.members m where m.id = auth.uid()),
    (select split_part(u.email, '@', 1) from auth.users u where u.id = auth.uid()),
    'Committee'
  );
$$;
revoke all on function public.event_article_editor_name() from public, anon;

-- Saves the working copy. p_base is the draft_updated_at the editor started from: if someone else has saved since,
-- nothing is saved and the error says so, unless p_force is true.
create or replace function public.save_event_article_draft(p_event uuid, p_doc jsonb, p_base timestamptz default null, p_force boolean default false)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  cur timestamptz;
  stamp timestamptz := clock_timestamp();
begin
  if not public.event_content_can_manage() then
    raise exception 'Only the committee can edit event articles.' using errcode = '42501';
  end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then
    raise exception 'The article is empty or damaged.' using errcode = '22023';
  end if;
  if pg_column_size(p_doc) > 400000 then
    raise exception 'The article is too long to save. Split it up or remove some blocks.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.site_events where id = p_event) then
    raise exception 'That event doesn''t exist.' using errcode = '23503';
  end if;

  select draft_updated_at into cur from public.event_articles where event_id = p_event for update;
  if not found then
    insert into public.event_articles (event_id, draft, draft_updated_at, draft_updated_by)
    values (p_event, p_doc, stamp, auth.uid());
    return stamp;
  end if;
  if not p_force and p_base is not null and cur is distinct from p_base then
    raise exception 'Someone else saved this article while you were editing.' using hint = cur::text;
  end if;
  update public.event_articles set draft = p_doc, draft_updated_at = stamp, draft_updated_by = auth.uid()
   where event_id = p_event;
  return stamp;
end;
$$;
revoke all on function public.save_event_article_draft(uuid, jsonb, timestamptz, boolean) from public, anon;
grant execute on function public.save_event_article_draft(uuid, jsonb, timestamptz, boolean) to authenticated;

-- Puts the working copy live and keeps a copy in the history. The draft must have been saved first.
create or replace function public.publish_event_article(p_event uuid, p_base timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.event_articles;
  stamp timestamptz := clock_timestamp();
begin
  if not public.event_content_can_manage() then
    raise exception 'Only the committee can publish event articles.' using errcode = '42501';
  end if;
  select * into a from public.event_articles where event_id = p_event for update;
  if not found then
    raise exception 'Write something before publishing.' using errcode = '22023';
  end if;
  if p_base is not null and a.draft_updated_at is distinct from p_base then
    raise exception 'Someone else saved this article while you were editing.' using hint = a.draft_updated_at::text;
  end if;
  if coalesce(btrim(a.draft ->> 'title'), '') = '' then
    raise exception 'Give the article a headline before publishing.' using errcode = '22023';
  end if;
  update public.event_articles
     set published = a.draft, published_at = stamp, published_by = auth.uid(),
         first_published_at = coalesce(first_published_at, stamp)
   where event_id = p_event;
  insert into public.event_article_revisions (event_id, doc, reason, saved_by, saved_by_name)
  values (p_event, a.draft, 'publish', auth.uid(), public.event_article_editor_name());
  -- Keep the 40 most recent copies per event.
  delete from public.event_article_revisions r
   where r.event_id = p_event
     and r.id not in (select id from public.event_article_revisions where event_id = p_event order by saved_at desc limit 40);
  return stamp;
end;
$$;
revoke all on function public.publish_event_article(uuid, timestamptz) from public, anon;
grant execute on function public.publish_event_article(uuid, timestamptz) to authenticated;

-- Takes the article off the website. The working copy stays, and so does the history.
create or replace function public.unpublish_event_article(p_event uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.event_articles;
begin
  if not public.event_content_can_manage() then
    raise exception 'Only the committee can unpublish event articles.' using errcode = '42501';
  end if;
  select * into a from public.event_articles where event_id = p_event for update;
  if not found or a.published is null then return; end if;
  insert into public.event_article_revisions (event_id, doc, reason, saved_by, saved_by_name)
  values (p_event, a.published, 'unpublish', auth.uid(), public.event_article_editor_name());
  update public.event_articles set published = null, published_at = null where event_id = p_event;
end;
$$;
revoke all on function public.unpublish_event_article(uuid) from public, anon;
grant execute on function public.unpublish_event_article(uuid) to authenticated;

-- Brings an older version back as the working copy (not live until published). The current working copy is kept
-- in the history first, so a restore can itself be undone.
create or replace function public.restore_event_article_revision(p_revision uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.event_article_revisions;
  a public.event_articles;
  stamp timestamptz := clock_timestamp();
begin
  if not public.event_content_can_manage() then
    raise exception 'Only the committee can restore event articles.' using errcode = '42501';
  end if;
  select * into r from public.event_article_revisions where id = p_revision;
  if not found then raise exception 'That version no longer exists.' using errcode = '22023'; end if;
  select * into a from public.event_articles where event_id = r.event_id for update;
  if found then
    insert into public.event_article_revisions (event_id, doc, reason, saved_by, saved_by_name)
    values (r.event_id, a.draft, 'before_restore', auth.uid(), public.event_article_editor_name());
    update public.event_articles set draft = r.doc, draft_updated_at = stamp, draft_updated_by = auth.uid() where event_id = r.event_id;
  else
    insert into public.event_articles (event_id, draft, draft_updated_at, draft_updated_by) values (r.event_id, r.doc, stamp, auth.uid());
  end if;
  return stamp;
end;
$$;
revoke all on function public.restore_event_article_revision(uuid) from public, anon;
grant execute on function public.restore_event_article_revision(uuid) to authenticated;

-- The live article, for everyone. Only when the event is showing on the website and the article is published.
create or replace function public.get_event_article(p_slug text)
returns table (doc jsonb, published_at timestamptz, first_published_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select a.published, a.published_at, a.first_published_at
    from public.event_articles a
    join public.site_events e on e.id = a.event_id
   where e.slug = p_slug and e.is_active and a.published is not null;
$$;
revoke all on function public.get_event_article(text) from public;
grant execute on function public.get_event_article(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. For the Events page: one call for which events have Instagram content and a live article.
create or replace function public.get_event_extras()
returns table (event_slug text, post_count int, story_count int, article_title text, article_cover jsonb, article_published_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with ig as (
    select it.event_id,
           count(*) filter (where it.kind = 'post')::int as posts,
           count(*) filter (where it.kind = 'story')::int as stories
      from public.event_ig_items it
     where it.is_active and (it.news_post_id is null or public.news_post_is_public(it.news_post_id))
     group by it.event_id
  )
  select e.slug,
         coalesce(ig.posts, 0),
         coalesce(ig.stories, 0),
         nullif(btrim(a.published ->> 'title'), ''),
         case when jsonb_typeof(a.published -> 'cover') = 'object' then a.published -> 'cover' end,
         a.published_at
    from public.site_events e
    left join ig on ig.event_id = e.id
    left join public.event_articles a on a.event_id = e.id and a.published is not null
   where e.is_active and (ig.event_id is not null or a.event_id is not null);
$$;
revoke all on function public.get_event_extras() from public;
grant execute on function public.get_event_extras() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Storage: story copies and article pictures in the event-photos bucket.
update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']
 where id = 'event-photos';

drop policy if exists "Committee can upload event Instagram and article files" on storage.objects;
create policy "Committee can upload event Instagram and article files"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'event-photos'
    and public.event_content_can_manage()
    and name ~ '^[0-9a-f-]{36}/(ig|article)/[0-9a-f-]{36}(-thumb)?\.(jpg|png|webp|mp4|mov|webm)$'
  );

drop policy if exists "Committee can delete event Instagram and article files" on storage.objects;
create policy "Committee can delete event Instagram and article files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'event-photos'
    and public.event_content_can_manage()
    and name ~ '^[0-9a-f-]{36}/(ig|article)/'
  );

commit;
