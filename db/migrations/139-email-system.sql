-- 139: The Email section becomes a full email system
--
-- Until now Dashboard > Email sent one plain message at a time from the browser, with groups
-- built mostly around Sankofa. This adds what a whole society needs:
--
--   * email_campaigns   - every email you write: a plain message, an event ticket or an online
--                         meeting invitation. Drafts and scheduled sends live here too, so any
--                         committee member with the Email tile can pick them up on any device.
--   * email_recipients  - one row per person per email: their own private link (ticket page,
--                         unsubscribe), whether it was sent, delivered, opened, clicked or bounced,
--                         and for tickets their ticket code and when they were checked in at the door.
--   * email_suppressions - addresses that must not get society updates: people who pressed
--                         Unsubscribe (any address, with or without an account), addresses that
--                         bounced for good, and people who marked an email as spam.
--   * email_webhook_events - delivery events already processed (so a retried webhook counts once).
--   * account_email_templates gets a "kind" and saved event / meeting details, so a ticket or a
--     meeting invitation can be saved as a template too.
--
-- Functions:
--   email_audience()               everyone the Email section can write to, with course (and the
--                                  Members Hub course space it belongs to), year, role and type.
--   email_ticket(token)            the ticket page (ticket.html): anyone holding the private link.
--   email_ticket_check_in(...)     the door: the president, or anyone with the Email or Events tile.
--   email_ticket_find(code)        the door, by typing the code printed on the ticket.
--   email_unsubscribe_info/
--   email_unsubscribe(token, on)   the unsubscribe page (unsubscribe.html), from the link in an email.
--   email_claim_recipients(...)    used only by the send-campaign Edge Function (service role).
--
-- Sending itself is done by two new Edge Functions (see README-members-setup.md, section 190):
-- send-campaign (sends, previews, test sends, scheduled sends) and email-hooks (delivery tracking
-- from Resend and one-click unsubscribe). The old send-account-email function is unchanged and still
-- sends the account emails.
--
-- Who can do what: everything here is "the president, or anyone given the Email tile" (dash_email,
-- migration 098), except checking tickets in at the door, which the Events tile can do as well.
--
-- Safe to run more than once. Needs 025, 060, 098, 110 and 136.

begin;

-- ---------------------------------------------------------------------
-- 1. Emails (campaigns)
create table if not exists public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'message' check (kind in ('message', 'ticket', 'meeting')),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent', 'cancelled')),
  subject text not null default '' check (char_length(subject) <= 150),
  preheader text check (preheader is null or char_length(preheader) <= 150),
  body text not null default '' check (char_length(body) <= 10000),
  from_name text check (from_name is null or char_length(btrim(from_name)) between 2 and 40),
  essential boolean not null default false,
  -- The details of the event or meeting for tickets and invitations:
  -- { title, starts_at, ends_at, all_day, venue, address, ticket_type, admits, dress_code, notes,
  --   event_slug, meeting_url, platform, meeting_id, passcode, calendar }
  details jsonb not null default '{}'::jsonb,
  -- How the people were chosen, so a draft can be opened again exactly as it was.
  audience jsonb not null default '{}'::jsonb,
  audience_label text,
  recipient_count int not null default 0,
  send_at timestamptz,
  calendar_sequence int not null default 0,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  last_error text
);

create index if not exists email_campaigns_status_idx on public.email_campaigns (status, send_at);
create index if not exists email_campaigns_created_idx on public.email_campaigns (created_at desc);

