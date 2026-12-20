# Social Poster

A small, self-hosted replacement for Metricool: schedule and auto-publish Instagram (Reels, photos,
carousels, stories, collaborators, first comment), Facebook Page and LinkedIn (personal profile)
posts, see analytics, and find the best time to post. Runs free on Vercel Hobby + Supabase Free.

It's meant to be driven **from Claude**: the app exposes a remote MCP server at `/api/mcp/<key>`
(the URL is shown on the Accounts page). Add it in claude.ai as a custom connector and ask Claude to
schedule, list, edit or analyse posts. The web UI is there for connecting accounts and as a fallback.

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

## Setup

1. Run `supabase/setup.sql`, then `supabase/002_linkedin_and_settings.sql`, then `supabase/cron.sql`
   (with your app URL) in the Supabase SQL Editor.
2. Deploy to Vercel and connect the Supabase project to it (Supabase > Integrations > Vercel), which
   sets `SUPABASE_SERVICE_ROLE_KEY`/`SUPABASE_SECRET_KEY` automatically.
3. Open the app: the first visit asks you to choose the app password.
4. Accounts page: paste the Meta and LinkedIn developer app credentials, connect accounts, copy the
   Claude connector URL.

## Deploying (alternative: GitHub Actions)

Pushing to `main` deploys via GitHub Actions (`.github/workflows/deploy.yml`) with the Vercel CLI.

Repository **secrets**: `VERCEL_TOKEN`, `SUPABASE_SECRET_KEY`, `APP_PASSWORD`, `META_APP_SECRET`.
Public values (Supabase URL, publishable key, Meta App ID) are set in the workflow file itself.

See `docs/meta-setup.md` for creating the Meta app.

## Local development

```bash
cp .env.example .env.local   # fill in
npm install
npm run dev
```

## Security model

- The app never sees your social passwords or cookies: Meta and LinkedIn hand it limited OAuth tokens
  (publish + insights only). Revoke them any time in Facebook > Settings > Business integrations, or LinkedIn > Settings > Data privacy.
- Tokens and app secrets are encrypted in the database with AES-256-GCM; the key (`TOKEN_ENC_KEY`) lives only on Vercel.
- Sign-in needs the password **and** a TOTP code; 5 misses close the login for 15 minutes (doubling after that).
- **Locked mode** (default): without `UI_ENABLED=1` every page, the login and the connect routes return 404.
  Only `/api/mcp/<secret>` (the Claude connector) and `/api/cron/*` (run due work) answer.
  Turn the UI on in Vercel only while connecting accounts, then remove the variable and redeploy.
