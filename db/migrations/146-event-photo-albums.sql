-- 146: Event photo albums.
--
-- Every event on the Events page can now have its own photo album, separate
-- from (but feeding into) the main Gallery:
--   * event_photos      - one row per photo, tied to a site_events row. Deleting
--                         an event deletes its album rows too.
--   * event-photos      - public storage bucket. Each photo is stored twice: the
--                         full-size image (long edge up to 2560px) and a small
--                         thumbnail (long edge 800px) used on the event cards and
--                         album grid so pages stay fast. Both are re-encoded in the
--                         browser before upload, which also strips location and
--                         camera data from the files.
--   * get_event_album_previews() - what the Events page calls once to know which
--                         events have photos, how many, and the few thumbnails that
--                         rotate on each card.
--
-- Who can add, edit and delete photos: anyone with the "Events" or the "Gallery"
-- dashboard section in Hub Access (president and Executive Committee by default).
-- Everyone else, signed in or not, can see the photos that are switched on for
-- events that are showing on the website. All of it is enforced here, not in the page.
--
-- in_main_gallery: on by default, so photos added to an event also appear in
-- the main Gallery slideshow. Untick it on a photo to keep it in the album only.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run.
-- Needs 058, 060/061 and 080. Safe to run again.

begin;

-- ---------------------------------------------------------------------
-- Who can manage albums.
create or replace function public.can_manage_event_photos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and (public.has_hub_access('dash_events') or public.has_hub_access('dash_gallery'));
$$;
revoke all on function public.can_manage_event_photos() from public, anon;
grant execute on function public.can_manage_event_photos() to authenticated;

-- ---------------------------------------------------------------------
-- The photos.
create table if not exists public.event_photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.site_events(id) on delete cascade,
  storage_path text not null unique,
  thumb_path text not null,
  width int not null check (width between 1 and 20000),
  height int not null check (height between 1 and 20000),
  caption text check (caption is null or char_length(caption) <= 300),
  display_order int not null default 0,
  is_cover boolean not null default false,
  is_active boolean not null default true,
  in_main_gallery boolean not null default true,
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

comment on table public.event_photos is 'Photos in an event''s album (events.html cards + event-album.html). Files live in the public event-photos bucket.';
comment on column public.event_photos.storage_path is 'Full-size image, path within the event-photos bucket.';
comment on column public.event_photos.thumb_path is 'Small version (long edge 800px) for cards and the album grid.';
comment on column public.event_photos.is_cover is 'Shown first on the event card. At most one per event.';
comment on column public.event_photos.is_active is 'Untick to hide a photo without deleting it.';
comment on column public.event_photos.in_main_gallery is 'Also show this photo in the main Gallery slideshow (gallery.html).';

create index if not exists event_photos_event_idx on public.event_photos (event_id, display_order, created_at);
create unique index if not exists event_photos_one_cover on public.event_photos (event_id) where is_cover;

alter table public.event_photos enable row level security;

drop policy if exists "Anyone can view event photos" on public.event_photos;
create policy "Anyone can view event photos"
  on public.event_photos for select
  to anon, authenticated
  using (
    is_active
    and exists (select 1 from public.site_events e where e.id = event_id and e.is_active)
  );

drop policy if exists "Committee can view all event photos" on public.event_photos;
create policy "Committee can view all event photos"
  on public.event_photos for select
  to authenticated
  using (public.can_manage_event_photos());

drop policy if exists "Committee can add event photos" on public.event_photos;
create policy "Committee can add event photos"
  on public.event_photos for insert
  to authenticated
  with check (public.can_manage_event_photos());

drop policy if exists "Committee can change event photos" on public.event_photos;
create policy "Committee can change event photos"
  on public.event_photos for update
  to authenticated
  using (public.can_manage_event_photos())
  with check (public.can_manage_event_photos());

drop policy if exists "Committee can delete event photos" on public.event_photos;
create policy "Committee can delete event photos"
  on public.event_photos for delete
  to authenticated
  using (public.can_manage_event_photos());

grant select on public.event_photos to anon, authenticated;
grant insert, update, delete on public.event_photos to authenticated;

-- Making a photo the cover clears the old cover in the same event first, so the
-- page only ever has to send one update.
create or replace function public.event_photos_single_cover()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.is_cover and (tg_op = 'INSERT' or not coalesce(old.is_cover, false)) then
    update public.event_photos set is_cover = false
     where event_id = new.event_id and is_cover and id <> new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists event_photos_single_cover on public.event_photos;
create trigger event_photos_single_cover
  before insert or update of is_cover on public.event_photos
  for each row execute function public.event_photos_single_cover();

-- ---------------------------------------------------------------------
-- Storage. Public to read (the page shows them with a plain URL), committee-only
-- to write. Files are always <event id>/<uuid>.jpg and <event id>/<uuid>-thumb.jpg.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-photos', 'event-photos', true, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Committee can upload event photos" on storage.objects;
create policy "Committee can upload event photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'event-photos'
    and public.can_manage_event_photos()
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-thumb)?\.(jpg|png|webp)$'
  );

drop policy if exists "Committee can replace event photos" on storage.objects;
create policy "Committee can replace event photos"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'event-photos' and public.can_manage_event_photos())
  with check (bucket_id = 'event-photos' and public.can_manage_event_photos());

drop policy if exists "Committee can delete event photos" on storage.objects;
create policy "Committee can delete event photos"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'event-photos' and public.can_manage_event_photos());

-- ---------------------------------------------------------------------
-- One call for the whole Events page: every event with photos, its photo count,
-- and up to p_per_event thumbnails (cover first, then album order) for the card.
-- security invoker, so the policies above decide what each visitor sees.
create or replace function public.get_event_album_previews(p_per_event int default 6)
returns table (event_slug text, photo_count int, photos jsonb)
language sql
stable
security invoker
set search_path = public
as $$
  with p as (
    select e.slug, ph.thumb_path, ph.width, ph.height,
           row_number() over (partition by ph.event_id order by ph.is_cover desc, ph.display_order, ph.created_at) as rn,
           count(*) over (partition by ph.event_id) as n
      from public.event_photos ph
      join public.site_events e on e.id = ph.event_id
     where ph.is_active and e.is_active
  )
  select slug, n::int,
         jsonb_agg(jsonb_build_object('thumb', thumb_path, 'w', width, 'h', height) order by rn)
    from p
   where rn <= least(greatest(coalesce(p_per_event, 6), 1), 12)
   group by slug, n;
$$;
revoke all on function public.get_event_album_previews(int) from public;
grant execute on function public.get_event_album_previews(int) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Saving a new photo order in one call (the album page sends every photo id in
-- the order it should show). Only the committee can do it.
create or replace function public.reorder_event_photos(p_event uuid, p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not public.can_manage_event_photos() then
    raise exception 'Only the committee can reorder event photos' using errcode = '42501';
  end if;
  update public.event_photos ph
     set display_order = o.ord::int * 10
    from unnest(p_ids) with ordinality as o(id, ord)
   where ph.id = o.id and ph.event_id = p_event;
end;
$$;
revoke all on function public.reorder_event_photos(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_event_photos(uuid, uuid[]) to authenticated;

commit;