-- ---------------------------------------------------------------------
-- 2. One row per person per email
create table if not exists public.email_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.email_campaigns (id) on delete cascade,
  email text not null check (position('@' in email) > 1 and char_length(email) <= 254),
  name text,
  kind text,
  -- Values filled into the message for this person: first_name, course, year, phase, circle ...
  merge jsonb not null default '{}'::jsonb,
  token uuid not null default gen_random_uuid() unique,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  error text,
  claimed_at timestamptz,
  attempts int not null default 0,
  resend_id text,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  open_count int not null default 0,
  clicked_at timestamptz,
  click_count int not null default 0,
  bounced_at timestamptz,
  complained_at timestamptz,
  last_event text,
  ticket_code text unique,
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists email_recipients_one_each on public.email_recipients (campaign_id, lower(email));
create index if not exists email_recipients_queue_idx on public.email_recipients (campaign_id, status);
create index if not exists email_recipients_resend_idx on public.email_recipients (resend_id) where resend_id is not null;
create index if not exists email_recipients_email_idx on public.email_recipients (lower(email), created_at desc);

-- Ticket codes are short, easy to read out at the door, and never reuse look-alike characters (no 0/O, 1/I/L).
create or replace function public.email_new_ticket_code()
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
  i int;
begin
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    code := substr(code, 1, 4) || '-' || substr(code, 5, 4);
    exit when not exists (select 1 from public.email_recipients r where r.ticket_code = code);
  end loop;
  return code;
end;
$$;

create or replace function public.email_recipients_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.email := btrim(new.email);
  if new.ticket_code is null and exists (select 1 from public.email_campaigns c where c.id = new.campaign_id and c.kind = 'ticket') then
    new.ticket_code := public.email_new_ticket_code();
  end if;
  return new;
end;
$$;
drop trigger if exists email_recipients_before_insert on public.email_recipients;
create trigger email_recipients_before_insert before insert on public.email_recipients
  for each row execute function public.email_recipients_before_insert();

create or replace function public.email_campaigns_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists email_campaigns_touch on public.email_campaigns;
create trigger email_campaigns_touch before update on public.email_campaigns
  for each row execute function public.email_campaigns_touch();

