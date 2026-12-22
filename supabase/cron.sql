-- Runs the publisher every minute. Replace APP_URL with your Vercel production URL, then run in the SQL Editor.
select cron.unschedule('social-poster-publish') where exists (select 1 from cron.job where jobname = 'social-poster-publish');
select cron.schedule(
  'social-poster-publish',
  '* * * * *',
  $$ select net.http_post(url := 'APP_URL/api/cron/publish', body := '{}'::jsonb, timeout_milliseconds := 300000) $$
);
