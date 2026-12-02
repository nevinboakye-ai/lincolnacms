-- 137: New course line-up for the Members Hub, Psychology as a course, and likes + comments on the hub's
--      News & updates feed.
--
-- Needs: 136-course-spaces-and-ask-the-pharma.sql (hub_courses, hub_is_viewer, hub_course_admin) and
--        008-announcements-feed.sql (announcements). Safe to run more than once.
--
-- Courses after this runs:
--   BMBS Medicine · MPharm & BSc PharmSci · BSc Biomed Stream · BSc Nursing & Midwifery (merged) ·
--   BSc Psychology (replaces Dental Hygiene and Therapy) · BSc Diagnostic Radiography ·
--   Other healthcare courses (Occupational Therapy and anything else, shown in its own section)

begin;

-- =====================================================================================================================
-- 1. Course line-up
-- =====================================================================================================================

alter table public.hub_courses add column if not exists section text not null default 'main';
alter table public.hub_courses drop constraint if exists hub_courses_section_check;
alter table public.hub_courses add constraint hub_courses_section_check check (section in ('main', 'other'));
comment on column public.hub_courses.section is 'main = one of LACMS''s focal courses (big tiles); other = shown under "Other healthcare courses".';

update public.hub_courses set name = 'BMBS Medicine',
  tagline = 'BMBS at Lincoln: Sankofa Circles, resources and your course team.'
  where slug = 'medicine';

update public.hub_courses set name = 'MPharm & BSc PharmSci',
  member_courses = array['Pharmacy', 'MPharm', 'Pharmaceutical Science', 'Pharmaceutical Sciences', 'PharmSci']
  where slug = 'pharmacy';

update public.hub_courses set name = 'BSc Biomed Stream', short_name = 'Biomed',
  tagline = 'Lab skills, modules and next steps for the Biomed Stream.'
  where slug = 'biomedical-science';

-- Nursing and Midwifery become one space. Leads and reps move across first.
update public.hub_courses set name = 'BSc Nursing & Midwifery', short_name = 'Nursing & Midwifery',
  icon = 'nursing', member_courses = array['Nursing', 'Midwifery'], resource_courses = array['Nursing', 'Midwifery'],
  tagline = 'Placements, revision and support from nurses and midwives who have been there.'
  where slug = 'nursing';
update public.hub_course_people set course_slug = 'nursing' where course_slug = 'midwifery';
delete from public.hub_courses where slug = 'midwifery';

-- Dental Hygiene and Therapy is replaced by Psychology (same slot, so its leads/reps would carry over).
update public.hub_courses set slug = 'psychology'
  where slug = 'dental' and not exists (select 1 from public.hub_courses where slug = 'psychology');
delete from public.hub_courses where slug = 'dental';
insert into public.hub_courses (slug, name, short_name, tagline, accent, icon, member_courses, resource_courses, sort_order)
values ('psychology', 'BSc Psychology', 'Psychology', 'Modules, research skills and your psychology community.', 'purple', 'psychology',
        array['Psychology'], array['Psychology'], 50)
on conflict (slug) do nothing;
update public.hub_courses set name = 'BSc Psychology', short_name = 'Psychology', icon = 'psychology', accent = 'purple',
  member_courses = array['Psychology'], resource_courses = array['Psychology'],
  tagline = 'Modules, research skills and your psychology community.', sort_order = 50
  where slug = 'psychology';

update public.hub_courses set name = 'BSc Diagnostic Radiography', sort_order = 60 where slug = 'radiography';

-- Occupational Therapy moves into a catch-all "Other healthcare courses" space.
update public.hub_courses set slug = 'other-healthcare'
  where slug = 'occupational-therapy' and not exists (select 1 from public.hub_courses where slug = 'other-healthcare');
delete from public.hub_courses where slug = 'occupational-therapy';
insert into public.hub_courses (slug, name, short_name, tagline, accent, icon, member_courses, resource_courses, sort_order, section)
values ('other-healthcare', 'Other healthcare courses', 'Other courses', 'Occupational Therapy and every other healthcare course.', 'blue', 'other',
        array['Occupational Therapy', 'Other'], array['Occupational Therapy'], 90, 'other')
on conflict (slug) do nothing;
update public.hub_courses set name = 'Other healthcare courses', short_name = 'Other courses', icon = 'other', accent = 'blue',
  member_courses = array['Occupational Therapy', 'Other'], resource_courses = array['Occupational Therapy'],
  tagline = 'Occupational Therapy and every other healthcare course.', sort_order = 90, section = 'other'
  where slug = 'other-healthcare';

