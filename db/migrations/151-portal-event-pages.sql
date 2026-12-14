-- 151: Event pages for the Unity Cup and the Winter Social.
--
-- Both events had their own event-day portal (unity-cup.html, winter-social.html). Every event's page
-- (event-album.html?event=<slug>: photos, Instagram posts and stories, and the article) hangs off its row in
-- site_events, so each of these needs a row. This adds one for each event that doesn't have one yet:
--   unity-cup      LACMS Unity Cup, 6 November 2026
--   winter-social  The LACMS Winter Social, 9 December 2026 (with the Winter Treasure Hunt the day before)
--
-- An event the committee already added (under any slug) is found by its name and left alone, so nothing is doubled up.
-- Once a row is there, the Events page card for that event opens its event page, which has a banner with the main
-- numbers from the day and a button into the full portal (js/event-portal-banner.js). Photos, Instagram and the
-- article are added on that page in the usual way.
--
-- created_at is set to the day of each event, so members don't get a "new event" notification for something that's
-- already happened.
--
-- Run once in Supabase: Dashboard -> SQL Editor -> New query, paste, Run. Needs 058 and 080. Safe to run again.

begin;

insert into public.site_events (slug, name, date_text, time_note, summary, tag, details, is_active, sort_order, starts_on, ends_on, venue, created_at)
select 'unity-cup', 'LACMS Unity Cup', '6 November 2026', null,
       'Our inter-society football tournament: eight societies, one trophy.',
       'Sport',
       'Eight student societies, one night of football and one trophy. Islamic Society were crowned champions, beating Black Student Network 4–2 in the final. Every result, the teams and the awards are on the Unity Cup portal.',
       true, 75, date '2026-11-06', null, null, timestamptz '2026-11-06 12:00+00'
where not exists (
  select 1 from public.site_events where slug = 'unity-cup' or name ~* 'unity[[:space:]]*cup'
);

insert into public.site_events (slug, name, date_text, time_note, summary, tag, details, is_active, sort_order, starts_on, ends_on, venue, created_at)
select 'winter-social', 'The LACMS Winter Social', '9 December 2026', '6.30pm – 9.30pm · LMS0008',
       'The final event of semester one: sip & paint, games, prizes and movie night, with the Winter Treasure Hunt the day before.',
       'Social',
       'Three days to close semester one. The Winter Treasure Hunt took everyone across campus on Tuesday 8 December, and the Winter Social on Wednesday 9 December brought sip & paint, musical chairs, karaoke, charades, a FIFA tournament and movie night. Every winner from the week is on the Winter Social portal.',
       true, 85, date '2026-12-09', null, 'LMS0008, Ross Lucas Medical Sciences Building', timestamptz '2026-12-09 12:00+00'
where not exists (
  select 1 from public.site_events where slug = 'winter-social' or name ~* 'winter[[:space:]]*social'
);

commit;

-- Check: both events should be listed.
select slug, name, starts_on, is_active from public.site_events
where slug in ('unity-cup', 'winter-social') or name ~* 'unity[[:space:]]*cup|winter[[:space:]]*social'
order by starts_on;
