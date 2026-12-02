-- Members Hub by course + Ask the Pharma (run once in the Supabase SQL Editor; safe to run again)
--
-- What this adds:
--   1. hub_courses: one row per course the Members Hub shows as a "course space" (Medicine, MPharm & PharmSci,
--      Biomedical Science, ...). Each row says which members.course values belong to it, which resources.courses
--      values its Resources tab shows, its colour, and which extra features it has ('sankofa', 'ask').
--   2. hub_course_people: course leads and course reps for each course. A person can be a member, a professional, or
--      just a name (someone who has no login yet). The committee adds and removes them from the course page itself.
--   3. Ask the Pharma (built generically as "ask", switched on per course): students post questions every member and
--      professional can read; professionals (pharmacists for Pharmacy), the committee and that course's leads answer.
--      Includes "Me too" votes, following a question, "Helpful" votes on answers, the asker marking the answer that
--      solved it, a "Verified" mark from a pharmacist or the committee, anonymous questions (anonymous to everyone
--      except the committee, for safety), pinning, hiding, locking, reports, and "new answer" counts for followers.
--   4. A Hub Access feature "dash_courses" (closed by default) for anyone besides the president and the Executive
--      Committee who should manage course leads/reps and moderate Ask the Pharma.
--
-- Everything that reads Ask the Pharma goes through the functions below (security definer), so anonymous askers'
-- names never leave the database for people who must not see them. Needs the members, network_professionals and resources tables (migrations 014/015, 065/067, 123). Hub Access (060) is optional.

begin;

-- =====================================================================================================================
-- 0. Who may do what
-- =====================================================================================================================

create or replace function public.hub_is_viewer()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- Checks the tables directly (rather than is_lacms_member() / is_professional()) so this migration doesn't depend on
  -- which older helper functions exist in the project.
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.members m where m.id = auth.uid()) then return true; end if;
  begin
    return exists (select 1 from public.network_professionals np where np.user_id = auth.uid() and np.is_active);
  exception when undefined_table or undefined_column then
    return false;
  end;
end;
$$;
revoke all on function public.hub_is_viewer() from public, anon;
grant execute on function public.hub_is_viewer() to authenticated;

-- Hub Access feature for managing course spaces (closed by default; president + Executive Committee always can).
-- Skipped quietly if Hub Access (migration 060) isn't in this project.
do $$
declare names text;
begin
  if to_regclass('public.hub_access_rules') is null then return; end if;
  select string_agg(quote_literal(f), ', ') into names
  from (select feature as f from public.hub_access_rules union select 'dash_courses') x;
  alter table public.hub_access_rules drop constraint if exists hub_access_rules_feature_check;
  execute 'alter table public.hub_access_rules add constraint hub_access_rules_feature_check check (feature in (' || names || '))';
  execute $i$insert into public.hub_access_rules (feature, allow_members, allow_professionals, member_types, courses, titles, blocked_display)
           values ('dash_courses', false, false, null, null, null, 'hidden') on conflict (feature) do nothing$i$;
end;
$$;

create or replace function public.hub_course_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare ok boolean := false;
begin
  if auth.uid() is null then return false; end if;
  -- The president (same account as is_president()) and the Executive Committee can always manage course spaces.
  if auth.uid() = '22044cd2-6804-4142-96c4-5c475ce9347a'::uuid then return true; end if;
  if exists (select 1 from public.members m where m.id = auth.uid() and m.member_type = 'executive_committee') then return true; end if;
  -- Anyone else given "Members Hub: Course spaces" in Hub Access, if Hub Access is set up.
  if to_regprocedure('public.has_hub_access(text)') is not null then
    begin
      execute 'select coalesce(public.has_hub_access($1), false)' into ok using 'dash_courses';
    exception when others then ok := false;
    end;
  end if;
  return coalesce(ok, false);
end;
$$;
revoke all on function public.hub_course_admin() from public, anon;
grant execute on function public.hub_course_admin() to authenticated;

-- =====================================================================================================================
-- 1. Courses
-- =====================================================================================================================

