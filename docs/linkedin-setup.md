# Creating the LinkedIn app (one time)

1. Go to <https://www.linkedin.com/developers/apps/new>. LinkedIn requires a Company Page to own the
   app: pick NEXUS or Ryzane. Upload any logo and accept the terms.
2. **Products** tab: request **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**.
   Both are approved instantly.
3. **Auth** tab: under *Authorized redirect URLs* add `https://YOUR-APP.vercel.app/api/linkedin/callback`.
   Copy the **Client ID** and **Primary Client Secret**.
4. Paste both on the app's Accounts page and click **Connect LinkedIn**.

LinkedIn member tokens last 60 days and can't be refreshed by self-serve apps, so reconnect LinkedIn
every ~2 months (the Accounts page shows the expiry date). Posting to Company Pages needs LinkedIn's
Community Management API, which requires a separate application and review.
