-- 138: Ask the Pharma portal.
--
-- Needs: 136-course-spaces-and-ask-the-pharma.sql (ask_* tables and helpers, hub_is_viewer, hub_course_admin).
-- Safe to run more than once. The portal still works without this migration (it falls back to the 136 functions),
-- but the Live sessions page, expert profiles, topic numbers, the activity feed and the Library need it.
--
-- Adds:
--   ask_expert_profiles      a short public profile for people who answer (headline, specialties, bio, office hours)
--   ask_sessions             live Q&A sessions / clinics, with "I'm going"
--   ask_portal(course)       everything the portal home needs in one call
--   ask_library(course, ..)  verified and accepted answers, for the Library and study mode
--   ask_save_expert_profile, ask_session_save, ask_session_delete, ask_session_toggle_going

begin;

-- =====================================================================================================================
-- 1. Expert profiles
-- =====================================================================================================================
create table if not exists public.ask_expert_profiles (
  user_id uuid not null references auth.users (id) on delete cascade,
  course_slug text not null references public.hub_courses (slug) on delete cascade on update cascade,
  headline text check (headline is null or char_length(headline) <= 90),
  specialties text[] not null default '{}' check (cardinality(specialties) <= 6),
  bio text check (bio is null or char_length(bio) <= 600),
  office_hours text check (office_hours is null or char_length(office_hours) <= 90),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_slug)
);
alter table public.ask_expert_profiles enable row level security;
revoke all on public.ask_expert_profiles from anon, authenticated;

