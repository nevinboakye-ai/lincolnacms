-- Winter Social: two small changes after the committee test.
--   1. The treasure hunt now starts at midday on Tuesday 8 December, not 9am.
--   2. Best Festive Fit is no longer one of the games on the night.
-- Safe to run more than once.

alter table public.ws_settings alter column hunt_opens_at set default '2026-12-08 12:00:00 Europe/London';
update public.ws_settings set hunt_opens_at = '2026-12-08 12:00:00 Europe/London', updated_at = now() where id = 1;

-- Its votes and nominees go with it (on delete cascade); none exist before the night.
delete from public.ws_games where key = 'festive_fit';
