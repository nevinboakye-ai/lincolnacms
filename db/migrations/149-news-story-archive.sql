-- 149: Story archive for the News page highlights (README-members-setup.md, section 194).
--
-- Instagram only shares a story through its API while it's live (24 hours), and it doesn't share highlights at all.
-- So the hourly instagram-sync job (migration 148) now saves every live story of @lincolnacms here: the photo, or the
-- video plus a still frame, with the date it was posted. On the News page the committee can then pick saved stories
-- into a highlight (Edit highlight -> Import stories), alongside stories from Instagram's "Download your information"
-- export for older ones.
--
--   * news_story_archive - one row per saved story. Committee only (it's a back room, not shown publicly).
--     Files live in the public news-media bucket under archive/; only the Edge Function writes them.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run. Needs 147 and 148. Safe to run again.

begin;

create table if not exists public.news_story_archive (
  id uuid primary key default gen_random_uuid(),
  instagram_media_id text not null unique,
  kind text not null default 'image' check (kind in ('image', 'video')),
  storage_path text not null,
  thumb_path text not null,
  width int not null default 1080 check (width between 1 and 20000),
  height int not null default 1920 check (height between 1 and 20000),
  posted_at timestamptz not null,
  permalink text,
  captured_at timestamptz not null default now()
);

comment on table public.news_story_archive is 'Instagram stories saved automatically while live (instagram-sync), ready to be added to News highlights.';

create index if not exists news_story_archive_posted_idx on public.news_story_archive (posted_at desc);

alter table public.news_story_archive enable row level security;

drop policy if exists "Committee can view saved stories" on public.news_story_archive;
create policy "Committee can view saved stories"
  on public.news_story_archive for select to authenticated using (public.news_can_manage());

drop policy if exists "Committee can delete saved stories" on public.news_story_archive;
create policy "Committee can delete saved stories"
  on public.news_story_archive for delete to authenticated using (public.news_can_manage());

revoke all on public.news_story_archive from anon;
grant select, delete on public.news_story_archive to authenticated;

commit;