-- Only people who can answer in the course can have a profile there.
create or replace function public.ask_save_expert_profile(
  p_course text, p_headline text, p_specialties text[], p_bio text, p_office_hours text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.ask_answer_role(p_course) is null then raise exception 'Only people who answer here can have an expert profile.'; end if;
  insert into public.ask_expert_profiles as e (user_id, course_slug, headline, specialties, bio, office_hours, updated_at)
  values (auth.uid(), p_course, nullif(btrim(coalesce(p_headline, '')), ''),
          coalesce((select array_agg(distinct left(btrim(s), 40)) from unnest(coalesce(p_specialties, '{}')) s where btrim(s) <> ''), '{}'),
          nullif(btrim(coalesce(p_bio, '')), ''), nullif(btrim(coalesce(p_office_hours, '')), ''), now())
  on conflict (user_id, course_slug) do update set
    headline = excluded.headline, specialties = excluded.specialties, bio = excluded.bio,
    office_hours = excluded.office_hours, updated_at = now();
end;
$$;
revoke all on function public.ask_save_expert_profile(text, text, text[], text, text) from public, anon;
grant execute on function public.ask_save_expert_profile(text, text, text[], text, text) to authenticated;

-- =====================================================================================================================
-- 2. Live sessions
-- =====================================================================================================================
create table if not exists public.ask_sessions (
  id uuid primary key default gen_random_uuid(),
  course_slug text not null references public.hub_courses (slug) on delete cascade on update cascade,
  title text not null check (char_length(btrim(title)) between 3 and 90),
  description text check (description is null or char_length(description) <= 600),
  host_name text check (host_name is null or char_length(host_name) <= 80),
  starts_at timestamptz not null,
  ends_at timestamptz,
  location text check (location is null or char_length(location) <= 120),
  join_url text check (join_url is null or (char_length(join_url) <= 500 and join_url ~* '^https?://')),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists ask_sessions_course_idx on public.ask_sessions (course_slug, starts_at);
create table if not exists public.ask_session_going (
  session_id uuid not null references public.ask_sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
alter table public.ask_sessions enable row level security;
alter table public.ask_session_going enable row level security;
revoke all on public.ask_sessions, public.ask_session_going from anon, authenticated;

-- Create (p_id null) or update a session. Course admins and anyone who answers in the course can host.
create or replace function public.ask_session_save(
  p_course text, p_id uuid, p_title text, p_description text, p_host_name text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_location text, p_join_url text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid; owner uuid;
begin
  if not public.ask__course_on(p_course) then raise exception 'This course has no Ask feature.'; end if;
  if not (public.hub_course_admin() or public.ask_answer_role(p_course) is not null) then
    raise exception 'Only the committee and people who answer here can schedule sessions.';
  end if;
  if p_id is null then
    insert into public.ask_sessions (course_slug, title, description, host_name, starts_at, ends_at, location, join_url)
    values (p_course, btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''), nullif(btrim(coalesce(p_host_name, '')), ''),
            p_starts_at, p_ends_at, nullif(btrim(coalesce(p_location, '')), ''), nullif(btrim(coalesce(p_join_url, '')), ''))
    returning id into sid;
    return sid;
  end if;
  select created_by into owner from public.ask_sessions where id = p_id and course_slug = p_course;
  if owner is null then raise exception 'That session no longer exists.'; end if;
  if owner <> auth.uid() and not public.hub_course_admin() then raise exception 'Only the host or the committee can change this session.'; end if;
  update public.ask_sessions set title = btrim(p_title), description = nullif(btrim(coalesce(p_description, '')), ''),
    host_name = nullif(btrim(coalesce(p_host_name, '')), ''), starts_at = p_starts_at, ends_at = p_ends_at,
    location = nullif(btrim(coalesce(p_location, '')), ''), join_url = nullif(btrim(coalesce(p_join_url, '')), '')
  where id = p_id;
  return p_id;
end;
$$;
revoke all on function public.ask_session_save(text, uuid, text, text, text, timestamptz, timestamptz, text, text) from public, anon;
grant execute on function public.ask_session_save(text, uuid, text, text, text, timestamptz, timestamptz, text, text) to authenticated;

create or replace function public.ask_session_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.ask_sessions where id = p_id and (created_by = auth.uid() or public.hub_course_admin());
  if not found then raise exception 'Only the host or the committee can remove this session.'; end if;
end;
$$;
revoke all on function public.ask_session_delete(uuid) from public, anon;
grant execute on function public.ask_session_delete(uuid) to authenticated;

-- Returns true when the caller is now going.
create or replace function public.ask_session_toggle_going(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare c text;
begin
  select course_slug into c from public.ask_sessions where id = p_id;
  if c is null or not public.hub_is_viewer() or not public.ask__course_on(c) then raise exception 'That session isn''t available.'; end if;
  delete from public.ask_session_going where session_id = p_id and user_id = auth.uid();
  if found then return false; end if;
  insert into public.ask_session_going (session_id, user_id) values (p_id, auth.uid());
  return true;
end;
$$;
revoke all on function public.ask_session_toggle_going(uuid) from public, anon;
grant execute on function public.ask_session_toggle_going(uuid) to authenticated;

-- =====================================================================================================================
-- 3. The portal home in one call
-- =====================================================================================================================
-- Privacy: the activity feed never names students (askers); it names only the people who answer, as answers already do.
create or replace function public.ask_portal(p_course text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); topics text[]; res jsonb;
begin
  if not public.hub_is_viewer() or not public.ask__course_on(p_course) then return null; end if;
  select c.ask_topics into topics from public.hub_courses c where c.slug = p_course;

  select jsonb_build_object(
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object('topic', t.topic, 'questions', coalesce(s.n, 0), 'answered', coalesce(s.answered, 0), 'last_at', s.last_at) order by t.ord)
      from unnest(coalesce(topics, '{}')) with ordinality as t (topic, ord)
      left join (
        select q.topic, count(*) as n, count(*) filter (where q.answer_count > 0) as answered, max(q.last_activity_at) as last_at
        from public.ask_questions q where q.course_slug = p_course and not q.is_hidden group by q.topic
      ) s on s.topic = t.topic
    ), '[]'::jsonb),

    -- Most "me too"s and answers in the last 21 days.
    'trending', coalesce((
      select jsonb_agg(x) from (
        select q.id, left(q.body, 220) as body, q.topic, q.answer_count, q.metoo_count, q.created_at,
               case when q.accepted_answer_id is not null then 'resolved' when q.answer_count > 0 then 'answered' else 'open' end as status,
               (q.metoo_count * 2 + q.answer_count * 3 + (select count(*) from public.ask_follows f where f.question_id = q.id)) as score
        from public.ask_questions q
        where q.course_slug = p_course and not q.is_hidden and q.last_activity_at > now() - interval '21 days'
        order by 8 desc, q.last_activity_at desc limit 6
      ) x
    ), '[]'::jsonb),

    'activity', coalesce((
      select jsonb_agg(z.e order by (z.e->>'at')::timestamptz desc) from (
        select u.e from (
        (select jsonb_build_object('kind', 'question', 'at', q.created_at, 'question_id', q.id, 'excerpt', left(q.body, 110), 'topic', q.topic) as e
         from public.ask_questions q where q.course_slug = p_course and not q.is_hidden order by q.created_at desc limit 8)
        union all
        (select jsonb_build_object('kind', 'answer', 'at', a.created_at, 'question_id', q.id, 'excerpt', left(q.body, 110), 'topic', q.topic,
                                   'actor', a.author_name, 'role', a.author_role)
         from public.ask_answers a join public.ask_questions q on q.id = a.question_id
         where q.course_slug = p_course and not q.is_hidden and not a.is_hidden and a.author_role <> 'asker' order by a.created_at desc limit 8)
        ) u order by (u.e->>'at')::timestamptz desc limit 10
      ) z
    ), '[]'::jsonb),

    'experts', coalesce((
      select jsonb_agg(x order by x.answers desc, x.last_at desc nulls last) from (
        select left(md5(ids.user_id::text), 12) as user_key,
               coalesce(st.name, np.full_name, m.full_name) as name,
               coalesce(st.role, case when np.category = 'pharmacist' then 'pharmacist' when np.user_id is not null then 'professional' else 'committee' end) as role,
               coalesce(st.detail, nullif(concat_ws(', ', np.title, np.organisation), '')) as detail,
               coalesce(st.answers, 0) as answers, coalesce(st.verified, 0) as verified, coalesce(st.accepted, 0) as accepted,
               coalesce(st.helpful, 0) as helpful, st.last_at,
               p.headline, coalesce(p.specialties, '{}') as specialties, p.bio, p.office_hours, np.photo_url,
               ids.user_id = uid as is_me
        from (
          select a.author_id as user_id from public.ask_answers a join public.ask_questions q on q.id = a.question_id
          where q.course_slug = p_course and not a.is_hidden and a.author_role <> 'asker'
          union select e.user_id from public.ask_expert_profiles e where e.course_slug = p_course
        ) ids
        left join lateral (
          select (array_agg(a.author_name order by a.created_at desc))[1] as name,
                 (array_agg(a.author_role order by a.created_at desc))[1] as role,
                 (array_agg(a.author_detail order by a.created_at desc))[1] as detail,
                 count(*) as answers, count(*) filter (where a.is_verified) as verified,
                 count(*) filter (where a.id = q.accepted_answer_id) as accepted,
                 sum(a.helpful_count) as helpful, max(a.created_at) as last_at
          from public.ask_answers a join public.ask_questions q on q.id = a.question_id
          where a.author_id = ids.user_id and q.course_slug = p_course and not a.is_hidden and not q.is_hidden and a.author_role <> 'asker'
        ) st on true
        left join public.ask_expert_profiles p on p.user_id = ids.user_id and p.course_slug = p_course
        left join lateral (select n.* from public.network_professionals n where n.user_id = ids.user_id and n.is_active limit 1) np on true
        left join public.members m on m.id = ids.user_id
        limit 24
      ) x where x.name is not null
    ), '[]'::jsonb),

    'weekly', coalesce((
      select jsonb_agg(jsonb_build_object('week', w.wk, 'questions', coalesce(qn.n, 0), 'answers', coalesce(an.n, 0)) order by w.wk)
      from generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') as w (wk)
      left join (select date_trunc('week', q.created_at) as wk, count(*) as n from public.ask_questions q
                 where q.course_slug = p_course and not q.is_hidden group by 1) qn on qn.wk = w.wk
      left join (select date_trunc('week', a.created_at) as wk, count(*) as n from public.ask_answers a join public.ask_questions q on q.id = a.question_id
                 where q.course_slug = p_course and not a.is_hidden and a.author_role <> 'asker' group by 1) an on an.wk = w.wk
    ), '[]'::jsonb),

    'me', jsonb_build_object(
      'asked', (select count(*) from public.ask_questions q where q.course_slug = p_course and q.author_id = uid),
      'answers_received', (select count(*) from public.ask_answers a join public.ask_questions q on q.id = a.question_id
                           where q.course_slug = p_course and q.author_id = uid and a.author_role <> 'asker' and not a.is_hidden),
      'solved', (select count(*) from public.ask_questions q where q.course_slug = p_course and q.author_id = uid and q.accepted_answer_id is not null),
      'following', (select count(*) from public.ask_follows f join public.ask_questions q on q.id = f.question_id where q.course_slug = p_course and f.user_id = uid),
      'answers_given', (select count(*) from public.ask_answers a join public.ask_questions q on q.id = a.question_id
                        where q.course_slug = p_course and a.author_id = uid and a.author_role <> 'asker' and not a.is_hidden),
      'helpful_received', (select coalesce(sum(a.helpful_count), 0) from public.ask_answers a join public.ask_questions q on q.id = a.question_id
                           where q.course_slug = p_course and a.author_id = uid and not a.is_hidden),
      'verified_given', (select count(*) from public.ask_answers a join public.ask_questions q on q.id = a.question_id
                         where q.course_slug = p_course and a.author_id = uid and a.is_verified and not a.is_hidden)
    ),

    'sessions', coalesce((
      select jsonb_agg(x order by x.starts_at) from (
        select s.id, s.title, s.description, s.host_name, s.starts_at, s.ends_at, s.location, s.join_url,
               (select count(*) from public.ask_session_going g where g.session_id = s.id) as going,
               exists (select 1 from public.ask_session_going g where g.session_id = s.id and g.user_id = uid) as i_going,
               (s.created_by = uid or public.hub_course_admin()) as can_edit
        from public.ask_sessions s
        where s.course_slug = p_course and coalesce(s.ends_at, s.starts_at + interval '1 hour') > now() - interval '30 days'
        order by s.starts_at limit 20
      ) x
    ), '[]'::jsonb),

    'can_host', public.hub_course_admin() or public.ask_answer_role(p_course) is not null,
    'my_profile', (select jsonb_build_object('headline', e.headline, 'specialties', e.specialties, 'bio', e.bio, 'office_hours', e.office_hours)
                   from public.ask_expert_profiles e where e.user_id = uid and e.course_slug = p_course)
  ) into res;
  return res;
end;
$$;
revoke all on function public.ask_portal(text) from public, anon;
grant execute on function public.ask_portal(text) to authenticated;

-- =====================================================================================================================
-- 4. The Library: answers that were verified by a pharmacist or marked as the answer by the asker
-- =====================================================================================================================
create or replace function public.ask_library(
  p_course text, p_topic text default null, p_search text default null, p_limit int default 60, p_offset int default 0
)
returns table (
  question_id uuid, question text, topic text, answer_id uuid, answer text, author_name text, author_role text, author_detail text,
  is_verified boolean, is_accepted boolean, helpful_count int, reference_url text, answered_at timestamptz, total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare s text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.hub_is_viewer() or not public.ask__course_on(p_course) then return; end if;
  return query
  select q.id, q.body, q.topic, a.id, a.body, a.author_name, a.author_role, a.author_detail,
         a.is_verified, a.id = q.accepted_answer_id, a.helpful_count, a.reference_url, a.created_at, count(*) over ()
  from public.ask_answers a join public.ask_questions q on q.id = a.question_id
  where q.course_slug = p_course and not q.is_hidden and not a.is_hidden and a.author_role <> 'asker'
    and (a.is_verified or a.id = q.accepted_answer_id)
    and (p_topic is null or q.topic = p_topic)
    and (s is null or q.body ilike '%' || s || '%' or a.body ilike '%' || s || '%')
  order by a.helpful_count desc, a.created_at desc
  limit least(greatest(coalesce(p_limit, 60), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.ask_library(text, text, text, int, int) from public, anon;
grant execute on function public.ask_library(text, text, text, int, int) to authenticated;

commit;