-- Psychology as a course for sign-up requests and resources. Dental stays allowed so older rows are untouched.
do $$
begin
  if to_regclass('public.account_requests') is not null then
    alter table public.account_requests drop constraint if exists account_requests_course_check;
    alter table public.account_requests add constraint account_requests_course_check check (course in (
      'Medicine', 'Pharmacy', 'Psychology', 'Diagnostic Radiography', 'Nursing', 'Midwifery', 'Biomedical Science',
      'Occupational Therapy', 'Dental Hygiene and Therapy'
    )) not valid;
  end if;
  if to_regclass('public.resources') is not null then
    alter table public.resources drop constraint if exists resources_courses_valid;
    alter table public.resources add constraint resources_courses_valid check (
      cardinality(courses) between 1 and 10
      and courses <@ array[
        'Medicine', 'Pharmacy', 'Psychology', 'Diagnostic Radiography', 'Nursing', 'Midwifery', 'Biomedical Science',
        'Occupational Therapy', 'Dental Hygiene and Therapy', 'General'
      ]::text[]
    ) not valid;
  end if;
end $$;

-- =====================================================================================================================
-- 2. News & updates: likes and comments
-- =====================================================================================================================

create table if not exists public.announcement_likes (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create table if not exists public.announcement_comments (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  body text not null check (char_length(btrim(body)) between 1 and 600),
  created_at timestamptz not null default now()
);
create index if not exists announcement_comments_post_idx on public.announcement_comments (announcement_id, created_at);

-- Read and written only through the functions below.
alter table public.announcement_likes enable row level security;
alter table public.announcement_comments enable row level security;
revoke all on public.announcement_likes from anon, authenticated;
revoke all on public.announcement_comments from anon, authenticated;

-- Name and badge for whoever wrote a comment.
create or replace function public.hf__who(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare r jsonb;
begin
  select jsonb_build_object('name', m.full_name,
           'badge', case when m.member_type in ('executive_committee', 'supporting_committee') then 'Committee' else null end)
    into r from public.members m where m.id = p_user;
  if r is not null then return r; end if;
  begin
    select jsonb_build_object('name', np.full_name, 'badge', 'Professional', 'photo_url', np.photo_url)
      into r from public.network_professionals np where np.user_id = p_user limit 1;
  exception when undefined_table or undefined_column then r := null;
  end;
  return coalesce(r, jsonb_build_object('name', 'Member'));
end;
$$;
revoke all on function public.hf__who(uuid) from public, anon, authenticated;

create or replace function public.hf__comment_json(c public.announcement_comments)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.hf__who(c.user_id) || jsonb_build_object(
    'id', c.id, 'post_id', c.announcement_id, 'body', c.body, 'created_at', c.created_at,
    'mine', c.user_id = auth.uid(), 'can_delete', c.user_id = auth.uid() or public.hub_course_admin());
$$;
revoke all on function public.hf__comment_json(public.announcement_comments) from public, anon, authenticated;

-- The feed, newest first with pinned posts on top. p_before pages through older (unpinned) posts.
create or replace function public.hub_feed(p_limit int default 8, p_before timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare out jsonb; admin boolean := public.hub_course_admin();
begin
  if not public.hub_is_viewer() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x.j order by x.pinned desc, x.published_at desc), '[]'::jsonb) into out from (
    select a.pinned, a.published_at, jsonb_build_object(
      'id', a.id, 'title', a.title, 'body', a.body, 'category', a.category, 'pinned', a.pinned,
      'published_at', a.published_at, 'posted_by', a.posted_by, 'scheduled', a.published_at > now(),
      'like_count', (select count(*) from public.announcement_likes l where l.announcement_id = a.id),
      'liked', exists (select 1 from public.announcement_likes l where l.announcement_id = a.id and l.user_id = auth.uid()),
      'comment_count', (select count(*) from public.announcement_comments c where c.announcement_id = a.id),
      'comments', coalesce((select jsonb_agg(public.hf__comment_json(c) order by c.created_at)
                            from (select * from public.announcement_comments c2 where c2.announcement_id = a.id
                                  order by c2.created_at desc limit 2) c), '[]'::jsonb)
    ) as j
    from public.announcements a
    where a.is_active and (a.published_at <= now() or admin)
      and (p_before is null or (not a.pinned and a.published_at < p_before))
    order by (case when p_before is null then a.pinned else false end) desc, a.published_at desc
    limit greatest(1, least(coalesce(p_limit, 8), 30))
  ) x;
  return out;
end;
$$;
revoke all on function public.hub_feed(int, timestamptz) from public, anon;
grant execute on function public.hub_feed(int, timestamptz) to authenticated;

create or replace function public.hub_feed_comments(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.hub_is_viewer() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.hf__comment_json(c) order by c.created_at)
                   from public.announcement_comments c where c.announcement_id = p_post), '[]'::jsonb);
