-- 154: Sankofa Interview Mentorship - the first link in the Sankofa chain. LACMS medical students mentor
--      medicine applicants (the public) through their interviews.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run. Safe to run more than once.
-- Needs 025 (is_president), 037 (is_dashboard_admin) and 060 (has_hub_access) already applied.
--
-- Who uses it
--   Applicants (the public: sixth formers, gap year students, graduates applying this cycle). No LACMS account.
--     They register on sankofa-interviews.html and get a private link (sankofa-interviews-portal.html#<token>). Only a
--     SHA-256 hash of the token is stored, so a database leak does not leak working links.
--   Mentors (signed-in LACMS members, normally medical students). They apply in sankofa-interviews-hub.html and
--     the committee approves them.
--   Coordinators (the president, the Executive Committee, and anyone given "Dashboard: Sankofa" in Hub Access).
--
-- Privacy by design
--   * Every table has RLS on and no grants to anon/authenticated: all access goes through the functions below.
--   * A mentor sees only the applicants matched to them, and only what they need to prepare: first name and last
--     initial, applicant type, under-18 flag, schools / interview dates / formats, what they want help with,
--     availability, access needs, predicted grades and a short note on experience. Never email, phone, date of
--     birth, home school or guardian details. Group session facilitators see attendees' first names only.
--   * Applicants can see, edit, export and delete their own data from their portal.
--   * Applicants under 18 must give a parent or guardian's name and email and confirm the guardian knows.
--   * Registration stays CLOSED until a coordinator opens it (si_settings.applicant_registration_open).

begin;

-- =====================================================================================================================
-- 0. Settings
-- =====================================================================================================================
create table if not exists public.si_settings (
  id int primary key default 1 check (id = 1),
  applicant_registration_open boolean not null default false,
  mentor_signups_open boolean not null default true,
  cycle_label text not null default '2027 entry',
  public_notice text check (public_notice is null or char_length(public_notice) <= 400),
  safeguarding_contact text check (safeguarding_contact is null or char_length(safeguarding_contact) <= 200),
  updated_at timestamptz not null default now()
);
insert into public.si_settings (id) values (1) on conflict (id) do nothing;
alter table public.si_settings enable row level security;
revoke all on public.si_settings from anon, authenticated;

-- =====================================================================================================================
-- 1. Tables
-- =====================================================================================================================
create table if not exists public.si_mentors (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'paused', 'declined')),
  mentor_kind text not null default 'student' check (mentor_kind in ('student', 'doctor')),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 80),
  course_year text check (course_year is null or char_length(course_year) <= 60),
  interviewed_at text[] not null default '{}' check (cardinality(interviewed_at) <= 12),
  formats text[] not null default '{}' check (cardinality(formats) <= 6),
  strengths text[] not null default '{}' check (cardinality(strengths) <= 12),
  bio text check (bio is null or char_length(bio) <= 600),
  motivation text check (motivation is null or char_length(motivation) <= 1200),
  max_mentees int not null default 2 check (max_mentees between 1 and 5),
  group_sessions boolean not null default true,
  availability jsonb not null default '{}'::jsonb,
  code_of_conduct_at timestamptz,
  committee_notes text check (committee_notes is null or char_length(committee_notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.si_applicants (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  status text not null default 'new' check (status in ('new', 'approved', 'matched', 'waitlist', 'completed', 'withdrawn', 'declined')),
  first_name text not null check (char_length(btrim(first_name)) between 1 and 60),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 60),
  email text not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 200),
  phone text check (phone is null or char_length(phone) <= 30),
  date_of_birth date not null,
  pronouns text check (pronouns is null or char_length(pronouns) <= 30),
  applicant_type text not null check (applicant_type in ('sixth_form', 'gap_year', 'graduate', 'other')),
  school_or_uni text check (school_or_uni is null or char_length(school_or_uni) <= 120),
  town text check (town is null or char_length(town) <= 80),
  guardian_name text check (guardian_name is null or char_length(guardian_name) <= 120),
  guardian_email text check (guardian_email is null or (char_length(guardian_email) <= 200 and guardian_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  guardian_aware boolean not null default false,
  qualifications jsonb not null default '[]'::jsonb,
  gcse_summary text check (gcse_summary is null or char_length(gcse_summary) <= 300),
  ucat_score int check (ucat_score is null or ucat_score between 900 and 2700),
  ucat_sjt_band int check (ucat_sjt_band is null or ucat_sjt_band between 1 and 4),
  other_tests text check (other_tests is null or char_length(other_tests) <= 200),
  med_schools jsonb not null default '[]'::jsonb,
  experience text check (experience is null or char_length(experience) <= 1500),
  statement_themes text check (statement_themes is null or char_length(statement_themes) <= 1500),
  help_wanted text[] not null default '{}' check (cardinality(help_wanted) <= 15),
  confidence int check (confidence is null or confidence between 1 and 5),
  worries text check (worries is null or char_length(worries) <= 1000),
  access_needs text check (access_needs is null or char_length(access_needs) <= 600),
  wp_context text[] not null default '{}' check (cardinality(wp_context) <= 10),
  availability jsonb not null default '{}'::jsonb,
  availability_note text check (availability_note is null or char_length(availability_note) <= 300),
  how_heard text check (how_heard is null or char_length(how_heard) <= 120),
  privacy_ack_at timestamptz not null default now(),
  updates_consent boolean not null default false,
  checklist jsonb not null default '{}'::jsonb,
  practice_log jsonb not null default '[]'::jsonb,
  mentor_id uuid references public.si_mentors (user_id) on delete set null,
  matched_at timestamptz,
  committee_notes text check (committee_notes is null or char_length(committee_notes) <= 2000),
  last_email_at timestamptz,
  guardian_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists si_applicants_email_idx on public.si_applicants (lower(email));
create index if not exists si_applicants_mentor_idx on public.si_applicants (mentor_id);

-- 1:1 slots a mentor offers. Only their matched mentees can book them.
create table if not exists public.si_slots (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null references public.si_mentors (user_id) on delete cascade,
  starts_at timestamptz not null,
  duration_min int not null default 30 check (duration_min in (20, 30, 45, 60)),
  focus text check (focus is null or char_length(focus) <= 80),
  join_url text check (join_url is null or (char_length(join_url) <= 500 and join_url ~* '^https://')),
  applicant_id uuid references public.si_applicants (id) on delete set null,
  booked_at timestamptz,
  status text not null default 'open' check (status in ('open', 'booked', 'cancelled', 'done', 'missed')),
  created_at timestamptz not null default now()
);
create index if not exists si_slots_mentor_idx on public.si_slots (mentor_id, starts_at);
create index if not exists si_slots_applicant_idx on public.si_slots (applicant_id);

-- Group sessions: mock MMI circuits, workshops, briefings, debriefs.
create table if not exists public.si_sessions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('mock_mmi', 'workshop', 'briefing', 'panel_mock', 'debrief', 'offers')),
  title text not null check (char_length(btrim(title)) between 3 and 100),
  description text check (description is null or char_length(description) <= 1000),
  starts_at timestamptz not null,
  duration_min int not null default 60 check (duration_min between 15 and 240),
  capacity int not null default 12 check (capacity between 1 and 200),
  facilitators_needed int not null default 0 check (facilitators_needed between 0 and 30),
  location text check (location is null or char_length(location) <= 120),
  join_url text check (join_url is null or (char_length(join_url) <= 500 and join_url ~* '^https://')),
  audience text not null default 'all' check (audience in ('all', 'interview_soon', 'matched')),
  cancelled boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists si_sessions_start_idx on public.si_sessions (starts_at);

create table if not exists public.si_session_bookings (
  session_id uuid not null references public.si_sessions (id) on delete cascade,
  applicant_id uuid not null references public.si_applicants (id) on delete cascade,
  attended boolean,
  created_at timestamptz not null default now(),
  primary key (session_id, applicant_id)
);

create table if not exists public.si_session_mentors (
  session_id uuid not null references public.si_sessions (id) on delete cascade,
  mentor_id uuid not null references public.si_mentors (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, mentor_id)
);

-- Written feedback from a mentor to a mentee (the mentee sees it in their portal).
create table if not exists public.si_feedback (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references public.si_applicants (id) on delete cascade,
  mentor_id uuid references public.si_mentors (user_id) on delete set null,
  mentor_name text,
  slot_id uuid references public.si_slots (id) on delete set null,
  session_id uuid references public.si_sessions (id) on delete set null,
  station text check (station is null or char_length(station) <= 100),
  scores jsonb not null default '{}'::jsonb,
  went_well text check (went_well is null or char_length(went_well) <= 1500),
  work_on text check (work_on is null or char_length(work_on) <= 1500),
  created_at timestamptz not null default now()
);
create index if not exists si_feedback_applicant_idx on public.si_feedback (applicant_id, created_at desc);

-- Applicants rate the sessions they had.
create table if not exists public.si_ratings (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid references public.si_applicants (id) on delete set null,
  slot_id uuid references public.si_slots (id) on delete cascade,
  session_id uuid references public.si_sessions (id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 800),
  created_at timestamptz not null default now(),
  check ((slot_id is null) <> (session_id is null))
);
create unique index if not exists si_ratings_once_slot on public.si_ratings (applicant_id, slot_id) where slot_id is not null;
create unique index if not exists si_ratings_once_session on public.si_ratings (applicant_id, session_id) where session_id is not null;

-- Concerns raised by applicants or mentors. Only coordinators read them.
create table if not exists public.si_concerns (
  id uuid primary key default gen_random_uuid(),
  raised_by text not null check (raised_by in ('applicant', 'mentor')),
  applicant_id uuid references public.si_applicants (id) on delete set null,
  mentor_id uuid references public.si_mentors (user_id) on delete set null,
  about text check (about is null or char_length(about) <= 120),
  message text not null check (char_length(btrim(message)) between 5 and 3000),
  status text not null default 'open' check (status in ('open', 'handled')),
  handled_note text check (handled_note is null or char_length(handled_note) <= 2000),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.si_mentors enable row level security;
alter table public.si_applicants enable row level security;
alter table public.si_slots enable row level security;
alter table public.si_sessions enable row level security;
alter table public.si_session_bookings enable row level security;
alter table public.si_session_mentors enable row level security;
alter table public.si_feedback enable row level security;
alter table public.si_ratings enable row level security;
alter table public.si_concerns enable row level security;
revoke all on public.si_mentors, public.si_applicants, public.si_slots, public.si_sessions, public.si_session_bookings,
  public.si_session_mentors, public.si_feedback, public.si_ratings, public.si_concerns from anon, authenticated;

-- =====================================================================================================================
-- 2. Helpers
-- =====================================================================================================================
create or replace function public.si_hash(p_token text)
returns text language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;
revoke all on function public.si_hash(text) from public, anon, authenticated;

create or replace function public.si_new_token()
returns text language sql volatile set search_path = public, extensions as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
$$;
revoke all on function public.si_new_token() from public, anon, authenticated;

-- Coordinators: the president, the Executive Committee, or "Dashboard: Sankofa" (dash_sankofa) in Hub Access.
create or replace function public.si_is_admin()
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare ok boolean := false;
begin
  if auth.uid() is null then return false; end if;
  if to_regprocedure('public.is_dashboard_admin()') is not null then
    execute 'select coalesce(public.is_dashboard_admin(), false)' into ok;
    if ok then return true; end if;
  end if;
  -- Sankofa Hub managers (migration 084) coordinate interview mentorship too.
  if to_regprocedure('public.sankofa_is_admin()') is not null then
    begin
      execute 'select coalesce(public.sankofa_is_admin(), false)' into ok;
    exception when others then ok := false;
    end;
    if ok then return true; end if;
  end if;
  if to_regprocedure('public.has_hub_access(text)') is not null then
    begin
      execute 'select coalesce(public.has_hub_access($1), false)' into ok using 'dash_sankofa';
    exception when others then ok := false;
    end;
  end if;
  return coalesce(ok, false);
end;
$$;
revoke all on function public.si_is_admin() from public, anon;
grant execute on function public.si_is_admin() to authenticated;

create or replace function public.si__applicant_id(p_token text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  if p_token is null or char_length(p_token) < 20 then raise exception 'This link is not valid. Ask for a new one on the Sankofa Interview Mentorship page.'; end if;
  select id into v from public.si_applicants where token_hash = public.si_hash(p_token) and status <> 'withdrawn';
  if v is null then raise exception 'This link is not valid any more. Ask for a new one on the Sankofa Interview Mentorship page.'; end if;
  return v;
end;
$$;
revoke all on function public.si__applicant_id(text) from public, anon, authenticated;

create or replace function public.si__approved_mentor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.si_mentors where user_id = auth.uid() and status = 'approved');
$$;
revoke all on function public.si__approved_mentor() from public, anon, authenticated;

-- Earliest upcoming interview date in an applicant's list of schools (or null).
create or replace function public.si__next_interview(p_schools jsonb)
returns date language sql stable as $$
  select min((s->>'interview_date')::date)
  from jsonb_array_elements(case when jsonb_typeof(p_schools) = 'array' then p_schools else '[]'::jsonb end) s
  where coalesce(s->>'interview_date', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and (s->>'interview_date')::date >= (now() at time zone 'Europe/London')::date;
$$;

-- Keep free-form JSON the public can write small and well shaped.
create or replace function public.si__clean_schools(p jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'school', left(btrim(s->>'school'), 80),
    'course', nullif(left(btrim(coalesce(s->>'course', '')), 40), ''),
    'status', case when s->>'status' in ('applied', 'invited', 'interviewed', 'offer', 'rejected', 'waitlist', 'withdrawn') then s->>'status' else 'applied' end,
    'interview_date', case when coalesce(s->>'interview_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then s->>'interview_date' else null end,
    'format', case when s->>'format' in ('mmi', 'panel', 'mixed', 'group', 'unknown') then s->>'format' else 'unknown' end,
    'online', case when s->>'online' in ('true', 'false') then (s->>'online')::boolean else null end
  )), '[]'::jsonb)
  from (select value s from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality t(value, n)
        where coalesce(btrim(value->>'school'), '') <> '' order by n limit 8) x;
$$;

create or replace function public.si__clean_quals(p jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'subject', left(btrim(q->>'subject'), 60),
    'level', left(coalesce(q->>'level', ''), 30),
    'grade', left(coalesce(q->>'grade', ''), 12),
    'kind', case when q->>'kind' in ('predicted', 'achieved') then q->>'kind' else 'predicted' end
  )), '[]'::jsonb)
  from (select value q from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality t(value, n)
        where coalesce(btrim(value->>'subject'), '') <> '' order by n limit 10) x;
$$;

-- Weekly availability: {"mon": ["am","pm","eve"], ...}
create or replace function public.si__clean_avail(p jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(d, parts), '{}'::jsonb)
  from (
    select d, (select coalesce(jsonb_agg(distinct v), '[]'::jsonb) from jsonb_array_elements_text(p->d) v where v in ('am', 'pm', 'eve')) parts
    from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d
    where jsonb_typeof(p) = 'object' and jsonb_typeof(p->d) = 'array'
  ) x where jsonb_array_length(parts) > 0;
$$;

create or replace function public.si__tags(p text[], n int)
returns text[] language sql immutable as $$
  select coalesce((select array_agg(distinct left(btrim(t), 60)) from (select t from unnest(coalesce(p, '{}')) t where btrim(t) <> '' limit n) x), '{}');
$$;

create or replace function public.si__nz(p text, n int)
returns text language sql immutable as $$ select nullif(left(btrim(coalesce(p, '')), n), ''); $$;

-- Who is signed in: an LACMS member (usually a medical student) or a doctor in the LACMS network (migration 015).
create or replace function public.si__who()
returns table (full_name text, course text, year_of_study text, kind text)
language plpgsql stable security definer set search_path = public as $$
begin
  return query select m.full_name, m.course, m.year_of_study, 'student'::text from public.members m where m.id = auth.uid();
  if found then return; end if;
  if to_regclass('public.network_professionals') is not null then
    begin
      return query execute 'select full_name, title, organisation, ''doctor''::text from public.network_professionals where user_id = $1 and is_active limit 1' using auth.uid();
    exception when others then return;
    end;
  end if;
end;
$$;
revoke all on function public.si__who() from public, anon, authenticated;

-- ---- Sankofa Hub tie-in (migrations 084 and 087): mentoring applicants earns Sankofa XP and three new badges for
-- anyone who is also an active Sankofa participant. Everything is skipped quietly if the Hub isn't set up.
create or replace function public.si__sankofa_active(p_user uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare ok boolean := false;
begin
  if to_regprocedure('public.sankofa_is_active(uuid)') is null then return false; end if;
  begin execute 'select coalesce(public.sankofa_is_active($1), false)' into ok using p_user;
  exception when others then ok := false; end;
  return coalesce(ok, false);
end;
$$;
revoke all on function public.si__sankofa_active(uuid) from public, anon, authenticated;

create or replace function public.si__my_badges(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare out jsonb := '[]'::jsonb;
begin
  if to_regclass('public.sankofa_badges') is null then return out; end if;
  execute 'select coalesce(jsonb_agg(jsonb_build_object(''key'', d.key, ''name'', d.name, ''icon'', d.icon, ''description'', d.description) order by d.sort_order), ''[]''::jsonb)
           from public.sankofa_badges b join public.sankofa_badge_defs d on d.key = b.badge_key
           where b.user_id = $1 and d.key in (''reach_back'', ''ubuntu'', ''nkyinkyim'')' into out using p_user;
  return coalesce(out, '[]'::jsonb);
end;
$$;
revoke all on function public.si__my_badges(uuid) from public, anon, authenticated;

-- Award XP for a mentoring action and any interview mentorship badges now earned. Returns the newly earned badges.
create or replace function public.si__reward(p_user uuid, p_kind text, p_ref text, p_points int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare keys text[] := '{}'; fb int; groups int; out jsonb := '[]'::jsonb;
begin
  if not public.si__sankofa_active(p_user) or to_regprocedure('public.sankofa_award(uuid,text,text,integer,integer,integer)') is null then return out; end if;
  begin
    execute 'select public.sankofa_award($1, $2, $3, $4, 12, 24)' using p_user, p_kind, p_ref, p_points;
    select count(*) into fb from public.si_feedback where mentor_id = p_user;
    select count(distinct session_id) into groups from public.si_feedback where mentor_id = p_user and session_id is not null;
    if fb >= 1 or exists (select 1 from public.si_slots where mentor_id = p_user and status = 'done') then keys := array_append(keys, 'reach_back'::text); end if;
    if groups >= 3 then keys := array_append(keys, 'ubuntu'::text); end if;
    if fb >= 10 then keys := array_append(keys, 'nkyinkyim'::text); end if;
    execute 'with ins as (insert into public.sankofa_badges (user_id, badge_key) select $1, k from unnest($2::text[]) k
               where exists (select 1 from public.sankofa_badge_defs d where d.key = k) on conflict do nothing returning badge_key)
             select coalesce(jsonb_agg(jsonb_build_object(''key'', d.key, ''name'', d.name, ''icon'', d.icon, ''description'', d.description)), ''[]''::jsonb)
             from ins join public.sankofa_badge_defs d on d.key = ins.badge_key' into out using p_user, keys;
  exception when others then return '[]'::jsonb;
  end;
  return coalesce(out, '[]'::jsonb);
end;
$$;
revoke all on function public.si__reward(uuid, text, text, int) from public, anon, authenticated;

do $$
begin
  if to_regclass('public.sankofa_badge_defs') is not null then
    insert into public.sankofa_badge_defs (key, name, description, icon, sort_order) values
      ('reach_back', 'Sankofa Bird', 'Reached back for your first medicine applicant - go back and fetch it (Ghana).', '🐦', 40),
      ('ubuntu',     'Ubuntu',       'Helped run three group mock interviews - I am because we are (Southern Africa).', '🫶', 41),
      ('nkyinkyim',  'Nkyinkyim',    'Wrote feedback for ten applicants - life''s twisting road, walked together (Ghana).', '🌀', 42)
    on conflict (key) do nothing;
  end if;
end;
$$;

-- =====================================================================================================================
-- 3. Public: programme info and registration
-- =====================================================================================================================
create or replace function public.si_public_info()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'registration_open', s.applicant_registration_open,
    'mentor_signups_open', s.mentor_signups_open,
    'cycle', s.cycle_label,
    'notice', s.public_notice,
    'mentors', (select count(*) from public.si_mentors where status = 'approved'),
    'applicants', (select count(*) from public.si_applicants where status not in ('withdrawn', 'declined')),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', x.kind, 'title', x.title, 'starts_at', x.starts_at, 'duration_min', x.duration_min,
        'spaces', greatest(x.capacity - (select count(*) from public.si_session_bookings b where b.session_id = x.id), 0)
      ) order by x.starts_at)
      from (select * from public.si_sessions where not cancelled and starts_at > now() order by starts_at limit 12) x), '[]'::jsonb)
  ) from public.si_settings s where s.id = 1;
