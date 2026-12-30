-- 155: The home page carousel of chosen News / Instagram posts (index.html, js/home-posts.js).
--
-- What this adds
--   * news_posts.home_rank - where a post sits in the home page carousel: 1 is the first slide, 2 the second and so on.
--     Empty means the post is not on the home page. Only posts anyone can see (switched on, posted date arrived) show,
--     so hiding or scheduling a post on the News page also takes it off the home page.
--   * news_set_home_posts(ids) - saves the whole carousel in one go, in the order given (up to 10 posts). Used by the
--     "Choose posts" button on the home page. Only people who can manage the News feed (Hub Access "News feed: post
--     and edit", migration 147) can call it.
--   * The Founders video post becomes the first slide, so the home page looks the same until someone adds more.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run.
-- Needs 147 (news feed). Safe to run again: it never changes a carousel someone has already chosen.

begin;

alter table public.news_posts add column if not exists home_rank smallint;

alter table public.news_posts drop constraint if exists news_posts_home_rank_check;
alter table public.news_posts add constraint news_posts_home_rank_check check (home_rank is null or home_rank between 1 and 10);

comment on column public.news_posts.home_rank is 'Place in the home page carousel (1 = first slide). Null = not on the home page. Set with news_set_home_posts().';

create index if not exists news_posts_home_idx on public.news_posts (home_rank) where home_rank is not null;

create or replace function public.news_set_home_posts(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ids uuid[] := coalesce(p_ids, '{}');
begin
  if not public.news_can_manage() then
    raise exception 'Only the committee can choose the home page posts.' using errcode = '42501';
  end if;
  if cardinality(ids) > 10 then
    raise exception 'The home page carousel holds up to 10 posts.' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(ids) x) <> cardinality(ids) then
    raise exception 'A post can only be in the carousel once.' using errcode = '22023';
  end if;

  update public.news_posts set home_rank = null
   where home_rank is not null and not (id = any (ids));

  update public.news_posts p set home_rank = x.ord
    from unnest(ids) with ordinality as x(id, ord)
   where p.id = x.id and p.home_rank is distinct from x.ord::smallint;
end;
$$;
revoke all on function public.news_set_home_posts(uuid[]) from public, anon;
grant execute on function public.news_set_home_posts(uuid[]) to authenticated;

-- Start the carousel with The Founders video (the post the home page showed before), if nothing has been chosen yet.
update public.news_posts set home_rank = 1
 where not exists (select 1 from public.news_posts where home_rank is not null)
   and id = coalesce(
     (select id from public.news_posts where id = '23ed75a6-e7d7-4235-9f81-b23b13043bca'),
     (select p.id from public.news_posts p
       where p.is_active and p.body ilike '%the founders%'
         and exists (select 1 from public.news_media m where m.post_id = p.id and m.kind = 'video')
       order by p.published_at desc limit 1));

commit;
