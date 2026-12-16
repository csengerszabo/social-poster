# Creating the Meta app (one time, about 15 minutes)

You need: the Facebook profile that is an admin of the NEXUS Facebook Page, and the Instagram
account switched to a **Business** or **Creator** account and linked to that Page
(Instagram app > Settings > Account type and tools / Accounts Center).

1. Go to <https://developers.facebook.com/apps> and click **Create app**.
2. Name it e.g. "NEXUS Poster". Use case: choose **Other**, then app type **Business**.
   (If you only see use cases, pick "Manage everything on your Page" and "Manage messaging &
   content on Instagram".)
3. In the app dashboard, add the product **Facebook Login for Business** (or "Facebook Login").
   Under its **Settings**, add this to *Valid OAuth Redirect URIs*:
   `https://YOUR-APP.vercel.app/api/meta/callback`
4. **App settings > Basic**: set *Privacy Policy URL* to `https://YOUR-APP.vercel.app/privacy`,
   pick a category, and save. Copy the **App ID** and **App secret**.
5. Leave the app in **Development** mode. You are its admin, so you can use every permission on your
   own Page and Instagram without App Review.
6. Put the App ID in `META_APP_ID` in `.github/workflows/deploy.yml` and the App secret in the GitHub secret
   `META_APP_SECRET`, then re-run the deploy.
7. In Social Poster, open **Accounts > Connect with Facebook**, select the NEXUS Page *and* the
   NEXUS Instagram account in the Meta window, and allow everything it asks for.

If the login window says a permission is invalid, your app type uses *Facebook Login for Business*
configurations: create a configuration (Facebook Login for Business > Configurations) with the
permissions listed in `src/lib/meta.ts` (`META_SCOPES`), and put its id in `META_LOGIN_CONFIG_ID` in the workflow file.