$$;
grant execute on function public.si_public_info() to anon, authenticated;

create or replace function public.si_register(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_token text := public.si_new_token();
  v_id uuid;
  v_dob date;
  v_age int;
  v_email text := lower(btrim(coalesce(p->>'email', '')));
begin
  if not (select applicant_registration_open from public.si_settings where id = 1) then
    raise exception 'Registration is not open yet. Please check back soon.';
  end if;
  -- A light brake on floods: 80 registrations an hour across the whole site.
  if (select count(*) from public.si_applicants where created_at > now() - interval '1 hour') >= 80 then
    raise exception 'We are getting a lot of registrations right now. Please try again in an hour.';
  end if;
  if exists (select 1 from public.si_applicants where lower(email) = v_email and status not in ('withdrawn', 'declined')) then
    raise exception 'You have already registered with this email. Use "Lost your link?" on this page to get your private link again.';
  end if;
  begin v_dob := (p->>'date_of_birth')::date; exception when others then v_dob := null; end;
  if v_dob is null then raise exception 'Please give your date of birth.'; end if;
  v_age := extract(year from age((now() at time zone 'Europe/London')::date, v_dob));
  if v_age < 15 or v_age > 80 then raise exception 'Please check your date of birth. Sankofa Interview Mentorship is for people applying to medicine this cycle.'; end if;
  if v_age < 18 and (public.si__nz(p->>'guardian_name', 120) is null or public.si__nz(p->>'guardian_email', 200) is null
                     or coalesce((p->>'guardian_aware')::boolean, false) = false) then
    raise exception 'As you are under 18, we need a parent or guardian''s name and email, and for them to know you are taking part.';
  end if;
  if coalesce((p->>'privacy_ack')::boolean, false) = false then raise exception 'Please read and accept the privacy notice.'; end if;
  if jsonb_array_length(public.si__clean_schools(p->'med_schools')) = 0 then raise exception 'Please add at least one medical school you have applied to.'; end if;

  insert into public.si_applicants (
    token_hash, first_name, last_name, email, phone, date_of_birth, pronouns, applicant_type, school_or_uni, town,
    guardian_name, guardian_email, guardian_aware, qualifications, gcse_summary, ucat_score, ucat_sjt_band, other_tests,
    med_schools, experience, statement_themes, help_wanted, confidence, worries, access_needs, wp_context,
    availability, availability_note, how_heard, updates_consent
  ) values (
    public.si_hash(v_token), btrim(p->>'first_name'), btrim(p->>'last_name'), v_email, public.si__nz(p->>'phone', 30), v_dob,
    public.si__nz(p->>'pronouns', 30), coalesce(p->>'applicant_type', 'other'), public.si__nz(p->>'school_or_uni', 120), public.si__nz(p->>'town', 80),
    case when v_age < 18 then public.si__nz(p->>'guardian_name', 120) end,
    case when v_age < 18 then lower(public.si__nz(p->>'guardian_email', 200)) end,
    v_age < 18 and coalesce((p->>'guardian_aware')::boolean, false),
    public.si__clean_quals(p->'qualifications'), public.si__nz(p->>'gcse_summary', 300),
    nullif(p->>'ucat_score', '')::int, nullif(p->>'ucat_sjt_band', '')::int, public.si__nz(p->>'other_tests', 200),
    public.si__clean_schools(p->'med_schools'), public.si__nz(p->>'experience', 1500), public.si__nz(p->>'statement_themes', 1500),
    public.si__tags(array(select jsonb_array_elements_text(coalesce(p->'help_wanted', '[]'::jsonb))), 15),
    nullif(p->>'confidence', '')::int, public.si__nz(p->>'worries', 1000), public.si__nz(p->>'access_needs', 600),
    public.si__tags(array(select jsonb_array_elements_text(coalesce(p->'wp_context', '[]'::jsonb))), 10),
    public.si__clean_avail(p->'availability'), public.si__nz(p->>'availability_note', 300), public.si__nz(p->>'how_heard', 120),
    coalesce((p->>'updates_consent')::boolean, false)
  ) returning id into v_id;
  return jsonb_build_object('token', v_token);
end;
$$;
grant execute on function public.si_register(jsonb) to anon, authenticated;

-- =====================================================================================================================
-- 4. Applicant portal (by private token)
-- =====================================================================================================================
create or replace function public.si_me(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare a public.si_applicants; m public.si_mentors;
begin
  select * into a from public.si_applicants where id = public.si__applicant_id(p_token);
  select * into m from public.si_mentors where user_id = a.mentor_id and status = 'approved';
  return jsonb_build_object(
    'me', jsonb_build_object(
      'first_name', a.first_name, 'last_name', a.last_name, 'email', a.email, 'phone', a.phone, 'date_of_birth', a.date_of_birth,
      'pronouns', a.pronouns, 'applicant_type', a.applicant_type, 'school_or_uni', a.school_or_uni, 'town', a.town,
      'guardian_name', a.guardian_name, 'guardian_email', a.guardian_email, 'qualifications', a.qualifications,
      'gcse_summary', a.gcse_summary, 'ucat_score', a.ucat_score, 'ucat_sjt_band', a.ucat_sjt_band, 'other_tests', a.other_tests,
      'med_schools', a.med_schools, 'experience', a.experience, 'statement_themes', a.statement_themes, 'help_wanted', a.help_wanted,
      'confidence', a.confidence, 'worries', a.worries, 'access_needs', a.access_needs, 'wp_context', a.wp_context,
      'availability', a.availability, 'availability_note', a.availability_note, 'updates_consent', a.updates_consent,
      'status', a.status, 'checklist', a.checklist, 'practice_log', a.practice_log, 'created_at', a.created_at, 'matched_at', a.matched_at
    ),
    'mentor', case when m.user_id is null then null else jsonb_build_object(
      'name', m.display_name, 'course_year', m.course_year, 'bio', m.bio, 'strengths', m.strengths,
      'interviewed_at', m.interviewed_at, 'formats', m.formats) end,
    'open_slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'duration_min', s.duration_min, 'focus', s.focus) order by s.starts_at)
      from public.si_slots s where m.user_id is not null and s.mentor_id = m.user_id and s.status = 'open' and s.starts_at > now() + interval '2 hours'), '[]'::jsonb),
    'my_slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'duration_min', s.duration_min, 'focus', s.focus,
        'status', s.status, 'join_url', s.join_url, 'mentor', (select display_name from public.si_mentors where user_id = s.mentor_id),
        'rated', exists (select 1 from public.si_ratings r where r.slot_id = s.id and r.applicant_id = a.id)) order by s.starts_at)
      from public.si_slots s where s.applicant_id = a.id and s.status <> 'cancelled'), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'description', x.description,
        'starts_at', x.starts_at, 'duration_min', x.duration_min, 'location', x.location, 'audience', x.audience,
        'spaces', greatest(x.capacity - (select count(*) from public.si_session_bookings b where b.session_id = x.id), 0),
        'booked', exists (select 1 from public.si_session_bookings b where b.session_id = x.id and b.applicant_id = a.id),
        'join_url', case when exists (select 1 from public.si_session_bookings b where b.session_id = x.id and b.applicant_id = a.id) then x.join_url end,
        'rated', exists (select 1 from public.si_ratings r where r.session_id = x.id and r.applicant_id = a.id)) order by x.starts_at)
      from public.si_sessions x
      where not x.cancelled and (x.starts_at > now() - interval '21 days')
        and (x.starts_at > now() or exists (select 1 from public.si_session_bookings b where b.session_id = x.id and b.applicant_id = a.id))), '[]'::jsonb),
    'feedback', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'mentor', f.mentor_name, 'station', f.station, 'scores', f.scores,
        'went_well', f.went_well, 'work_on', f.work_on, 'created_at', f.created_at) order by f.created_at desc)
      from public.si_feedback f where f.applicant_id = a.id), '[]'::jsonb),
    'safeguarding_contact', (select safeguarding_contact from public.si_settings where id = 1)
  );
