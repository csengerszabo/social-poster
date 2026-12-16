# Social Poster

A small, self-hosted replacement for Metricool for one brand: schedule and auto-publish Instagram
(Reels, photos, carousels, stories, collaborators, first comment) and Facebook Page posts, see
analytics, and find the best time to post. Runs free on Vercel Hobby + Supabase Free.

TikTok is not automated: TikTok's API only allows public posting for audited public apps, so use
TikTok Studio's own scheduler.

## How it works

- **Next.js app on Vercel**, behind a single password (`APP_PASSWORD`).
- **Supabase** stores accounts, posts and stats (`supabase/setup.sql`) and the media files (public
  `media` bucket, so Meta can download them at publish time). Files are deleted after publishing.
- **Publishing:** Supabase `pg_cron` calls `/api/cron/publish` every minute (`supabase/cron.sql`).
  Instagram videos are processed asynchronously: one run creates the media container, a later run
  publishes it once Meta reports `FINISHED`. Failed transient errors retry up to 3 times.
- **Analytics:** a daily Vercel cron (`vercel.json`) calls `/api/cron/sync`, which pulls follower
  counts, reach, views, per-post stats and Instagram's "online followers" into Supabase.
- **Best time to post:** a weekday × hour heatmap of when followers are online, plus average
  interactions by the hour your posts went out. The composer suggests the top hours for the chosen day.
- **Meta access:** your own Meta developer app in Development mode. Because you are the app's admin
  and only use your own Page/Instagram, no App Review is needed. Page tokens from a long-lived user
  token don't expire; reconnect on the Accounts page if Meta ever revokes access.

## Deploying

Pushing to `main` deploys via GitHub Actions (`.github/workflows/deploy.yml`) with the Vercel CLI.

Repository **secrets**: `VERCEL_TOKEN`, `SUPABASE_SECRET_KEY`, `APP_PASSWORD`, `SESSION_SECRET`,
`CRON_SECRET`, `META_APP_SECRET`.
Repository **variables**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `META_APP_ID`,
optionally `META_LOGIN_CONFIG_ID`.

See `docs/meta-setup.md` for creating the Meta app.

## Local development

```bash
cp .env.example .env.local   # fill in
npm install
npm run dev
```