end;
$$;
revoke all on function public.hub_feed_comments(uuid) from public, anon;
grant execute on function public.hub_feed_comments(uuid) to authenticated;

create or replace function public.hub_feed_like(p_post uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare now_liked boolean;
begin
  if not public.hub_is_viewer() then raise exception 'Sign in as a member to like posts.' using errcode = '42501'; end if;
  if not exists (select 1 from public.announcements a where a.id = p_post and a.is_active) then raise exception 'That post has been removed.'; end if;
  delete from public.announcement_likes where announcement_id = p_post and user_id = auth.uid();
  if found then now_liked := false;
  else insert into public.announcement_likes (announcement_id, user_id) values (p_post, auth.uid()); now_liked := true;
  end if;
  return jsonb_build_object('liked', now_liked,
    'like_count', (select count(*) from public.announcement_likes where announcement_id = p_post));
end;
$$;
revoke all on function public.hub_feed_like(uuid) from public, anon;
grant execute on function public.hub_feed_like(uuid) to authenticated;

create or replace function public.hub_feed_comment(p_post uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare b text := btrim(coalesce(p_body, '')); c public.announcement_comments;
begin
  if not public.hub_is_viewer() then raise exception 'Sign in as a member to comment.' using errcode = '42501'; end if;
  if char_length(b) < 1 then raise exception 'Write something first.'; end if;
  if char_length(b) > 600 then raise exception 'Keep comments under 600 characters.'; end if;
  if not exists (select 1 from public.announcements a where a.id = p_post and a.is_active) then raise exception 'That post has been removed.'; end if;
  if (select count(*) from public.announcement_comments where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'Slow down a little and try again in a minute.';
  end if;
  insert into public.announcement_comments (announcement_id, user_id, body) values (p_post, auth.uid(), b) returning * into c;
  return public.hf__comment_json(c);
end;
$$;
revoke all on function public.hub_feed_comment(uuid, text) from public, anon;
grant execute on function public.hub_feed_comment(uuid, text) to authenticated;

create or replace function public.hub_feed_delete_comment(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  delete from public.announcement_comments c
  where c.id = p_id and (c.user_id = auth.uid() or public.hub_course_admin());
  if not found then raise exception 'Not allowed.' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.hub_feed_delete_comment(uuid) from public, anon;
grant execute on function public.hub_feed_delete_comment(uuid) to authenticated;

-- Committee: post, pin and remove updates straight from the hub.
create or replace function public.hub_feed_post(p_title text, p_body text, p_category text default 'announcement', p_pinned boolean default false)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare b text := btrim(coalesce(p_body, '')); t text := btrim(coalesce(p_title, '')); who text; new_id uuid;
begin
  if not public.hub_course_admin() then raise exception 'Only the committee can post updates.' using errcode = '42501'; end if;
  if char_length(b) < 2 then raise exception 'Write the update first.'; end if;
  if char_length(b) > 2000 then raise exception 'Keep updates under 2000 characters.'; end if;
  if char_length(t) > 120 then raise exception 'Keep the headline under 120 characters.'; end if;
  if coalesce(p_category, '') not in ('announcement', 'news', 'update', 'urgent') then p_category := 'announcement'; end if;
  select nullif(concat_ws(', ', m.full_name, nullif(m.committee_role, '')), '') into who from public.members m where m.id = auth.uid();
  insert into public.announcements (title, body, category, pinned, posted_by)
  values (t, b, p_category, coalesce(p_pinned, false), who) returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.hub_feed_post(text, text, text, boolean) from public, anon;
grant execute on function public.hub_feed_post(text, text, text, boolean) to authenticated;

create or replace function public.hub_feed_manage(p_post uuid, p_action text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.hub_course_admin() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_action = 'pin' then update public.announcements set pinned = true where id = p_post;
  elsif p_action = 'unpin' then update public.announcements set pinned = false where id = p_post;
  elsif p_action = 'remove' then update public.announcements set is_active = false where id = p_post;
  else raise exception 'Unknown action.';
  end if;
end;
$$;
revoke all on function public.hub_feed_manage(uuid, text) from public, anon;
grant execute on function public.hub_feed_manage(uuid, text) to authenticated;

commit;