end;
$$;
grant execute on function public.si_me(text) to anon, authenticated;

-- Update the parts an applicant can change. Only keys present in p are changed.
create or replace function public.si_me_update(p_token text, p jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare v uuid := public.si__applicant_id(p_token);
begin
  update public.si_applicants set
    first_name = case when p ? 'first_name' and btrim(p->>'first_name') <> '' then left(btrim(p->>'first_name'), 60) else first_name end,
    last_name = case when p ? 'last_name' and btrim(p->>'last_name') <> '' then left(btrim(p->>'last_name'), 60) else last_name end,
    phone = case when p ? 'phone' then public.si__nz(p->>'phone', 30) else phone end,
    pronouns = case when p ? 'pronouns' then public.si__nz(p->>'pronouns', 30) else pronouns end,
    school_or_uni = case when p ? 'school_or_uni' then public.si__nz(p->>'school_or_uni', 120) else school_or_uni end,
    town = case when p ? 'town' then public.si__nz(p->>'town', 80) else town end,
    qualifications = case when p ? 'qualifications' then public.si__clean_quals(p->'qualifications') else qualifications end,
    gcse_summary = case when p ? 'gcse_summary' then public.si__nz(p->>'gcse_summary', 300) else gcse_summary end,
    ucat_score = case when p ? 'ucat_score' then nullif(p->>'ucat_score', '')::int else ucat_score end,
    ucat_sjt_band = case when p ? 'ucat_sjt_band' then nullif(p->>'ucat_sjt_band', '')::int else ucat_sjt_band end,
    other_tests = case when p ? 'other_tests' then public.si__nz(p->>'other_tests', 200) else other_tests end,
    med_schools = case when p ? 'med_schools' then public.si__clean_schools(p->'med_schools') else med_schools end,
    experience = case when p ? 'experience' then public.si__nz(p->>'experience', 1500) else experience end,
    statement_themes = case when p ? 'statement_themes' then public.si__nz(p->>'statement_themes', 1500) else statement_themes end,
    help_wanted = case when p ? 'help_wanted' then public.si__tags(array(select jsonb_array_elements_text(p->'help_wanted')), 15) else help_wanted end,
    confidence = case when p ? 'confidence' then nullif(p->>'confidence', '')::int else confidence end,
    worries = case when p ? 'worries' then public.si__nz(p->>'worries', 1000) else worries end,
    access_needs = case when p ? 'access_needs' then public.si__nz(p->>'access_needs', 600) else access_needs end,
    availability = case when p ? 'availability' then public.si__clean_avail(p->'availability') else availability end,
    availability_note = case when p ? 'availability_note' then public.si__nz(p->>'availability_note', 300) else availability_note end,
    updates_consent = case when p ? 'updates_consent' then coalesce((p->>'updates_consent')::boolean, false) else updates_consent end,
    checklist = case when p ? 'checklist' and jsonb_typeof(p->'checklist') = 'object' and length((p->'checklist')::text) < 4000 then p->'checklist' else checklist end,
    practice_log = case when p ? 'practice_log' and jsonb_typeof(p->'practice_log') = 'array' and length((p->'practice_log')::text) < 20000 then p->'practice_log' else practice_log end,
    updated_at = now()
  where id = v;
end;
$$;
grant execute on function public.si_me_update(text, jsonb) to anon, authenticated;

create or replace function public.si_me_book_slot(p_token text, p_slot uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a public.si_applicants; n int;
begin
  select * into a from public.si_applicants where id = public.si__applicant_id(p_token);
  if a.mentor_id is null then raise exception 'You can book 1 to 1 time once you have been matched with a mentor.'; end if;
  select count(*) into n from public.si_slots where applicant_id = a.id and status = 'booked' and starts_at > now();
  if n >= 2 then raise exception 'You can hold up to two upcoming 1 to 1 sessions at a time. Cancel one to book another.'; end if;
  update public.si_slots set applicant_id = a.id, booked_at = now(), status = 'booked'
   where id = p_slot and mentor_id = a.mentor_id and status = 'open' and starts_at > now() + interval '2 hours';
  if not found then raise exception 'Sorry, that time has just gone. Please pick another.'; end if;
end;
$$;
grant execute on function public.si_me_book_slot(text, uuid) to anon, authenticated;

create or replace function public.si_me_cancel_slot(p_token text, p_slot uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v uuid := public.si__applicant_id(p_token);
begin
  update public.si_slots set applicant_id = null, booked_at = null, status = 'open'
   where id = p_slot and applicant_id = v and status = 'booked' and starts_at > now();
  if not found then raise exception 'That session can''t be cancelled here. Message your mentor through LACMS if it is very soon.'; end if;
end;
$$;
grant execute on function public.si_me_cancel_slot(text, uuid) to anon, authenticated;

create or replace function public.si_me_book_session(p_token text, p_session uuid, p_on boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a public.si_applicants; x public.si_sessions; taken int;
begin
  select * into a from public.si_applicants where id = public.si__applicant_id(p_token);
  if not p_on then
    delete from public.si_session_bookings where session_id = p_session and applicant_id = a.id;
    return;
  end if;
  if a.status not in ('approved', 'matched') then raise exception 'You can book group sessions once the team has confirmed your place.'; end if;
  select * into x from public.si_sessions where id = p_session for update;
  if x.id is null or x.cancelled or x.starts_at < now() then raise exception 'That session is not open for booking.'; end if;
  if x.audience = 'matched' and a.mentor_id is null then raise exception 'This session is for applicants who have been matched with a mentor.'; end if;
  if x.audience = 'interview_soon' and (public.si__next_interview(a.med_schools) is null or public.si__next_interview(a.med_schools) > (x.starts_at::date + 28)) then
    raise exception 'This session is kept for applicants with an interview in the four weeks after it. Add your interview dates if you have one.';
  end if;
  select count(*) into taken from public.si_session_bookings where session_id = x.id;
  if taken >= x.capacity then raise exception 'That session is full. New ones are added every week.'; end if;
  insert into public.si_session_bookings (session_id, applicant_id) values (x.id, a.id) on conflict do nothing;
end;
$$;
grant execute on function public.si_me_book_session(text, uuid, boolean) to anon, authenticated;

create or replace function public.si_me_rate(p_token text, p_slot uuid, p_session uuid, p_rating int, p_comment text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v uuid := public.si__applicant_id(p_token);
begin
  if p_slot is not null and not exists (select 1 from public.si_slots where id = p_slot and applicant_id = v) then raise exception 'Not your session.'; end if;
  if p_session is not null and not exists (select 1 from public.si_session_bookings where session_id = p_session and applicant_id = v) then raise exception 'Not your session.'; end if;
  insert into public.si_ratings (applicant_id, slot_id, session_id, rating, comment)
  values (v, p_slot, p_session, p_rating, public.si__nz(p_comment, 800));
exception when unique_violation then raise exception 'You have already rated this session. Thank you!';
end;
$$;
grant execute on function public.si_me_rate(text, uuid, uuid, int, text) to anon, authenticated;

create or replace function public.si_me_concern(p_token text, p_about text, p_message text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a public.si_applicants;
begin
  select * into a from public.si_applicants where id = public.si__applicant_id(p_token);
  if (select count(*) from public.si_concerns where applicant_id = a.id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have sent several messages today. If it is urgent, email the committee directly.';
  end if;
  insert into public.si_concerns (raised_by, applicant_id, mentor_id, about, message)
  values ('applicant', a.id, a.mentor_id, public.si__nz(p_about, 120), btrim(p_message));
end;
$$;
grant execute on function public.si_me_concern(text, text, text) to anon, authenticated;

-- Leave the programme. p_erase = true deletes everything about them straight away.
create or replace function public.si_me_withdraw(p_token text, p_erase boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v uuid := public.si__applicant_id(p_token);
begin
  update public.si_slots set applicant_id = null, booked_at = null, status = 'open' where applicant_id = v and status = 'booked' and starts_at > now();
  delete from public.si_session_bookings b using public.si_sessions s where b.session_id = s.id and b.applicant_id = v and s.starts_at > now();
  if p_erase then
    delete from public.si_applicants where id = v;
  else
    update public.si_applicants set status = 'withdrawn', mentor_id = null, updated_at = now() where id = v;
  end if;
end;
$$;
grant execute on function public.si_me_withdraw(text, boolean) to anon, authenticated;

-- =====================================================================================================================
-- 5. For the email function only (service role): find an applicant, rotate their link, record sends.
-- =====================================================================================================================
create or replace function public.si_service_lookup(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'first_name', first_name, 'email', email, 'guardian_name', guardian_name, 'guardian_email', guardian_email,
    'guardian_notified_at', guardian_notified_at, 'last_email_at', last_email_at)
  from public.si_applicants where token_hash = public.si_hash(p_token) and status <> 'withdrawn';
$$;
revoke all on function public.si_service_lookup(text) from public, anon, authenticated;

create or replace function public.si_service_rotate(p_email text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a public.si_applicants; v_token text := public.si_new_token();
begin
  select * into a from public.si_applicants
   where lower(email) = lower(btrim(p_email)) and status not in ('withdrawn', 'declined') order by created_at desc limit 1;
  if a.id is null then return null; end if;
  if a.last_email_at is not null and a.last_email_at > now() - interval '10 minutes' then return jsonb_build_object('throttled', true); end if;
  update public.si_applicants set token_hash = public.si_hash(v_token), last_email_at = now() where id = a.id;
  return jsonb_build_object('token', v_token, 'first_name', a.first_name, 'email', a.email);
end;
$$;
revoke all on function public.si_service_rotate(text) from public, anon, authenticated;

create or replace function public.si_service_mark(p_id uuid, p_guardian boolean)
returns void language sql volatile security definer set search_path = public as $$
  update public.si_applicants set last_email_at = now(),
    guardian_notified_at = case when p_guardian then now() else guardian_notified_at end where id = p_id;
$$;
revoke all on function public.si_service_mark(uuid, boolean) from public, anon, authenticated;

create or replace function public.si_service_applicant(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('first_name', first_name, 'email', email, 'mentor',
    (select display_name from public.si_mentors where user_id = a.mentor_id))
  from public.si_applicants a where id = p_id and status <> 'withdrawn';
$$;
revoke all on function public.si_service_applicant(uuid) from public, anon, authenticated;
grant execute on function public.si_service_lookup(text), public.si_service_rotate(text), public.si_service_mark(uuid, boolean),
  public.si_service_applicant(uuid) to service_role;

-- =====================================================================================================================
-- 6. Mentors (signed-in LACMS members)
-- =====================================================================================================================
create or replace function public.si_mentor_me()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare m public.si_mentors; mem record;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  select * into mem from public.si__who();
  select * into m from public.si_mentors where user_id = auth.uid();
  return jsonb_build_object(
    'is_member', mem.full_name is not null,
    'member', jsonb_build_object('name', mem.full_name, 'course', mem.course, 'year', mem.year_of_study, 'kind', mem.kind),
    'sankofa', jsonb_build_object('active', public.si__sankofa_active(auth.uid()),
      'badges', public.si__my_badges(auth.uid())),
    'is_admin', public.si_is_admin(),
    'signups_open', (select mentor_signups_open from public.si_settings where id = 1),
    'safeguarding_contact', (select safeguarding_contact from public.si_settings where id = 1),
    'mentor', case when m.user_id is null then null else to_jsonb(m) - 'committee_notes' end,
    'mentees', case when m.status = 'approved' then coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.first_name || ' ' || left(a.last_name, 1) || '.', 'pronouns', a.pronouns,
        'applicant_type', a.applicant_type, 'under_18', age(a.date_of_birth) < interval '18 years',
        'med_schools', a.med_schools, 'next_interview', public.si__next_interview(a.med_schools),
        'qualifications', a.qualifications, 'ucat_score', a.ucat_score, 'experience', a.experience, 'statement_themes', a.statement_themes,
        'help_wanted', a.help_wanted, 'confidence', a.confidence, 'worries', a.worries, 'access_needs', a.access_needs,
        'availability', a.availability, 'availability_note', a.availability_note, 'matched_at', a.matched_at,
        'feedback', coalesce((select jsonb_agg(jsonb_build_object('station', f.station, 'scores', f.scores, 'went_well', f.went_well, 'work_on', f.work_on,
            'mentor', f.mentor_name, 'created_at', f.created_at) order by f.created_at desc) from public.si_feedback f where f.applicant_id = a.id), '[]'::jsonb)
      ) order by public.si__next_interview(a.med_schools) nulls last)
      from public.si_applicants a where a.mentor_id = m.user_id and a.status = 'matched'), '[]'::jsonb) else '[]'::jsonb end,
    'slots', case when m.status = 'approved' then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'duration_min', s.duration_min,
        'focus', s.focus, 'join_url', s.join_url, 'status', s.status, 'applicant_id', s.applicant_id,
        'applicant', (select a.first_name || ' ' || left(a.last_name, 1) || '.' from public.si_applicants a where a.id = s.applicant_id)) order by s.starts_at)
      from public.si_slots s where s.mentor_id = m.user_id and s.status <> 'cancelled' and s.starts_at > now() - interval '30 days'), '[]'::jsonb) else '[]'::jsonb end,
    'sessions', case when m.status = 'approved' then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title,
        'description', x.description, 'starts_at', x.starts_at, 'duration_min', x.duration_min, 'location', x.location,
        'facilitators_needed', x.facilitators_needed,
        'facilitators', (select count(*) from public.si_session_mentors sm where sm.session_id = x.id),
        'booked', (select count(*) from public.si_session_bookings b where b.session_id = x.id), 'capacity', x.capacity,
        'mine', exists (select 1 from public.si_session_mentors sm where sm.session_id = x.id and sm.mentor_id = m.user_id),
        'join_url', case when exists (select 1 from public.si_session_mentors sm where sm.session_id = x.id and sm.mentor_id = m.user_id) then x.join_url end,
        'attendees', case when exists (select 1 from public.si_session_mentors sm where sm.session_id = x.id and sm.mentor_id = m.user_id) then
          coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || left(a.last_name, 1) || '.') order by a.first_name)
            from public.si_session_bookings b join public.si_applicants a on a.id = b.applicant_id where b.session_id = x.id), '[]'::jsonb) end
      ) order by x.starts_at) from public.si_sessions x where not x.cancelled and x.starts_at > now() - interval '7 days'), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;