-- ---------------------------------------------------------------------
-- 3. Addresses that must not get society updates
create table if not exists public.email_suppressions (
  email text primary key check (email = lower(btrim(email))),
  reason text not null check (reason in ('unsubscribed', 'bounced', 'complained', 'manual')),
  campaign_id uuid references public.email_campaigns (id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.email_webhook_events (
  id text primary key,
  type text,
  received_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. Templates can now be tickets and meeting invitations too
alter table public.account_email_templates add column if not exists kind text not null default 'message';
alter table public.account_email_templates drop constraint if exists account_email_templates_kind_check;
alter table public.account_email_templates add constraint account_email_templates_kind_check check (kind in ('message', 'ticket', 'meeting'));
alter table public.account_email_templates add column if not exists preheader text;
alter table public.account_email_templates add column if not exists details jsonb not null default '{}'::jsonb;
-- Messages can be longer now (10,000 characters, as in email_campaigns).
alter table public.account_email_templates drop constraint if exists account_email_templates_message_check;
alter table public.account_email_templates add constraint account_email_templates_message_check check (char_length(message) between 1 and 10000);

-- ---------------------------------------------------------------------
-- 5. Who can use it
create or replace function public.email_can_manage()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.dash_can('dash_email'), false);
$$;

create or replace function public.email_can_check_in()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.dash_can_any(array['dash_email', 'dash_events']), false);
$$;

alter table public.email_campaigns enable row level security;
alter table public.email_recipients enable row level security;
alter table public.email_suppressions enable row level security;
alter table public.email_webhook_events enable row level security;

drop policy if exists "Email managers read emails" on public.email_campaigns;
create policy "Email managers read emails" on public.email_campaigns for select to authenticated using (public.email_can_manage());
drop policy if exists "Email managers write emails" on public.email_campaigns;
create policy "Email managers write emails" on public.email_campaigns for insert to authenticated with check (public.email_can_manage() and status in ('draft', 'scheduled', 'sending'));
drop policy if exists "Email managers change emails" on public.email_campaigns;
create policy "Email managers change emails" on public.email_campaigns for update to authenticated using (public.email_can_manage()) with check (public.email_can_manage());
-- Only an email that never went out can be deleted; a sent one stays as the record.
drop policy if exists "Email managers delete unsent emails" on public.email_campaigns;
create policy "Email managers delete unsent emails" on public.email_campaigns for delete to authenticated
  using (public.email_can_manage() and (status in ('draft', 'scheduled', 'cancelled') and started_at is null));

drop policy if exists "Email managers read recipients" on public.email_recipients;
create policy "Email managers read recipients" on public.email_recipients for select to authenticated using (public.email_can_manage());
drop policy if exists "Email managers add recipients" on public.email_recipients;
create policy "Email managers add recipients" on public.email_recipients for insert to authenticated
  with check (public.email_can_manage() and status = 'queued' and resend_id is null and checked_in_at is null);
drop policy if exists "Email managers remove unsent recipients" on public.email_recipients;
create policy "Email managers remove unsent recipients" on public.email_recipients for delete to authenticated
  using (public.email_can_manage() and status in ('queued', 'skipped', 'failed'));

-- Sending state and tracking are written by the Edge Functions (service role). From the page, the only
-- change allowed is putting failed / skipped people back in the queue (Retry).
revoke update on public.email_recipients from authenticated;
grant update (status, error, claimed_at) on public.email_recipients to authenticated;
drop policy if exists "Email managers retry recipients" on public.email_recipients;
create policy "Email managers retry recipients" on public.email_recipients for update to authenticated
  using (public.email_can_manage() and status in ('failed', 'skipped', 'queued'))
  with check (public.email_can_manage() and status in ('queued', 'skipped'));

drop policy if exists "Email managers read suppressions" on public.email_suppressions;
create policy "Email managers read suppressions" on public.email_suppressions for select to authenticated using (public.email_can_manage());
drop policy if exists "Email managers add suppressions" on public.email_suppressions;
create policy "Email managers add suppressions" on public.email_suppressions for insert to authenticated with check (public.email_can_manage());
drop policy if exists "Email managers remove suppressions" on public.email_suppressions;
create policy "Email managers remove suppressions" on public.email_suppressions for delete to authenticated using (public.email_can_manage());

revoke all on public.email_campaigns, public.email_recipients, public.email_suppressions, public.email_webhook_events from anon;
revoke all on public.email_webhook_events from authenticated;
grant select, insert, update, delete on public.email_campaigns to authenticated;
grant select, insert, delete on public.email_recipients to authenticated;
grant select, insert, delete on public.email_suppressions to authenticated;

-- Saved templates: anyone with the Email tile, as well as the tiles that already had them (098).
drop policy if exists "Email managers use templates" on public.account_email_templates;
create policy "Email managers use templates" on public.account_email_templates for all to authenticated
  using (public.dash_can_any(array['dash_requests', 'dash_email', 'dash_sankofa']))
  with check (public.dash_can_any(array['dash_requests', 'dash_email', 'dash_sankofa']));

-- ---------------------------------------------------------------------
-- 6. Everyone the Email section can write to
--
-- people: one row per address (a member account wins over a pending listing), with the course as
-- typed, the Members Hub course space it belongs to, year, role and type.
-- courses: the Members Hub course spaces, so "only Pharmacy" means exactly what the hub means.
-- suppressed: addresses that unsubscribed, bounced or complained, and members who switched updates off.
create or replace function public.email_audience()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  out jsonb;
begin
  if not public.email_can_manage() then raise exception 'Not authorized'; end if;

  with member_rows as (
    select lower(u.email::text) as key, u.email::text as email, m.full_name as name, 'member'::text as source,
           m.course, public.hub_course_for(m.course) as course_slug, m.year_of_study as year,
           m.member_type, m.committee_role, m.membership_status, m.id as user_id,
           public.is_sixth_form_profile(m.course, m.year_of_study) as sixth_form
    from public.members m join auth.users u on u.id = m.id
    where u.email is not null
  ), pending_rows as (
    select lower(pm.email) as key, pm.email, pm.full_name as name, 'pending'::text as source,
           pm.course, public.hub_course_for(pm.course) as course_slug, pm.year_of_study as year,
           pm.member_type, pm.committee_role, null::text as membership_status, null::uuid as user_id,
           public.is_sixth_form_profile(pm.course, pm.year_of_study) as sixth_form
    from public.pending_members pm
    where pm.email is not null and not exists (select 1 from member_rows mr where mr.key = lower(pm.email))
  ), pro_rows as (
    select lower(u.email::text) as key, u.email::text as email, np.full_name as name, np.category, np.title, np.organisation
    from public.network_professionals np join auth.users u on u.id = np.user_id
    where u.email is not null
  ), course_people as (
    select lower(u.email::text) as key, jsonb_agg(jsonb_build_object('course', hp.course_slug, 'role', hp.role)) as roles
    from public.hub_course_people hp
    join auth.users u on u.id = hp.member_id
    where hp.member_id is not null
    group by 1
  ), people as (
    select r.*, cp.roles as course_roles from (select * from member_rows union all select * from pending_rows) r
    left join course_people cp on cp.key = r.key
  )
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(to_jsonb(p) - 'key') from people p), '[]'::jsonb),
    'professionals', coalesce((select jsonb_agg(to_jsonb(p) - 'key') from pro_rows p), '[]'::jsonb),
    'courses', coalesce((select jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'short_name', c.short_name, 'accent', c.accent,
                                  'section', c.section, 'member_courses', c.member_courses) order by c.sort_order)
                         from public.hub_courses c where c.is_active), '[]'::jsonb),
    'suppressed', coalesce((
      select jsonb_agg(jsonb_build_object('email', s.email, 'reason', s.reason, 'at', s.created_at))
      from (
        select es.email, es.reason, es.created_at from public.email_suppressions es
        union all
        select lower(u.email::text), 'opted_out', ep.updated_at from public.email_preferences ep join auth.users u on u.id = ep.user_id
        where ep.updates_opt_out and not exists (select 1 from public.email_suppressions es2 where es2.email = lower(u.email::text))
      ) s), '[]'::jsonb),
    'me', (select jsonb_build_object('email', u.email, 'name', m.full_name) from auth.users u left join public.members m on m.id = u.id where u.id = auth.uid())
  ) into out;
  return out;