create table if not exists public.hub_courses (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  short_name text not null check (char_length(btrim(short_name)) between 2 and 30),
  tagline text check (tagline is null or char_length(tagline) <= 140),
  description text check (description is null or char_length(description) <= 1200),
  accent text not null default 'gold' check (accent in ('gold', 'green', 'red', 'purple', 'blue', 'pink')),
  icon text not null default 'book',
  member_courses text[] not null default '{}',
  resource_courses text[] not null default '{}',
  features text[] not null default '{}' check (features <@ array['sankofa', 'ask']::text[]),
  ask_title text check (ask_title is null or char_length(ask_title) <= 40),
  ask_topics text[] not null default '{}',
  ask_pro_categories text[],
  sort_order int not null default 0,
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

comment on table public.hub_courses is 'Course spaces in the Members Hub. member_courses = members.course values that belong here; resource_courses = resources.courses values shown in its Resources tab.';
comment on column public.hub_courses.ask_pro_categories is 'network_professionals.category values allowed to answer in this course''s Ask feature. null = any active professional.';

insert into public.hub_courses (slug, name, short_name, tagline, description, accent, icon, member_courses, resource_courses, features, ask_title, ask_topics, ask_pro_categories, sort_order) values
  ('medicine', 'Medicine', 'Medicine', 'MBChB at Lincoln: Sankofa Circles, resources and your course team.',
   'Everything for LACMS medics in one place: Sankofa mentorship, the resources other medics recommend, and the people who represent you.',
   'gold', 'medicine', array['Medicine'], array['Medicine'], array['sankofa'], null, '{}', null, 10),
  ('pharmacy', 'MPharm & PharmSci', 'Pharmacy', 'Pharmacy and Pharmaceutical Science: ask a pharmacist, share resources, meet your reps.',
   'For MPharm and Pharmaceutical Science students. Ask the Pharma puts your questions in front of practising pharmacists and the committee, and everyone can learn from the answers.',
   'green', 'pharmacy', array['Pharmacy', 'MPharm', 'Pharmaceutical Science', 'Pharmaceutical Sciences', 'PharmSci'], array['Pharmacy'], array['ask'], 'Ask the Pharma',
   array['Pharmacology', 'Clinical & therapeutics', 'Calculations', 'Pharmaceutics', 'Law & ethics', 'Placements & foundation year', 'OSCEs & exams', 'Careers', 'Other'],
   array['pharmacist'], 20),
  ('biomedical-science', 'Biomedical Science', 'Biomed', 'Lab skills, modules and next steps after BMS.', null, 'red', 'biomed', array['Biomedical Science'], array['Biomedical Science'], '{}', null, '{}', null, 30),
  ('nursing', 'Nursing', 'Nursing', 'Placements, revision and support from nurses who have been there.', null, 'blue', 'nursing', array['Nursing'], array['Nursing'], '{}', null, '{}', null, 40),
  ('midwifery', 'Midwifery', 'Midwifery', 'Placements, revision and your midwifery community.', null, 'pink', 'midwifery', array['Midwifery'], array['Midwifery'], '{}', null, '{}', null, 50),
  ('dental', 'Dental Hygiene and Therapy', 'Dental', 'Clinic tips, resources and your dental course team.', null, 'purple', 'dental', array['Dental Hygiene and Therapy'], array['Dental Hygiene and Therapy'], '{}', null, '{}', null, 60),
  ('radiography', 'Diagnostic Radiography', 'Radiography', 'Imaging, placements and resources for radiographers.', null, 'gold', 'radiography', array['Diagnostic Radiography'], array['Diagnostic Radiography'], '{}', null, '{}', null, 70),
  ('occupational-therapy', 'Occupational Therapy', 'OT', 'Placements, practice and your OT community.', null, 'green', 'ot', array['Occupational Therapy'], array['Occupational Therapy'], '{}', null, '{}', null, 80)
on conflict (slug) do nothing;

alter table public.hub_courses enable row level security;
drop policy if exists "Hub viewers read active courses" on public.hub_courses;
create policy "Hub viewers read active courses" on public.hub_courses for select to authenticated
  using ((is_active and public.hub_is_viewer()) or public.hub_course_admin());
drop policy if exists "Course admins edit courses" on public.hub_courses;
create policy "Course admins edit courses" on public.hub_courses for update to authenticated
  using (public.hub_course_admin()) with check (public.hub_course_admin());
revoke all on public.hub_courses from anon;
grant select on public.hub_courses to authenticated;
grant update (tagline, description, is_active, ask_topics, sort_order, updated_at) on public.hub_courses to authenticated;

-- Which course space a members.course value belongs to (case-insensitive).
create or replace function public.hub_course_for(p_course text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select c.slug from public.hub_courses c
  where p_course is not null and exists (select 1 from unnest(c.member_courses) m where lower(m) = lower(btrim(p_course)))
  order by c.sort_order limit 1;
$$;
revoke all on function public.hub_course_for(text) from public, anon;
grant execute on function public.hub_course_for(text) to authenticated;

-- =====================================================================================================================
-- 2. Course leads and reps
-- =====================================================================================================================

create table if not exists public.hub_course_people (
  id uuid primary key default gen_random_uuid(),
  course_slug text not null references public.hub_courses (slug) on delete cascade on update cascade,
  role text not null check (role in ('lead', 'rep')),
  member_id uuid references public.members (id) on delete cascade,
  professional_id uuid references public.network_professionals (id) on delete cascade,
  display_name text check (display_name is null or char_length(btrim(display_name)) between 2 and 80),
  title text check (title is null or char_length(title) <= 60),
  year_label text check (year_label is null or char_length(year_label) <= 40),
  blurb text check (blurb is null or char_length(blurb) <= 280),
  sort_order int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint hub_course_people_one_person check (num_nonnulls(member_id, professional_id, display_name) = 1)
);
create index if not exists hub_course_people_course_idx on public.hub_course_people (course_slug, role, sort_order);
create unique index if not exists hub_course_people_member_uniq on public.hub_course_people (course_slug, role, member_id) where member_id is not null;
create unique index if not exists hub_course_people_pro_uniq on public.hub_course_people (course_slug, role, professional_id) where professional_id is not null;

alter table public.hub_course_people enable row level security;
-- No direct reads (names of members come from the members table, which is private): use hub_get_course_people().
drop policy if exists "Course admins manage course people" on public.hub_course_people;
create policy "Course admins manage course people" on public.hub_course_people for all to authenticated
  using (public.hub_course_admin()) with check (public.hub_course_admin());
revoke all on public.hub_course_people from anon;
grant select, insert, update, delete on public.hub_course_people to authenticated;

create or replace function public.hub_get_course_people(p_slug text default null)
returns table (
  id uuid, course_slug text, role text, title text, year_label text, blurb text, sort_order int,
  name text, detail text, person_kind text, user_id uuid, photo_url text, linkedin_url text,
  member_id uuid, professional_id uuid
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.course_slug, p.role, p.title, p.year_label, p.blurb, p.sort_order,
         coalesce(m.full_name, np.full_name, p.display_name),
         case when m.id is not null then nullif(concat_ws(' · ', m.course, m.year_of_study), '')
              when np.id is not null then nullif(concat_ws(' · ', np.title, np.organisation), '')
              else null end,
         case when m.id is not null then 'member' when np.id is not null then 'professional' else 'guest' end,
         coalesce(m.id, np.user_id),
         np.photo_url,
         np.linkedin_url,
         p.member_id, p.professional_id
  from public.hub_course_people p
  join public.hub_courses c on c.slug = p.course_slug
  left join public.members m on m.id = p.member_id
  left join public.network_professionals np on np.id = p.professional_id
  where public.hub_is_viewer()
    and (p_slug is null or p.course_slug = p_slug)
    and (c.is_active or public.hub_course_admin())
  order by p.course_slug, case p.role when 'lead' then 0 else 1 end, p.sort_order, p.created_at;
$$;
revoke all on function public.hub_get_course_people(text) from public, anon;
grant execute on function public.hub_get_course_people(text) to authenticated;

-- Committee: find a member or professional to make a lead/rep.
create or replace function public.hub_admin_search_people(p_query text)
returns table (kind text, id uuid, name text, detail text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare q text := btrim(coalesce(p_query, ''));
begin
  if not public.hub_course_admin() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if char_length(q) < 2 then return; end if;
  return query
    (select 'member'::text, m.id, m.full_name, nullif(concat_ws(' · ', m.course, m.year_of_study), '')
     from public.members m where m.full_name ilike '%' || q || '%' order by m.full_name limit 12)
    union all
    (select 'professional'::text, np.id, np.full_name, nullif(concat_ws(' · ', np.title, np.organisation), '')
     from public.network_professionals np where np.is_active and np.full_name ilike '%' || q || '%' order by np.full_name limit 8);
end;
$$;
revoke all on function public.hub_admin_search_people(text) from public, anon;
grant execute on function public.hub_admin_search_people(text) to authenticated;

-- =====================================================================================================================
-- 3. Ask (Ask the Pharma)
-- =====================================================================================================================

create table if not exists public.ask_questions (
  id uuid primary key default gen_random_uuid(),
  course_slug text not null references public.hub_courses (slug) on delete cascade on update cascade,
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name text not null,
  author_detail text,
  is_anonymous boolean not null default false,
  body text not null check (char_length(btrim(body)) between 10 and 1000),
  topic text check (topic is null or char_length(topic) <= 40),
  accepted_answer_id uuid,
  answer_count int not null default 0,
  reply_count int not null default 0,
  metoo_count int not null default 0,
  first_answer_at timestamptz,
  is_pinned boolean not null default false,
  is_locked boolean not null default false,
  is_hidden boolean not null default false,
  hidden_reason text,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  last_activity_at timestamptz not null default now()
);
create index if not exists ask_questions_feed_idx on public.ask_questions (course_slug, created_at desc);
create index if not exists ask_questions_author_idx on public.ask_questions (author_id, created_at desc);

create table if not exists public.ask_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.ask_questions (id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name text not null,
  author_detail text,
  author_role text not null check (author_role in ('pharmacist', 'professional', 'committee', 'course_lead', 'asker')),
  body text not null check (char_length(btrim(body)) between 2 and 3000),
  reference_url text check (reference_url is null or (char_length(reference_url) <= 500 and reference_url ~* '^https?://')),
  is_verified boolean not null default false,
  verified_by_name text,
  helpful_count int not null default 0,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists ask_answers_question_idx on public.ask_answers (question_id, created_at);

do $$ begin
  alter table public.ask_questions add constraint ask_questions_accepted_fk
    foreign key (accepted_answer_id) references public.ask_answers (id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.ask_metoo (
  question_id uuid not null references public.ask_questions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (question_id, user_id)
);
create table if not exists public.ask_helpful (
  answer_id uuid not null references public.ask_answers (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);
create table if not exists public.ask_follows (
  question_id uuid not null references public.ask_questions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (question_id, user_id)
);
create index if not exists ask_follows_user_idx on public.ask_follows (user_id);
create table if not exists public.ask_reports (
  id uuid primary key default gen_random_uuid(),
  target_kind text not null check (target_kind in ('question', 'answer')),
  target_id uuid not null,
  reporter_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (target_kind, target_id, reporter_id)
);

alter table public.ask_questions enable row level security;
alter table public.ask_answers enable row level security;
alter table public.ask_metoo enable row level security;
alter table public.ask_helpful enable row level security;
alter table public.ask_follows enable row level security;
alter table public.ask_reports enable row level security;
-- No policies on purpose: every read and write goes through the functions below.
revoke all on public.ask_questions, public.ask_answers, public.ask_metoo, public.ask_helpful, public.ask_follows, public.ask_reports from anon, authenticated;

-- ---- helpers --------------------------------------------------------------------------------------------------------

create or replace function public.ask__course_on(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.hub_courses c where c.slug = p_slug and 'ask' = any (c.features) and (c.is_active or public.hub_course_admin()));
$$;
revoke all on function public.ask__course_on(text) from public, anon, authenticated;

-- The role the caller answers with in a course, or null if they can't answer.
create or replace function public.ask_answer_role(p_slug text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); cats text[]; pro_cat text; mt text;
begin
  if uid is null then return null; end if;
  select c.ask_pro_categories into cats from public.hub_courses c where c.slug = p_slug;
  select np.category into pro_cat from public.network_professionals np where np.user_id = uid and np.is_active limit 1;
  if pro_cat is not null and (cats is null or pro_cat = any (cats)) then
    return case when pro_cat = 'pharmacist' then 'pharmacist' else 'professional' end;
  end if;
  if exists (select 1 from public.hub_course_people p where p.course_slug = p_slug and p.role = 'lead' and p.member_id = uid) then
    return 'course_lead';
  end if;
  select m.member_type into mt from public.members m where m.id = uid;
  if public.hub_course_admin() or mt in ('executive_committee', 'supporting_committee') then return 'committee'; end if;
  return null;
end;
$$;
revoke all on function public.ask_answer_role(text) from public, anon;
grant execute on function public.ask_answer_role(text) to authenticated;

create or replace function public.ask__can_verify()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.hub_course_admin()
      or exists (select 1 from public.network_professionals np where np.user_id = auth.uid() and np.is_active and np.category = 'pharmacist');
$$;
revoke all on function public.ask__can_verify() from public, anon, authenticated;

create or replace function public.ask__recount(p_question uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.ask_questions q set
    answer_count = (select count(*) from public.ask_answers a where a.question_id = q.id and not a.is_hidden and a.author_role <> 'asker'),
    reply_count = (select count(*) from public.ask_answers a where a.question_id = q.id and not a.is_hidden),
    metoo_count = (select count(*) from public.ask_metoo m where m.question_id = q.id),
    first_answer_at = (select min(a.created_at) from public.ask_answers a where a.question_id = q.id and not a.is_hidden and a.author_role <> 'asker'),
    accepted_answer_id = case when exists (select 1 from public.ask_answers a where a.id = q.accepted_answer_id and not a.is_hidden) then q.accepted_answer_id else null end
  where q.id = p_question;
$$;
revoke all on function public.ask__recount(uuid) from public, anon, authenticated;

-- Can the caller see this question at all?
create or replace function public.ask__visible(p_question uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.ask_questions q
    where q.id = p_question and public.hub_is_viewer() and public.ask__course_on(q.course_slug)
      and (not q.is_hidden or q.author_id = auth.uid() or public.hub_course_admin())
  );
$$;
revoke all on function public.ask__visible(uuid) from public, anon, authenticated;

-- ---- reading ----------------------------------------------------------------------------------------------------------

-- The feed. p_filter: all | unanswered | answered | resolved | mine | following | pinned
-- p_sort: latest | top | active | oldest
create or replace function public.ask_feed(
  p_course text, p_filter text default 'all', p_topic text default null, p_search text default null,
  p_sort text default 'latest', p_limit int default 20, p_offset int default 0
)
returns table (
  id uuid, body text, topic text, created_at timestamptz, edited_at timestamptz, last_activity_at timestamptz,
  author_name text, author_detail text, is_anonymous boolean, is_mine boolean,
  answer_count int, reply_count int, metoo_count int, i_metoo boolean, i_follow boolean,
  is_pinned boolean, is_locked boolean, is_hidden boolean, status text, top_answer jsonb, new_answers int, total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); admin boolean := public.hub_course_admin(); q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.hub_is_viewer() or not public.ask__course_on(p_course) then return; end if;
  return query
  with base as (
    select x.* from public.ask_questions x
    where x.course_slug = p_course
      and (not x.is_hidden or x.author_id = uid or admin)
      and (p_topic is null or x.topic = p_topic)
      and (q is null or x.body ilike '%' || q || '%' or x.topic ilike '%' || q || '%')
      and case coalesce(p_filter, 'all')
            when 'unanswered' then x.answer_count = 0 and not x.is_locked
            when 'answered' then x.answer_count > 0
            when 'resolved' then x.accepted_answer_id is not null
            when 'mine' then x.author_id = uid
            when 'following' then exists (select 1 from public.ask_follows f where f.question_id = x.id and f.user_id = uid)
            when 'pinned' then x.is_pinned
            else true end
  ), counted as (
    select b.*, count(*) over () as n from base b
  )
  select c.id, c.body, c.topic, c.created_at, c.edited_at, c.last_activity_at,
         case when c.is_anonymous and c.author_id <> uid and not admin then null else c.author_name end,
         case when c.is_anonymous and c.author_id <> uid and not admin then null else c.author_detail end,
         c.is_anonymous, c.author_id = uid,
         c.answer_count, c.reply_count, c.metoo_count,
         exists (select 1 from public.ask_metoo m where m.question_id = c.id and m.user_id = uid),
         exists (select 1 from public.ask_follows f where f.question_id = c.id and f.user_id = uid),
         c.is_pinned, c.is_locked, c.is_hidden,
         case when c.accepted_answer_id is not null then 'resolved' when c.answer_count > 0 then 'answered' else 'open' end,
         (select jsonb_build_object('id', a.id, 'author_name', a.author_name, 'author_role', a.author_role, 'author_detail', a.author_detail,
                                    'body', left(a.body, 280), 'is_verified', a.is_verified, 'is_accepted', a.id = c.accepted_answer_id,
                                    'helpful_count', a.helpful_count, 'created_at', a.created_at)
          from public.ask_answers a
          where a.question_id = c.id and not a.is_hidden and a.author_role <> 'asker'
          order by (a.id = c.accepted_answer_id) desc, a.is_verified desc, a.helpful_count desc, a.created_at
          limit 1),
         coalesce((select count(*)::int from public.ask_follows f join public.ask_answers a on a.question_id = f.question_id
                   where f.question_id = c.id and f.user_id = uid and a.created_at > f.last_seen_at and a.author_id <> uid and not a.is_hidden), 0),
         c.n
  from counted c
  order by
    case when coalesce(p_filter, 'all') in ('all', 'unanswered') and coalesce(p_sort, 'latest') <> 'oldest' then c.is_pinned else false end desc,
    case when p_sort = 'top' then c.metoo_count end desc nulls last,
    case when p_sort = 'active' then c.last_activity_at end desc nulls last,
    case when p_sort = 'oldest' then c.created_at end asc nulls last,
    c.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.ask_feed(text, text, text, text, text, int, int) from public, anon;
grant execute on function public.ask_feed(text, text, text, text, text, int, int) to authenticated;

-- One question with all its answers, as JSON.
create or replace function public.ask_thread(p_question uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); admin boolean := public.hub_course_admin(); q public.ask_questions; res jsonb; my_role text;
begin
  if not public.ask__visible(p_question) then return null; end if;
  select * into q from public.ask_questions where id = p_question;
  my_role := public.ask_answer_role(q.course_slug);
  select jsonb_build_object(
    'question', jsonb_build_object(
      'id', q.id, 'course_slug', q.course_slug, 'body', q.body, 'topic', q.topic, 'created_at', q.created_at, 'edited_at', q.edited_at,
      'author_name', case when q.is_anonymous and q.author_id <> uid and not admin then null else q.author_name end,
      'author_detail', case when q.is_anonymous and q.author_id <> uid and not admin then null else q.author_detail end,
      'is_anonymous', q.is_anonymous, 'is_mine', q.author_id = uid,
      'answer_count', q.answer_count, 'reply_count', q.reply_count, 'metoo_count', q.metoo_count,
      'i_metoo', exists (select 1 from public.ask_metoo m where m.question_id = q.id and m.user_id = uid),
      'i_follow', exists (select 1 from public.ask_follows f where f.question_id = q.id and f.user_id = uid),
      'is_pinned', q.is_pinned, 'is_locked', q.is_locked, 'is_hidden', q.is_hidden, 'hidden_reason', q.hidden_reason,
      'accepted_answer_id', q.accepted_answer_id,
      'status', case when q.accepted_answer_id is not null then 'resolved' when q.answer_count > 0 then 'answered' else 'open' end
    ),
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'body', a.body, 'author_name', a.author_name, 'author_detail', a.author_detail, 'author_role', a.author_role,
        'reference_url', a.reference_url, 'is_verified', a.is_verified, 'verified_by_name', a.verified_by_name,
        'helpful_count', a.helpful_count, 'is_hidden', a.is_hidden, 'created_at', a.created_at, 'edited_at', a.edited_at,
        'is_mine', a.author_id = uid, 'is_accepted', a.id = q.accepted_answer_id,
        'i_helpful', exists (select 1 from public.ask_helpful h where h.answer_id = a.id and h.user_id = uid),
        'author_is_asker_anon', a.author_role = 'asker' and q.is_anonymous and q.author_id <> uid and not admin
      ) order by (a.id = q.accepted_answer_id) desc, a.created_at)
      from public.ask_answers a
      where a.question_id = q.id and (not a.is_hidden or a.author_id = uid or admin)
    ), '[]'::jsonb),
    'me', jsonb_build_object(
      'answer_role', my_role, 'is_admin', admin, 'can_verify', public.ask__can_verify(),
      'can_reply', (q.author_id = uid) or my_role is not null
    )
  ) into res;
  -- The anonymous asker's own follow-ups must not reveal their name either.
  res := jsonb_set(res, '{answers}', coalesce((
    select jsonb_agg(case when (e->>'author_is_asker_anon')::boolean
                          then e || jsonb_build_object('author_name', null, 'author_detail', null) else e end)
    from jsonb_array_elements(res->'answers') e), '[]'::jsonb));
  return res;
end;
$$;
revoke all on function public.ask_thread(uuid) from public, anon;
grant execute on function public.ask_thread(uuid) to authenticated;

-- Numbers for the header, plus the people answering most.
create or replace function public.ask_stats(p_course text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.hub_is_viewer() or not public.ask__course_on(p_course) then null else jsonb_build_object(
    'questions', (select count(*) from public.ask_questions q where q.course_slug = p_course and not q.is_hidden),
    'answered', (select count(*) from public.ask_questions q where q.course_slug = p_course and not q.is_hidden and q.answer_count > 0),
    'resolved', (select count(*) from public.ask_questions q where q.course_slug = p_course and not q.is_hidden and q.accepted_answer_id is not null),
    'unanswered', (select count(*) from public.ask_questions q where q.course_slug = p_course and not q.is_hidden and q.answer_count = 0 and not q.is_locked),
    'median_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from (q.first_answer_at - q.created_at)) / 3600.0))::numeric, 1)
                     from public.ask_questions q where q.course_slug = p_course and not q.is_hidden and q.first_answer_at is not null),
    'answerers', (select count(distinct a.author_id) from public.ask_answers a join public.ask_questions q on q.id = a.question_id
                  where q.course_slug = p_course and not a.is_hidden and a.author_role <> 'asker'),
    'top', coalesce((select jsonb_agg(t) from (
              select a.author_name as name, max(a.author_role) as role, max(a.author_detail) as detail, count(*) as answers,
                     count(*) filter (where a.is_verified or a.id = q.accepted_answer_id) as stars
              from public.ask_answers a join public.ask_questions q on q.id = a.question_id
              where q.course_slug = p_course and not a.is_hidden and a.author_role <> 'asker' and not q.is_hidden
              group by a.author_id, a.author_name order by count(*) desc, max(a.created_at) desc limit 5) t), '[]'::jsonb)
  ) end;
$$;
revoke all on function public.ask_stats(text) from public, anon;
grant execute on function public.ask_stats(text) to authenticated;

-- New answers on the questions the caller follows (for badges on the course tile and the Ask tab).
create or replace function public.ask_my_updates()
returns table (course_slug text, question_id uuid, new_answers int)
language sql
stable
security definer
set search_path = public
as $$
  select q.course_slug, q.id, count(a.id)::int
  from public.ask_follows f
  join public.ask_questions q on q.id = f.question_id
  join public.ask_answers a on a.question_id = q.id and a.created_at > f.last_seen_at and a.author_id <> f.user_id and not a.is_hidden
  where f.user_id = auth.uid() and public.hub_is_viewer()
  group by q.course_slug, q.id;
$$;
revoke all on function public.ask_my_updates() from public, anon;
grant execute on function public.ask_my_updates() to authenticated;

create or replace function public.ask_mark_seen(p_question uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.ask_follows set last_seen_at = now() where question_id = p_question and user_id = auth.uid();
$$;
revoke all on function public.ask_mark_seen(uuid) from public, anon;
grant execute on function public.ask_mark_seen(uuid) to authenticated;

-- ---- writing ----------------------------------------------------------------------------------------------------------

create or replace function public.ask_post_question(p_course text, p_body text, p_topic text default null, p_anonymous boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); nm text; det text; topics text[]; new_id uuid; recent int;
begin
  if uid is null or not public.hub_is_viewer() then raise exception 'Please log in to ask a question.' using errcode = '42501'; end if;
  if not public.ask__course_on(p_course) then raise exception 'Questions are not open here.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_body, ''))) < 10 then raise exception 'Please write at least 10 characters.' using errcode = '22023'; end if;
  if char_length(btrim(p_body)) > 1000 then raise exception 'Please keep your question under 1000 characters.' using errcode = '22023'; end if;
  select c.ask_topics into topics from public.hub_courses c where c.slug = p_course;
  if p_topic is not null and cardinality(topics) > 0 and not (p_topic = any (topics)) then
    raise exception 'Pick a topic from the list.' using errcode = '22023';
  end if;
  select count(*) into recent from public.ask_questions where author_id = uid and created_at > now() - interval '1 hour';
  if recent >= 6 then raise exception 'You have asked a lot in the last hour. Please try again a little later.' using errcode = 'P0001'; end if;

  select m.full_name, nullif(concat_ws(' · ', m.course, m.year_of_study), '') into nm, det from public.members m where m.id = uid;
  if nm is null then
    select np.full_name, nullif(concat_ws(' · ', np.title, np.organisation), '') into nm, det
    from public.network_professionals np where np.user_id = uid and np.is_active limit 1;
  end if;
  if nm is null then raise exception 'We could not find your profile.' using errcode = '42501'; end if;

  insert into public.ask_questions (course_slug, author_id, author_name, author_detail, is_anonymous, body, topic)
  values (p_course, uid, nm, det, coalesce(p_anonymous, false), btrim(p_body), p_topic)
  returning id into new_id;
  insert into public.ask_follows (question_id, user_id) values (new_id, uid) on conflict do nothing;
  return new_id;
end;
$$;
revoke all on function public.ask_post_question(text, text, text, boolean) from public, anon;
grant execute on function public.ask_post_question(text, text, text, boolean) to authenticated;

create or replace function public.ask_edit_question(p_question uuid, p_body text, p_topic text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare q public.ask_questions; topics text[];
begin
  select * into q from public.ask_questions where id = p_question;
  if q.id is null or q.author_id <> auth.uid() then raise exception 'You can only edit your own question.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 10 and 1000 then raise exception 'Questions need 10 to 1000 characters.' using errcode = '22023'; end if;
  select c.ask_topics into topics from public.hub_courses c where c.slug = q.course_slug;
  if p_topic is not null and cardinality(topics) > 0 and not (p_topic = any (topics)) then raise exception 'Pick a topic from the list.' using errcode = '22023'; end if;
  update public.ask_questions set body = btrim(p_body), topic = p_topic, edited_at = now() where id = p_question;
end;
$$;
revoke all on function public.ask_edit_question(uuid, text, text) from public, anon;
grant execute on function public.ask_edit_question(uuid, text, text) to authenticated;

create or replace function public.ask_delete_question(p_question uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.ask_questions where id = p_question and (author_id = auth.uid() or public.hub_course_admin())) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  delete from public.ask_reports where target_kind = 'answer' and target_id in (select id from public.ask_answers where question_id = p_question);
  delete from public.ask_reports where target_kind = 'question' and target_id = p_question;
  delete from public.ask_questions where id = p_question;
end;
$$;
revoke all on function public.ask_delete_question(uuid) from public, anon;
grant execute on function public.ask_delete_question(uuid) to authenticated;

create or replace function public.ask_post_answer(p_question uuid, p_body text, p_reference_url text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); q public.ask_questions; role_ text; nm text; det text; new_id uuid; recent int; ref text := nullif(btrim(coalesce(p_reference_url, '')), '');
begin
  if not public.ask__visible(p_question) then raise exception 'That question is not available.' using errcode = '42501'; end if;
  select * into q from public.ask_questions where id = p_question;
  if q.is_locked and not public.hub_course_admin() then raise exception 'This question is closed to new replies.' using errcode = '42501'; end if;
  role_ := public.ask_answer_role(q.course_slug);
  if role_ is null then
    if q.author_id = uid then role_ := 'asker';
    else raise exception 'Only pharmacists, the committee and course leads can answer. Tap "Me too" to show you want an answer too.' using errcode = '42501';
    end if;
  end if;
  if char_length(btrim(coalesce(p_body, ''))) < 2 then raise exception 'Please write an answer.' using errcode = '22023'; end if;
  if char_length(btrim(p_body)) > 3000 then raise exception 'Please keep it under 3000 characters.' using errcode = '22023'; end if;
  if ref is not null and ref !~* '^https?://' then ref := 'https://' || ref; end if;
  select count(*) into recent from public.ask_answers where author_id = uid and created_at > now() - interval '1 hour';
  if recent >= 30 then raise exception 'That is a lot of replies in an hour. Please try again shortly.' using errcode = 'P0001'; end if;

  if role_ = 'asker' then
    nm := q.author_name; det := q.author_detail;
  elsif role_ in ('pharmacist', 'professional') then
    select np.full_name, nullif(concat_ws(' · ', np.title, np.organisation), '') into nm, det
    from public.network_professionals np where np.user_id = uid and np.is_active limit 1;
  else
    select m.full_name, coalesce(nullif(m.committee_role, ''), nullif(concat_ws(' · ', m.course, m.year_of_study), '')) into nm, det
    from public.members m where m.id = uid;
    if role_ = 'course_lead' then
      select coalesce(nullif(p.title, ''), 'Course lead') into det from public.hub_course_people p
      where p.course_slug = q.course_slug and p.role = 'lead' and p.member_id = uid limit 1;
    end if;
  end if;
  if nm is null then raise exception 'We could not find your profile.' using errcode = '42501'; end if;

  insert into public.ask_answers (question_id, author_id, author_name, author_detail, author_role, body, reference_url)
  values (p_question, uid, nm, det, role_, btrim(p_body), ref)
  returning id into new_id;
  update public.ask_questions set last_activity_at = now() where id = p_question;
  perform public.ask__recount(p_question);
  insert into public.ask_follows (question_id, user_id) values (p_question, uid)
  on conflict (question_id, user_id) do update set last_seen_at = now();
  return new_id;
end;
$$;
revoke all on function public.ask_post_answer(uuid, text, text) from public, anon;
grant execute on function public.ask_post_answer(uuid, text, text) to authenticated;

create or replace function public.ask_edit_answer(p_answer uuid, p_body text, p_reference_url text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare ref text := nullif(btrim(coalesce(p_reference_url, '')), '');
begin
  if not exists (select 1 from public.ask_answers where id = p_answer and author_id = auth.uid()) then
    raise exception 'You can only edit your own answer.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 2 and 3000 then raise exception 'Answers need 2 to 3000 characters.' using errcode = '22023'; end if;
  if ref is not null and ref !~* '^https?://' then ref := 'https://' || ref; end if;
  -- An edited answer loses its "Verified" mark: the pharmacist checked the old wording.
  update public.ask_answers set body = btrim(p_body), reference_url = ref, edited_at = now(), is_verified = false, verified_by_name = null
  where id = p_answer;
end;
$$;
revoke all on function public.ask_edit_answer(uuid, text, text) from public, anon;
grant execute on function public.ask_edit_answer(uuid, text, text) to authenticated;

create or replace function public.ask_delete_answer(p_answer uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare qid uuid;
begin
  select question_id into qid from public.ask_answers where id = p_answer and (author_id = auth.uid() or public.hub_course_admin());
  if qid is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  delete from public.ask_reports where target_kind = 'answer' and target_id = p_answer;
  delete from public.ask_answers where id = p_answer;
  perform public.ask__recount(qid);
end;
$$;
revoke all on function public.ask_delete_answer(uuid) from public, anon;
grant execute on function public.ask_delete_answer(uuid) to authenticated;

create or replace function public.ask_toggle_metoo(p_question uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); now_on boolean;
begin
  if not public.ask__visible(p_question) then raise exception 'That question is not available.' using errcode = '42501'; end if;
  if exists (select 1 from public.ask_questions where id = p_question and author_id = uid) then
    raise exception 'This is your own question.' using errcode = '22023';
  end if;
  if exists (select 1 from public.ask_metoo where question_id = p_question and user_id = uid) then
    delete from public.ask_metoo where question_id = p_question and user_id = uid; now_on := false;
  else
    insert into public.ask_metoo (question_id, user_id) values (p_question, uid);
    insert into public.ask_follows (question_id, user_id) values (p_question, uid) on conflict do nothing;
    now_on := true;
  end if;
  perform public.ask__recount(p_question);
  return now_on;
end;
$$;
revoke all on function public.ask_toggle_metoo(uuid) from public, anon;
grant execute on function public.ask_toggle_metoo(uuid) to authenticated;

create or replace function public.ask_toggle_follow(p_question uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if not public.ask__visible(p_question) then raise exception 'That question is not available.' using errcode = '42501'; end if;
  if exists (select 1 from public.ask_follows where question_id = p_question and user_id = uid) then
    delete from public.ask_follows where question_id = p_question and user_id = uid; return false;
  end if;
  insert into public.ask_follows (question_id, user_id) values (p_question, uid);
  return true;
end;
$$;
revoke all on function public.ask_toggle_follow(uuid) from public, anon;
grant execute on function public.ask_toggle_follow(uuid) to authenticated;

create or replace function public.ask_toggle_helpful(p_answer uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); qid uuid; now_on boolean;
begin
  select question_id into qid from public.ask_answers where id = p_answer and not is_hidden;
  if qid is null or not public.ask__visible(qid) then raise exception 'That answer is not available.' using errcode = '42501'; end if;
  if exists (select 1 from public.ask_answers where id = p_answer and author_id = uid) then raise exception 'This is your own answer.' using errcode = '22023'; end if;
  if exists (select 1 from public.ask_helpful where answer_id = p_answer and user_id = uid) then
    delete from public.ask_helpful where answer_id = p_answer and user_id = uid; now_on := false;
  else
    insert into public.ask_helpful (answer_id, user_id) values (p_answer, uid); now_on := true;
  end if;
  update public.ask_answers set helpful_count = (select count(*) from public.ask_helpful h where h.answer_id = p_answer) where id = p_answer;
  return now_on;
end;
$$;
revoke all on function public.ask_toggle_helpful(uuid) from public, anon;
grant execute on function public.ask_toggle_helpful(uuid) to authenticated;

-- The asker (or the committee) marks the answer that solved it. Passing the same answer again un-marks it.
create or replace function public.ask_accept_answer(p_question uuid, p_answer uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare q public.ask_questions;
begin
  select * into q from public.ask_questions where id = p_question;
  if q.id is null or not (q.author_id = auth.uid() or public.hub_course_admin()) then raise exception 'Only the person who asked can do that.' using errcode = '42501'; end if;
  if not exists (select 1 from public.ask_answers where id = p_answer and question_id = p_question and not is_hidden and author_role <> 'asker') then
    raise exception 'Pick an answer to this question.' using errcode = '22023';
  end if;
  if q.accepted_answer_id = p_answer then
    update public.ask_questions set accepted_answer_id = null where id = p_question; return false;
  end if;
  update public.ask_questions set accepted_answer_id = p_answer, last_activity_at = now() where id = p_question;
  return true;
end;
$$;
revoke all on function public.ask_accept_answer(uuid, uuid) from public, anon;
grant execute on function public.ask_accept_answer(uuid, uuid) to authenticated;

-- A pharmacist or the committee marks an answer as checked ("Verified"). Toggles.
create or replace function public.ask_verify_answer(p_answer uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare a public.ask_answers; nm text;
begin
  if not public.ask__can_verify() then raise exception 'Only pharmacists and the committee can verify answers.' using errcode = '42501'; end if;
  select * into a from public.ask_answers where id = p_answer;
  if a.id is null or a.author_role = 'asker' then raise exception 'That answer is not available.' using errcode = '22023'; end if;
  if a.author_id = auth.uid() and not public.hub_course_admin() then raise exception 'Ask another pharmacist to verify your own answer.' using errcode = '22023'; end if;
  if a.is_verified then
    update public.ask_answers set is_verified = false, verified_by_name = null where id = p_answer; return false;
  end if;
  select coalesce((select np.full_name from public.network_professionals np where np.user_id = auth.uid() and np.is_active limit 1),
                  (select m.full_name from public.members m where m.id = auth.uid()), 'LACMS') into nm;
  update public.ask_answers set is_verified = true, verified_by_name = nm where id = p_answer;
  return true;
end;
$$;
revoke all on function public.ask_verify_answer(uuid) from public, anon;
grant execute on function public.ask_verify_answer(uuid) to authenticated;

create or replace function public.ask_report(p_kind text, p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare qid uuid;
begin
  if p_kind = 'question' then qid := p_id;
  elsif p_kind = 'answer' then select question_id into qid from public.ask_answers where id = p_id;
  else raise exception 'Unknown item.' using errcode = '22023'; end if;
  if qid is null or not public.ask__visible(qid) then raise exception 'That is not available.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Please say what is wrong.' using errcode = '22023'; end if;
  insert into public.ask_reports (target_kind, target_id, reason) values (p_kind, p_id, left(btrim(p_reason), 500))
  on conflict (target_kind, target_id, reporter_id) do update set reason = excluded.reason, resolved_at = null, created_at = now();
end;
$$;
revoke all on function public.ask_report(text, uuid, text) from public, anon;
grant execute on function public.ask_report(text, uuid, text) to authenticated;

-- Committee moderation. p_action: hide | unhide | pin | unpin | lock | unlock (pin/lock only for questions).
create or replace function public.ask_moderate(p_kind text, p_id uuid, p_action text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare qid uuid;
begin
  if not public.hub_course_admin() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_kind = 'question' then
    update public.ask_questions set
      is_hidden = case p_action when 'hide' then true when 'unhide' then false else is_hidden end,
      hidden_reason = case p_action when 'hide' then nullif(btrim(coalesce(p_reason, '')), '') when 'unhide' then null else hidden_reason end,
      is_pinned = case p_action when 'pin' then true when 'unpin' then false else is_pinned end,
      is_locked = case p_action when 'lock' then true when 'unlock' then false else is_locked end
    where id = p_id;
    qid := p_id;
  elsif p_kind = 'answer' and p_action in ('hide', 'unhide') then
    update public.ask_answers set is_hidden = (p_action = 'hide') where id = p_id returning question_id into qid;
    if qid is not null then perform public.ask__recount(qid); end if;
  else
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  if p_action in ('hide', 'unhide') then
    update public.ask_reports set resolved_at = now() where target_kind = p_kind and target_id = p_id and resolved_at is null;
  end if;
end;
$$;
revoke all on function public.ask_moderate(text, uuid, text, text) from public, anon;
grant execute on function public.ask_moderate(text, uuid, text, text) to authenticated;

create or replace function public.ask_admin_reports(p_course text)
returns table (id uuid, target_kind text, target_id uuid, question_id uuid, excerpt text, reason text, created_at timestamptz, reports int)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.hub_course_admin() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return query
    select min(r.id::text)::uuid, r.target_kind, r.target_id,
           coalesce(a.question_id, q.id),
           left(coalesce(a.body, q.body), 160),
           string_agg(r.reason, ' / ' order by r.created_at),
           max(r.created_at), count(*)::int
    from public.ask_reports r
    left join public.ask_answers a on r.target_kind = 'answer' and a.id = r.target_id
    left join public.ask_questions q on q.id = case when r.target_kind = 'question' then r.target_id else a.question_id end
    where r.resolved_at is null and q.course_slug = p_course
    group by r.target_kind, r.target_id, a.question_id, q.id, a.body, q.body
    order by max(r.created_at) desc;
end;
$$;
revoke all on function public.ask_admin_reports(text) from public, anon;
grant execute on function public.ask_admin_reports(text) to authenticated;

create or replace function public.ask_admin_dismiss_reports(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.hub_course_admin() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  update public.ask_reports set resolved_at = now() where target_kind = p_kind and target_id = p_id and resolved_at is null;
end;
$$;
revoke all on function public.ask_admin_dismiss_reports(text, uuid) from public, anon;
grant execute on function public.ask_admin_dismiss_reports(text, uuid) to authenticated;

-- =====================================================================================================================
-- 4. The hub home: one row per course with its numbers
-- =====================================================================================================================

create or replace function public.hub_course_overview()
returns table (
  slug text, member_count int, resource_count int, new_resources int, people jsonb,
  ask_questions int, ask_unanswered int, ask_new_answers int, is_mine boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select m.course from public.members m where m.id = auth.uid()
  )
  select c.slug,
    (select count(*)::int from public.members m where exists (select 1 from unnest(c.member_courses) mc where lower(mc) = lower(btrim(m.course)))),
    (select count(*)::int from public.resources r where r.status = 'approved' and not coalesce(r.is_hidden, false) and r.courses && c.resource_courses),
    (select count(*)::int from public.resources r where r.status = 'approved' and not coalesce(r.is_hidden, false) and r.courses && c.resource_courses and r.approved_at > now() - interval '14 days'),
    coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(m.full_name, np.full_name, p.display_name), 'role', p.role, 'photo_url', np.photo_url)
                               order by case p.role when 'lead' then 0 else 1 end, p.sort_order, p.created_at)
              from public.hub_course_people p
              left join public.members m on m.id = p.member_id
              left join public.network_professionals np on np.id = p.professional_id
              where p.course_slug = c.slug), '[]'::jsonb),
    (select count(*)::int from public.ask_questions q where q.course_slug = c.slug and not q.is_hidden),
    (select count(*)::int from public.ask_questions q where q.course_slug = c.slug and not q.is_hidden and q.answer_count = 0 and not q.is_locked),
    coalesce((select count(a.id)::int from public.ask_follows f join public.ask_questions q on q.id = f.question_id
              join public.ask_answers a on a.question_id = q.id and a.created_at > f.last_seen_at and a.author_id <> f.user_id and not a.is_hidden
              where f.user_id = auth.uid() and q.course_slug = c.slug), 0),
    exists (select 1 from me where exists (select 1 from unnest(c.member_courses) mc where lower(mc) = lower(btrim(me.course))))
  from public.hub_courses c
  where public.hub_is_viewer() and (c.is_active or public.hub_course_admin())
  order by c.sort_order;
$$;
revoke all on function public.hub_course_overview() from public, anon;
grant execute on function public.hub_course_overview() to authenticated;

commit;