revoke all on function public.si_mentor_me() from public, anon;
grant execute on function public.si_mentor_me() to authenticated;

create or replace function public.si_mentor_save(p jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare mem record; existing public.si_mentors;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  select * into mem from public.si__who();
  if mem.full_name is null then raise exception 'Mentoring is open to LACMS members and doctors in the LACMS network. Please sign in with your account.'; end if;
  select * into existing from public.si_mentors where user_id = auth.uid();
  if existing.user_id is null and not (select mentor_signups_open from public.si_settings where id = 1) then
    raise exception 'Mentor sign-ups are closed at the moment.';
  end if;
  if coalesce((p->>'code_of_conduct')::boolean, false) = false and existing.code_of_conduct_at is null then
    raise exception 'Please read and agree to the mentor code of conduct.';
  end if;
  insert into public.si_mentors as t (user_id, mentor_kind, display_name, course_year, interviewed_at, formats, strengths, bio, motivation, max_mentees,
    group_sessions, availability, code_of_conduct_at)
  values (auth.uid(), mem.kind, coalesce(public.si__nz(p->>'display_name', 80), mem.full_name), public.si__nz(p->>'course_year', 60),
    public.si__tags(array(select jsonb_array_elements_text(coalesce(p->'interviewed_at', '[]'::jsonb))), 12),
    public.si__tags(array(select jsonb_array_elements_text(coalesce(p->'formats', '[]'::jsonb))), 6),
    public.si__tags(array(select jsonb_array_elements_text(coalesce(p->'strengths', '[]'::jsonb))), 12),
    public.si__nz(p->>'bio', 600), public.si__nz(p->>'motivation', 1200), least(greatest(coalesce(nullif(p->>'max_mentees', '')::int, 2), 1), 5),
    coalesce((p->>'group_sessions')::boolean, true), public.si__clean_avail(p->'availability'), now())
  on conflict (user_id) do update set
    mentor_kind = excluded.mentor_kind, display_name = excluded.display_name, course_year = excluded.course_year, interviewed_at = excluded.interviewed_at,
    formats = excluded.formats, strengths = excluded.strengths, bio = excluded.bio, motivation = excluded.motivation,
    max_mentees = excluded.max_mentees, group_sessions = excluded.group_sessions, availability = excluded.availability,
    code_of_conduct_at = coalesce(t.code_of_conduct_at, excluded.code_of_conduct_at), updated_at = now();
end;
$$;
revoke all on function public.si_mentor_save(jsonb) from public, anon;
grant execute on function public.si_mentor_save(jsonb) to authenticated;

create or replace function public.si_mentor_slot_add(p_starts timestamptz, p_duration int, p_focus text, p_join_url text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v uuid;
begin
  if not public.si__approved_mentor() then raise exception 'Only approved mentors can offer times.'; end if;
  if p_starts < now() + interval '1 hour' then raise exception 'Pick a time at least an hour from now.'; end if;
  if p_starts > now() + interval '120 days' then raise exception 'Pick a time in the next four months.'; end if;
  if exists (select 1 from public.si_slots where mentor_id = auth.uid() and status in ('open', 'booked')
             and tstzrange(starts_at, starts_at + make_interval(mins => duration_min)) && tstzrange(p_starts, p_starts + make_interval(mins => p_duration))) then
    raise exception 'That overlaps a time you have already offered.';
  end if;
  insert into public.si_slots (mentor_id, starts_at, duration_min, focus, join_url)
  values (auth.uid(), p_starts, p_duration, public.si__nz(p_focus, 80), public.si__nz(p_join_url, 500)) returning id into v;
  return v;
end;
$$;
revoke all on function public.si_mentor_slot_add(timestamptz, int, text, text) from public, anon;
grant execute on function public.si_mentor_slot_add(timestamptz, int, text, text) to authenticated;

create or replace function public.si_mentor_slot_set(p_id uuid, p_status text, p_join_url text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if p_status not in ('cancelled', 'done', 'missed', 'keep') then raise exception 'Unknown status.'; end if;
  update public.si_slots set
    status = case when p_status = 'keep' then status else p_status end,
    join_url = case when p_join_url is null then join_url else public.si__nz(p_join_url, 500) end
  where id = p_id and mentor_id = auth.uid();
  if not found then raise exception 'That time is not yours.'; end if;
  if p_status = 'done' then return public.si__reward(auth.uid(), 'si_one_to_one', p_id::text, 15); end if;
  return '[]'::jsonb;
end;
$$;
revoke all on function public.si_mentor_slot_set(uuid, text, text) from public, anon;
grant execute on function public.si_mentor_slot_set(uuid, text, text) to authenticated;

create or replace function public.si_mentor_volunteer(p_session uuid, p_on boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.si__approved_mentor() then raise exception 'Only approved mentors can help run sessions.'; end if;
  if p_on then
    insert into public.si_session_mentors (session_id, mentor_id) values (p_session, auth.uid()) on conflict do nothing;
  else
    delete from public.si_session_mentors where session_id = p_session and mentor_id = auth.uid();
  end if;
end;
$$;
revoke all on function public.si_mentor_volunteer(uuid, boolean) from public, anon;
grant execute on function public.si_mentor_volunteer(uuid, boolean) to authenticated;

-- Feedback to a mentee: either their matched mentor, or a facilitator of a group session they booked.
create or replace function public.si_mentor_feedback(p_applicant uuid, p_slot uuid, p_session uuid, p_station text, p_scores jsonb, p_went_well text, p_work_on text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare ok boolean; fid uuid;
begin
  if not public.si__approved_mentor() then raise exception 'Only approved mentors can write feedback.'; end if;
  ok := exists (select 1 from public.si_applicants where id = p_applicant and mentor_id = auth.uid())
     or (p_session is not null and exists (select 1 from public.si_session_mentors sm join public.si_session_bookings b on b.session_id = sm.session_id
                                           where sm.session_id = p_session and sm.mentor_id = auth.uid() and b.applicant_id = p_applicant));
  if not ok then raise exception 'You can only write feedback for your mentees or people in your sessions.'; end if;
  if public.si__nz(p_went_well, 1500) is null and public.si__nz(p_work_on, 1500) is null then raise exception 'Write something that went well or something to work on.'; end if;
  insert into public.si_feedback (applicant_id, mentor_id, mentor_name, slot_id, session_id, station, scores, went_well, work_on)
  values (p_applicant, auth.uid(), (select display_name from public.si_mentors where user_id = auth.uid()), p_slot, p_session,
    public.si__nz(p_station, 100),
    coalesce((select jsonb_object_agg(k, least(greatest((v)::int, 1), 5)) from jsonb_each_text(case when jsonb_typeof(p_scores) = 'object' then p_scores else '{}'::jsonb end) e(k, v)
              where k in ('communication', 'empathy', 'structure', 'insight', 'reflection') and v ~ '^[1-5]$'), '{}'::jsonb),
    public.si__nz(p_went_well, 1500), public.si__nz(p_work_on, 1500)) returning id into fid;
  if p_session is not null then
    update public.si_session_bookings set attended = true where session_id = p_session and applicant_id = p_applicant;
  end if;
  if p_slot is not null then
    update public.si_slots set status = 'done' where id = p_slot and mentor_id = auth.uid() and status = 'booked' and starts_at < now();
  end if;
  return public.si__reward(auth.uid(), 'si_feedback', fid::text, 10);
end;
$$;
revoke all on function public.si_mentor_feedback(uuid, uuid, uuid, text, jsonb, text, text) from public, anon;
grant execute on function public.si_mentor_feedback(uuid, uuid, uuid, text, jsonb, text, text) to authenticated;

create or replace function public.si_mentor_concern(p_applicant uuid, p_about text, p_message text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.si_mentors where user_id = auth.uid()) then raise exception 'Only mentors can raise concerns here.'; end if;
  insert into public.si_concerns (raised_by, applicant_id, mentor_id, about, message)
  values ('mentor', p_applicant, auth.uid(), public.si__nz(p_about, 120), btrim(p_message));
end;
$$;
revoke all on function public.si_mentor_concern(uuid, text, text) from public, anon;
grant execute on function public.si_mentor_concern(uuid, text, text) to authenticated;

-- =====================================================================================================================
-- 7. Coordinators
-- =====================================================================================================================
create or replace function public.si_admin_overview()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.si_is_admin() then raise exception 'Only Sankofa coordinators can see this.'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) from public.si_settings s where id = 1),
    'applicants', coalesce((select jsonb_agg(to_jsonb(a) - 'token_hash' || jsonb_build_object(
        'age', extract(year from age(a.date_of_birth))::int,
        'next_interview', public.si__next_interview(a.med_schools),
        'sessions_booked', (select count(*) from public.si_session_bookings b where b.applicant_id = a.id),
        'slots_booked', (select count(*) from public.si_slots s where s.applicant_id = a.id and s.status in ('booked', 'done')),
        'feedback_count', (select count(*) from public.si_feedback f where f.applicant_id = a.id)
      ) order by public.si__next_interview(a.med_schools) nulls last, a.created_at) from public.si_applicants a), '[]'::jsonb),
    'mentors', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object(
        'email', (select u.email from auth.users u where u.id = m.user_id),
        'member_course', (select mm.course from public.members mm where mm.id = m.user_id),
        'member_year', (select mm.year_of_study from public.members mm where mm.id = m.user_id),
        'mentees', (select count(*) from public.si_applicants a where a.mentor_id = m.user_id and a.status = 'matched'),
        'open_slots', (select count(*) from public.si_slots s where s.mentor_id = m.user_id and s.status = 'open' and s.starts_at > now()),
        'done_slots', (select count(*) from public.si_slots s where s.mentor_id = m.user_id and s.status = 'done'),
        'rating', (select round(avg(r.rating)::numeric, 1) from public.si_ratings r join public.si_slots s on s.id = r.slot_id where s.mentor_id = m.user_id)
      ) order by m.status, m.created_at) from public.si_mentors m), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object(
        'booked', (select count(*) from public.si_session_bookings b where b.session_id = x.id),
        'attendees', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name, 'attended', b.attended))
            from public.si_session_bookings b join public.si_applicants a on a.id = b.applicant_id where b.session_id = x.id), '[]'::jsonb),
        'facilitators', coalesce((select jsonb_agg(m.display_name) from public.si_session_mentors sm join public.si_mentors m on m.user_id = sm.mentor_id
            where sm.session_id = x.id), '[]'::jsonb),
        'rating', (select round(avg(r.rating)::numeric, 1) from public.si_ratings r where r.session_id = x.id)
      ) order by x.starts_at desc) from public.si_sessions x where x.starts_at > now() - interval '120 days'), '[]'::jsonb),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'mentor_id', s.mentor_id, 'applicant_id', s.applicant_id, 'starts_at', s.starts_at,
        'duration_min', s.duration_min, 'status', s.status, 'focus', s.focus) order by s.starts_at)
      from public.si_slots s where s.starts_at > now() - interval '60 days'), '[]'::jsonb),
    'concerns', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'applicant_name', (select a.first_name || ' ' || a.last_name from public.si_applicants a where a.id = c.applicant_id),
        'mentor_name', (select m.display_name from public.si_mentors m where m.user_id = c.mentor_id)) order by c.status, c.created_at desc)
      from public.si_concerns c), '[]'::jsonb),
    'ratings', coalesce((select jsonb_agg(jsonb_build_object('rating', r.rating, 'comment', r.comment, 'created_at', r.created_at,
        'session', (select x.title from public.si_sessions x where x.id = r.session_id),
        'mentor', (select m.display_name from public.si_slots s join public.si_mentors m on m.user_id = s.mentor_id where s.id = r.slot_id)) order by r.created_at desc)
      from public.si_ratings r), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.si_admin_overview() from public, anon;
grant execute on function public.si_admin_overview() to authenticated;

create or replace function public.si_admin_applicant(p_id uuid, p_status text, p_mentor uuid, p_notes text, p_set_mentor boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
declare cur public.si_applicants;
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  select * into cur from public.si_applicants where id = p_id;
  if cur.id is null then raise exception 'That applicant no longer exists.'; end if;
  if p_set_mentor and p_mentor is not null and not exists (select 1 from public.si_mentors where user_id = p_mentor and status = 'approved') then
    raise exception 'That mentor is not approved.';
  end if;
  update public.si_applicants set
    mentor_id = case when p_set_mentor then p_mentor else mentor_id end,
    matched_at = case when p_set_mentor and p_mentor is not null and p_mentor is distinct from cur.mentor_id then now()
                      when p_set_mentor and p_mentor is null then null else matched_at end,
    status = coalesce(case when p_status in ('new', 'approved', 'matched', 'waitlist', 'completed', 'declined') then p_status end,
                      case when p_set_mentor and p_mentor is not null then 'matched'
                           when p_set_mentor and p_mentor is null and cur.status = 'matched' then 'approved' end, status),
    committee_notes = case when p_notes is null then committee_notes else public.si__nz(p_notes, 2000) end,
    updated_at = now()
  where id = p_id;
  -- A new mentor should not inherit the old mentor's bookings.
  if p_set_mentor and p_mentor is distinct from cur.mentor_id then
    update public.si_slots set applicant_id = null, booked_at = null, status = 'open'
     where applicant_id = p_id and status = 'booked' and starts_at > now();
  end if;
end;
$$;
revoke all on function public.si_admin_applicant(uuid, text, uuid, text, boolean) from public, anon;
grant execute on function public.si_admin_applicant(uuid, text, uuid, text, boolean) to authenticated;

create or replace function public.si_admin_delete_applicant(p_id uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  update public.si_slots set applicant_id = null, booked_at = null, status = 'open' where applicant_id = p_id and status = 'booked' and starts_at > now();
  delete from public.si_applicants where id = p_id;
end;
$$;
revoke all on function public.si_admin_delete_applicant(uuid) from public, anon;
grant execute on function public.si_admin_delete_applicant(uuid) to authenticated;

create or replace function public.si_admin_mentor(p_user uuid, p_status text, p_notes text, p_max int)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  update public.si_mentors set
    status = case when p_status in ('pending', 'approved', 'paused', 'declined') then p_status else status end,
    committee_notes = case when p_notes is null then committee_notes else public.si__nz(p_notes, 2000) end,
    max_mentees = case when p_max between 1 and 5 then p_max else max_mentees end,
    updated_at = now()
  where user_id = p_user;
  if p_status in ('paused', 'declined') then
    update public.si_slots set status = 'cancelled' where mentor_id = p_user and status = 'open';
  end if;
end;
$$;
revoke all on function public.si_admin_mentor(uuid, text, text, int) from public, anon;
grant execute on function public.si_admin_mentor(uuid, text, text, int) to authenticated;

create or replace function public.si_admin_session_save(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v uuid := nullif(p->>'id', '')::uuid;
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  if v is null then
    insert into public.si_sessions (kind, title, description, starts_at, duration_min, capacity, facilitators_needed, location, join_url, audience)
    values (p->>'kind', btrim(p->>'title'), public.si__nz(p->>'description', 1000), (p->>'starts_at')::timestamptz,
      coalesce(nullif(p->>'duration_min', '')::int, 60), coalesce(nullif(p->>'capacity', '')::int, 12), coalesce(nullif(p->>'facilitators_needed', '')::int, 0),
      public.si__nz(p->>'location', 120), public.si__nz(p->>'join_url', 500), coalesce(nullif(p->>'audience', ''), 'all'))
    returning id into v;
  else
    update public.si_sessions set kind = p->>'kind', title = btrim(p->>'title'), description = public.si__nz(p->>'description', 1000),
      starts_at = (p->>'starts_at')::timestamptz, duration_min = coalesce(nullif(p->>'duration_min', '')::int, 60),
      capacity = coalesce(nullif(p->>'capacity', '')::int, 12), facilitators_needed = coalesce(nullif(p->>'facilitators_needed', '')::int, 0),
      location = public.si__nz(p->>'location', 120), join_url = public.si__nz(p->>'join_url', 500),
      audience = coalesce(nullif(p->>'audience', ''), 'all'), cancelled = coalesce((p->>'cancelled')::boolean, false)
    where id = v;
  end if;
  return v;
end;
$$;
revoke all on function public.si_admin_session_save(jsonb) from public, anon;
grant execute on function public.si_admin_session_save(jsonb) to authenticated;

create or replace function public.si_admin_session_delete(p_id uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  delete from public.si_sessions where id = p_id;
end;
$$;
revoke all on function public.si_admin_session_delete(uuid) from public, anon;
grant execute on function public.si_admin_session_delete(uuid) to authenticated;

create or replace function public.si_admin_attendance(p_session uuid, p_applicant uuid, p_attended boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  update public.si_session_bookings set attended = p_attended where session_id = p_session and applicant_id = p_applicant;
end;
$$;
revoke all on function public.si_admin_attendance(uuid, uuid, boolean) from public, anon;
grant execute on function public.si_admin_attendance(uuid, uuid, boolean) to authenticated;

create or replace function public.si_admin_concern(p_id uuid, p_note text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  update public.si_concerns set status = 'handled', handled_note = public.si__nz(p_note, 2000), handled_by = auth.uid(), handled_at = now() where id = p_id;
end;
$$;
revoke all on function public.si_admin_concern(uuid, text) from public, anon;
grant execute on function public.si_admin_concern(uuid, text) to authenticated;

create or replace function public.si_admin_settings(p jsonb)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.si_is_admin() then raise exception 'Only coordinators can do this.'; end if;
  update public.si_settings set
    applicant_registration_open = coalesce((p->>'applicant_registration_open')::boolean, applicant_registration_open),
    mentor_signups_open = coalesce((p->>'mentor_signups_open')::boolean, mentor_signups_open),
    cycle_label = coalesce(public.si__nz(p->>'cycle_label', 40), cycle_label),
    public_notice = case when p ? 'public_notice' then public.si__nz(p->>'public_notice', 400) else public_notice end,
    safeguarding_contact = case when p ? 'safeguarding_contact' then public.si__nz(p->>'safeguarding_contact', 200) else safeguarding_contact end,
    updated_at = now()
  where id = 1;
end;
$$;
revoke all on function public.si_admin_settings(jsonb) from public, anon;
grant execute on function public.si_admin_settings(jsonb) to authenticated;

commit;
