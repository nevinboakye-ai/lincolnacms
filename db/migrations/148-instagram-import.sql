-- 148: Import posts straight from Instagram, and keep their likes and comments up to date.
--
-- Works with the official Instagram API (Instagram API with Instagram Login), using LACMS's own Instagram account.
-- Paste the link to one of our Instagram posts on the News page and the Edge Function `instagram-sync` copies over
-- the photos and videos (carousels too), the caption, the date it was posted, its likes and every comment and reply.
-- After that, the same function runs every hour and refreshes each linked post about once a day: likes, the caption
-- (unless that's switched off for a post) and comments (new ones added, deleted ones removed).
--
-- What this adds
--   * news_posts.instagram_media_id  - the Instagram id of the post it came from (one website post per Instagram post)
--   * news_posts.ig_sync              - keep the caption in step with Instagram (likes and comments always sync)
--   * news_posts.ig_synced_at         - when it was last refreshed
--   * news_posts.ig_missing_since     - set if the post was deleted or archived on Instagram. The website copy, its
--                                       photos and comments are kept until the committee removes it.
--   * news_comments.instagram_comment_id - the Instagram id of a synced comment
--   * instagram_connection           - one private row: the access token (it renews itself) and the last sync's result.
--                                       No policies, so only the Edge Function (service role) can read the token.
--   * instagram_status()              - what the committee sees: connected account, token expiry, last sync, errors.
--   * set_instagram_auto_sync(bool)   - turn the daily refresh off/on.
--   * An hourly pg_cron job that calls the Edge Function (needs the pg_cron and pg_net extensions; see README
--     section 193 if this part reports that they're missing).
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run. Needs 147. Safe to run again.

begin;

create extension if not exists pgcrypto;

alter table public.news_posts add column if not exists instagram_media_id text;
alter table public.news_posts add column if not exists ig_sync boolean not null default true;
alter table public.news_posts add column if not exists ig_synced_at timestamptz;
alter table public.news_posts add column if not exists ig_missing_since timestamptz;
create unique index if not exists news_posts_instagram_media_id_key on public.news_posts (instagram_media_id) where instagram_media_id is not null;

comment on column public.news_posts.instagram_media_id is 'Set when the post was imported from Instagram; its likes and comments then refresh daily.';
comment on column public.news_posts.ig_missing_since is 'Set when the Instagram post was deleted or archived. The website copy is never removed automatically; the committee decides.';
comment on column public.news_posts.ig_sync is 'For imported posts: keep the caption the same as on Instagram. Likes and comments always refresh.';

alter table public.news_comments add column if not exists instagram_comment_id text;
create unique index if not exists news_comments_instagram_comment_id_key on public.news_comments (instagram_comment_id);

comment on column public.news_comments.instagram_comment_id is 'Set for comments brought over automatically from Instagram. Removed here if deleted there.';

create table if not exists public.instagram_connection (
  id int primary key default 1 check (id = 1),
  access_token text,
  token_expires_at timestamptz,
  token_refreshed_at timestamptz,
  ig_user_id text,
  ig_username text,
  connected_by uuid,
  cron_secret text not null default encode(gen_random_bytes(24), 'hex'),
  auto_sync boolean not null default true,
  last_sync_at timestamptz,
  last_sync_result jsonb,
  last_error text,
  last_error_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.instagram_connection (id) values (1) on conflict (id) do nothing;

comment on table public.instagram_connection is 'Private: the Instagram access token used by the instagram-sync Edge Function. No policies on purpose.';

alter table public.instagram_connection enable row level security;
revoke all on public.instagram_connection from anon, authenticated;

create or replace function public.instagram_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c public.instagram_connection;
begin
  if not public.news_can_manage() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into c from public.instagram_connection where id = 1;
  return jsonb_build_object(
    'connected', c.access_token is not null,
    'username', c.ig_username,
    'token_expires_at', c.token_expires_at,
    'auto_sync', coalesce(c.auto_sync, true),
    'last_sync_at', c.last_sync_at,
    'last_sync_result', c.last_sync_result,
    'last_error', c.last_error,
    'last_error_at', c.last_error_at,
    'linked_posts', (select count(*) from public.news_posts where instagram_media_id is not null),
    'missing_posts', (select count(*) from public.news_posts where ig_missing_since is not null),
    'cron', exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net')
  );
end;
$$;
revoke all on function public.instagram_status() from public, anon;
grant execute on function public.instagram_status() to authenticated;

create or replace function public.set_instagram_auto_sync(p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.news_can_manage() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.instagram_connection set auto_sync = coalesce(p_on, true), updated_at = now() where id = 1;
end;
$$;
revoke all on function public.set_instagram_auto_sync(boolean) from public, anon;
grant execute on function public.set_instagram_auto_sync(boolean) to authenticated;

commit;

-- ---------------------------------------------------------------------
-- The hourly refresh. Kept outside the transaction above so that, if the extensions can't be turned on here, the rest
-- still installs; the committee screen then says the daily refresh isn't set up and "Sync now" still works.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron could not be enabled here (%). Turn it on in Database -> Extensions, then run this file again.', sqlerrm;
  end;
  begin
    create extension if not exists pg_net with schema extensions;
  exception when others then
    raise notice 'pg_net could not be enabled here (%). Turn it on in Database -> Extensions, then run this file again.', sqlerrm;
  end;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'lacms-instagram-sync';
    perform cron.schedule(
      'lacms-instagram-sync',
      '17 * * * *',
      $job$
        select net.http_post(
          url := 'https://ghzmhunwghubmpvqbike.supabase.co/functions/v1/instagram-sync',
          headers := jsonb_build_object('Content-Type', 'application/json',
                                        'x-cron-secret', (select cron_secret from public.instagram_connection where id = 1)),
          body := '{"action":"sync"}'::jsonb,
          timeout_milliseconds := 140000
        )
        where exists (select 1 from public.instagram_connection where id = 1 and access_token is not null and auto_sync);
      $job$
    );
  else
    raise notice 'Hourly Instagram refresh not scheduled: pg_cron and pg_net are both needed.';
  end if;
end;
$$;