end;
$$;

-- Numbers for the Sent list: how many were sent, delivered, opened, clicked, bounced and checked in,
-- per email (the page can't count thousands of rows itself).
create or replace function public.email_campaign_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.email_can_manage() then raise exception 'Not authorized'; end if;
  return coalesce((
    select jsonb_object_agg(x.campaign_id, to_jsonb(x) - 'campaign_id') from (
      select er.campaign_id,
             count(*) as total,
             count(*) filter (where er.status = 'queued') as queued,
             count(*) filter (where er.status = 'sending') as sending,
             count(*) filter (where er.status = 'sent') as sent,
             count(*) filter (where er.status = 'failed') as failed,
             count(*) filter (where er.status = 'skipped') as skipped,
             count(*) filter (where er.delivered_at is not null) as delivered,
             count(*) filter (where er.opened_at is not null) as opened,
             count(*) filter (where er.clicked_at is not null) as clicked,
             count(*) filter (where er.bounced_at is not null) as bounced,
             count(*) filter (where er.complained_at is not null) as complained,
             count(*) filter (where er.checked_in_at is not null) as checked_in
      from public.email_recipients er
      group by er.campaign_id
    ) x), '{}'::jsonb);
end;
$$;

-- A version of 110's opt-out list that anyone with the Email tile can read (it was president-only),
-- and that includes unsubscribes, bounces and spam complaints.
create or replace function public.president_email_opt_outs()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.email_can_manage() then raise exception 'Not authorized'; end if;
  return coalesce((
    select jsonb_agg(distinct e) from (
      select lower(u.email::text) as e from public.email_preferences p join auth.users u on u.id = p.user_id where p.updates_opt_out
      union select s.email from public.email_suppressions s
    ) x), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Tickets
create or replace function public.email_ticket(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
begin
  select er.*, c.kind as c_kind, c.status as c_status, c.details as c_details, c.subject as c_subject
    into r
  from public.email_recipients er join public.email_campaigns c on c.id = er.campaign_id
  where er.token = p_token;
  if not found or r.c_kind not in ('ticket', 'meeting') or r.status not in ('sent', 'sending') then
    return null;
  end if;
  return jsonb_build_object(
    'kind', r.c_kind,
    'name', r.name,
    'code', r.ticket_code,
    'details', r.c_details,
    'checked_in_at', r.checked_in_at,
    'cancelled', r.c_status = 'cancelled',
    'can_check_in', r.c_kind = 'ticket' and auth.uid() is not null and public.email_can_check_in()
  );
end;
$$;

-- Check a ticket in (or undo it). Returns the ticket's state, and whether it had already been used.
create or replace function public.email_ticket_check_in(p_token uuid, p_undo boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.email_recipients;
  was timestamptz;
  kind text;
begin
  if auth.uid() is null or not public.email_can_check_in() then raise exception 'Not authorized'; end if;
  select er.* into r from public.email_recipients er where er.token = p_token for update;
  if not found then raise exception 'Ticket not found'; end if;
  select c.kind into kind from public.email_campaigns c where c.id = r.campaign_id;
  if kind <> 'ticket' then raise exception 'That is not a ticket'; end if;
  was := r.checked_in_at;
  if p_undo then
    update public.email_recipients set checked_in_at = null, checked_in_by = null where id = r.id;
  elsif was is null then
    update public.email_recipients set checked_in_at = now(), checked_in_by = auth.uid() where id = r.id;
  end if;
  return jsonb_build_object('name', r.name, 'code', r.ticket_code, 'already', (not p_undo and was is not null), 'was', was,
    'checked_in_at', case when p_undo then null else coalesce(was, now()) end);
end;
$$;

-- At the door, by the code printed on the ticket ("K7QM-29XD", with or without the dash, any case).
create or replace function public.email_ticket_find(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  clean text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  r record;
begin
  if auth.uid() is null or not public.email_can_check_in() then raise exception 'Not authorized'; end if;
  if length(clean) <> 8 then return null; end if;
  select er.token, er.name, er.ticket_code, er.checked_in_at, c.details ->> 'title' as title
    into r
  from public.email_recipients er join public.email_campaigns c on c.id = er.campaign_id
  where er.ticket_code = substr(clean, 1, 4) || '-' || substr(clean, 5, 4);
  if not found then return null; end if;
  return jsonb_build_object('token', r.token, 'name', r.name, 'code', r.ticket_code, 'checked_in_at', r.checked_in_at, 'title', r.title);
end;
$$;

-- The door list for one ticket email (for the dashboard, and for the Events tile).
create or replace function public.email_ticket_list(p_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.email_can_check_in() then raise exception 'Not authorized'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('token', er.token, 'name', er.name, 'code', er.ticket_code, 'checked_in_at', er.checked_in_at, 'status', er.status) order by er.name)
    from public.email_recipients er where er.campaign_id = p_campaign and er.ticket_code is not null), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Unsubscribe (from the link in an email; no sign-in needed, the private link is the key)
create or replace function public.email_unsubscribe_info(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  addr text;
  masked text;
begin
  select lower(er.email) into addr from public.email_recipients er where er.token = p_token;
  if addr is null then return null; end if;
  -- "na***@lincoln.ac.uk": enough to recognise, not enough to harvest.
  masked := substr(split_part(addr, '@', 1), 1, 2) || '***@' || split_part(addr, '@', 2);
  return jsonb_build_object('email', masked, 'unsubscribed', exists (select 1 from public.email_suppressions s where s.email = addr and s.reason in ('unsubscribed', 'manual'))
    or exists (select 1 from public.email_preferences p join auth.users u on u.id = p.user_id where lower(u.email::text) = addr and p.updates_opt_out));
end;
$$;

create or replace function public.email_unsubscribe(p_token uuid, p_unsubscribe boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  addr text;
  camp uuid;
begin
  select lower(er.email), er.campaign_id into addr, camp from public.email_recipients er where er.token = p_token;
  if addr is null then raise exception 'This link is not valid'; end if;
  if p_unsubscribe then
    insert into public.email_suppressions (email, reason, campaign_id) values (addr, 'unsubscribed', camp)
    on conflict (email) do update set reason = 'unsubscribed', campaign_id = excluded.campaign_id, created_at = now()
      where public.email_suppressions.reason not in ('bounced', 'complained');
    update public.email_preferences p set updates_opt_out = true, updated_at = now()
      from auth.users u where u.id = p.user_id and lower(u.email::text) = addr;
    insert into public.email_preferences (user_id, updates_opt_out, updated_at)
      select u.id, true, now() from auth.users u where lower(u.email::text) = addr
      on conflict (user_id) do nothing;
  else
    delete from public.email_suppressions s where s.email = addr and s.reason in ('unsubscribed', 'manual');
    update public.email_preferences p set updates_opt_out = false, updated_at = now()
      from auth.users u where u.id = p.user_id and lower(u.email::text) = addr;
  end if;
  return public.email_unsubscribe_info(p_token);
end;
$$;

-- Switching updates back on in My data & privacy also clears an unsubscribe made from an email link,
-- and switching them off is remembered against the address too.
create or replace function public.privacy_set_email_prefs(p_updates_opt_out boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  addr text;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  insert into public.email_preferences (user_id, updates_opt_out, updated_at) values (auth.uid(), coalesce(p_updates_opt_out, false), now())
  on conflict (user_id) do update set updates_opt_out = excluded.updates_opt_out, updated_at = now();
  select lower(u.email::text) into addr from auth.users u where u.id = auth.uid();
  if addr is not null and not coalesce(p_updates_opt_out, false) then
    delete from public.email_suppressions s where s.email = addr and s.reason in ('unsubscribed', 'manual');
  end if;
end;
$$;

create or replace function public.privacy_get_email_prefs()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('updates_opt_out',
    coalesce((select p.updates_opt_out from public.email_preferences p where p.user_id = auth.uid()), false)
    or exists (select 1 from public.email_suppressions s join auth.users u on lower(u.email::text) = s.email
               where u.id = auth.uid() and s.reason in ('unsubscribed', 'manual')));
$$;

-- ---------------------------------------------------------------------
-- 9. For the send-campaign Edge Function only: take the next people off the queue, so two senders
-- running at once (the page and the scheduler) never send the same email twice. Anyone left
-- "sending" for 15 minutes (a sender that crashed) is picked up again; Resend's idempotency key
-- stops a double send within 24 hours.
create or replace function public.email_claim_recipients(p_campaign uuid, p_limit int default 50)
returns setof public.email_recipients
language sql
volatile
security definer
set search_path = public
as $$
  update public.email_recipients er
     set status = 'sending', claimed_at = now(), attempts = er.attempts + 1
   where er.id in (
     select x.id from public.email_recipients x
      where x.campaign_id = p_campaign
        and (x.status = 'queued' or (x.status = 'sending' and x.claimed_at < now() - interval '15 minutes'))
      order by x.created_at, x.id
      limit greatest(1, least(coalesce(p_limit, 50), 100))
      for update skip locked)
  returning er.*;
$$;

-- For the send-campaign Edge Function only: every address that must not get society updates right now.
create or replace function public.email_suppressed_addresses()
returns table (email text, reason text)
language sql
stable
security definer
set search_path = public
as $$
  select s.email, s.reason from public.email_suppressions s
  union all
  select lower(u.email::text), 'opted_out' from public.email_preferences p join auth.users u on u.id = p.user_id
  where p.updates_opt_out and u.email is not null;
$$;

-- Webhook counters (opened / clicked more than once).
create or replace function public.email_track_event(p_resend_id text, p_type text, p_at timestamptz)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  rid uuid;
  addr text;
  camp uuid;
begin
  select id, lower(email), campaign_id into rid, addr, camp from public.email_recipients where resend_id = p_resend_id limit 1;
  if rid is null then return null; end if;
  update public.email_recipients set
    last_event = p_type,
    delivered_at = case when p_type = 'email.delivered' then coalesce(delivered_at, p_at) else delivered_at end,
    opened_at = case when p_type = 'email.opened' then coalesce(opened_at, p_at) else opened_at end,
    open_count = open_count + case when p_type = 'email.opened' then 1 else 0 end,
    clicked_at = case when p_type = 'email.clicked' then coalesce(clicked_at, p_at) else clicked_at end,
    click_count = click_count + case when p_type = 'email.clicked' then 1 else 0 end,
    bounced_at = case when p_type = 'email.bounced' then coalesce(bounced_at, p_at) else bounced_at end,
    complained_at = case when p_type = 'email.complained' then coalesce(complained_at, p_at) else complained_at end,
    status = case when p_type in ('email.bounced', 'email.failed') and status = 'sent' then 'failed' else status end,
    error = case when p_type = 'email.bounced' then 'Bounced: the address does not accept email'
                 when p_type = 'email.failed' then 'The email service could not deliver it'
                 else error end
  where id = rid;
  if p_type in ('email.bounced', 'email.complained') then
    insert into public.email_suppressions (email, reason, campaign_id)
    values (addr, case when p_type = 'email.bounced' then 'bounced' else 'complained' end, camp)
    on conflict (email) do update set reason = excluded.reason, campaign_id = excluded.campaign_id, created_at = now();
  end if;
  return rid;
end;
$$;

-- One-click unsubscribe from the email's List-Unsubscribe header (via the email-hooks Edge Function).
-- Same as email_unsubscribe, but callable only by the service role.
create or replace function public.email_unsubscribe_one_click(p_token uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.email_unsubscribe(p_token, true);
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Grants
revoke all on function public.email_new_ticket_code() from public, anon, authenticated;
revoke all on function public.email_can_manage() from public, anon;
revoke all on function public.email_can_check_in() from public, anon;
revoke all on function public.email_audience() from public, anon;
revoke all on function public.email_campaign_stats() from public, anon;
revoke all on function public.president_email_opt_outs() from public, anon;
revoke all on function public.email_ticket(uuid) from public;
revoke all on function public.email_ticket_check_in(uuid, boolean) from public, anon;
revoke all on function public.email_ticket_find(text) from public, anon;
revoke all on function public.email_ticket_list(uuid) from public, anon;
revoke all on function public.email_unsubscribe_info(uuid) from public;
revoke all on function public.email_unsubscribe(uuid, boolean) from public;
revoke all on function public.email_claim_recipients(uuid, int) from public, anon, authenticated;
revoke all on function public.email_track_event(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.email_suppressed_addresses() from public, anon, authenticated;
revoke all on function public.email_unsubscribe_one_click(uuid) from public, anon, authenticated;

grant execute on function public.email_can_manage() to authenticated;
grant execute on function public.email_can_check_in() to authenticated;
grant execute on function public.email_audience() to authenticated;
grant execute on function public.email_campaign_stats() to authenticated;
grant execute on function public.president_email_opt_outs() to authenticated;
grant execute on function public.email_ticket(uuid) to anon, authenticated;
grant execute on function public.email_ticket_check_in(uuid, boolean) to authenticated;
grant execute on function public.email_ticket_find(text) to authenticated;
grant execute on function public.email_ticket_list(uuid) to authenticated;
grant execute on function public.email_unsubscribe_info(uuid) to anon, authenticated;
grant execute on function public.email_unsubscribe(uuid, boolean) to anon, authenticated;
grant execute on function public.email_claim_recipients(uuid, int) to service_role;
grant execute on function public.email_track_event(text, text, timestamptz) to service_role;
grant execute on function public.email_suppressed_addresses() to service_role;
grant execute on function public.email_unsubscribe_one_click(uuid) to service_role;
grant all on public.email_campaigns, public.email_recipients, public.email_suppressions, public.email_webhook_events to service_role;

commit;
