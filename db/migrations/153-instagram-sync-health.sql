-- 153: Make sure the hourly Instagram job really runs, and show its health on the News page
-- (Import from Instagram window). README-members-setup.md, section 194.
--
-- Why: if pg_cron / pg_net were switched on AFTER migration 148 was run, 148 never scheduled the hourly job, so
-- likes/comments didn't refresh and new stories weren't saved, with nothing on screen saying so.
--
--   * (Re)schedules the hourly job 'lacms-instagram-sync' (safe to repeat).
--   * instagram_status() now also returns: cron_job (is the job scheduled), cron_last_run / cron_last_status /
--     cron_last_message (the job's last run), archive_ready (migration 149 run), archived_stories, last_story_at.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run. Needs 147, 148 and 149. Safe to run again.
-- Before running: Database -> Extensions -> turn on pg_cron and pg_net.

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
    raise notice 'Hourly Instagram job scheduled.';
  else
    raise notice 'Hourly Instagram job NOT scheduled: turn on pg_cron and pg_net in Database -> Extensions, then run this file again.';
  end if;
end;
$$;

create or replace function public.instagram_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c public.instagram_connection;
  has_cron boolean := exists (select 1 from pg_extension where extname = 'pg_cron');
  has_net boolean := exists (select 1 from pg_extension where extname = 'pg_net');
  job_on boolean := false;
  last_run jsonb := null;
  archive boolean := to_regclass('public.news_story_archive') is not null;
  archived bigint := null;
  last_story timestamptz := null;
begin
  if not public.news_can_manage() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into c from public.instagram_connection where id = 1;
  if has_cron then
    begin
      execute $q$select exists (select 1 from cron.job where jobname = 'lacms-instagram-sync' and active)$q$ into job_on;
      execute $q$select jsonb_build_object('at', d.start_time, 'status', d.status, 'message', left(d.return_message, 300))
                 from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                 where j.jobname = 'lacms-instagram-sync' order by d.start_time desc limit 1$q$ into last_run;
    exception when others then null;
    end;
  end if;
  if archive then
    execute 'select count(*), max(posted_at) from public.news_story_archive' into archived, last_story;
  end if;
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
    'cron', has_cron and has_net,
    'cron_job', job_on,
    'cron_last_run', last_run -> 'at',
    'cron_last_status', last_run ->> 'status',
    'cron_last_message', last_run ->> 'message',
    'archive_ready', archive,
    'archived_stories', archived,
    'last_story_at', last_story
  );
end;
$$;
revoke all on function public.instagram_status() from public, anon;
grant execute on function public.instagram_status() to authenticated;
