# Trip Tracker

A planner for study-abroad trips: a globe of everywhere you've been, a calendar, trips and groups,
bookings, budgets in any currency, and purchases.

It runs in two modes, chosen automatically:

- **This browser only** (default). No accounts. Each person's trips are saved in their own browser.
- **With accounts** (Supabase). People sign in, and their trips follow them to any device.

---

## 1. Try it on your computer

1. Install Node.js (nodejs.org, the LTS version).
2. In this folder run `npm install`, then `npm run dev`.
3. Open the address it prints (usually http://localhost:5173).

## 2. Put it online with no accounts (one website needed)

1. Run `npm install`, then `npm run build`. This creates a `dist` folder.
2. Upload the `dist` folder to a free host. The simplest is Netlify Drop (app.netlify.com/drop):
   drag the folder onto the page, then create a free account to keep the site.
   GitHub Pages, Vercel and Cloudflare Pages also work.
3. Send people the link.

Everyone who opens it gets their own empty planner. Nobody can see anyone else's trips, because
nothing is sent to a server. The trade-off: data lives in one browser on one device, and clearing
browser data erases it.

## 3. Add accounts so trips sync across devices (Supabase)

You need a free Supabase project (supabase.com), plus a way to sign people in (step 3b).

### 3a. Set up the database
1. Create a project at supabase.com.
2. SQL Editor > New query: paste the contents of `supabase/schema.sql` and press Run.
   This creates one row per user and turns on row-level security, so people can only read and
   write their own row. This is what keeps everyone's data separate.
3. Project Settings > API: copy the Project URL and the anon / publishable key.
4. Copy `.env.example` to `.env` and paste them in:
   ```
   VITE_SUPABASE_URL=https://yourproject.supabase.co
   VITE_SUPABASE_ANON_KEY=your-key
   ```
   The anon key is designed to be public. Never put the "service role" key in this app.
5. Authentication > URL Configuration: set the Site URL to your website's address, and add
   `http://localhost:5173` as an extra redirect URL for testing.

### 3b. Choose how people sign in

**Option 1: Sign in with Google (the fewest extra websites).**
1. In Supabase: Authentication > Providers > Google. It shows a redirect URL to copy.
2. In Google Cloud Console (console.cloud.google.com), using your normal Google account:
   create a project, set up the OAuth consent screen, and create an "OAuth client ID" of type
   Web application. Paste Supabase's redirect URL as an authorized redirect URI.
3. Copy the client ID and secret back into Supabase's Google provider and enable it.
4. In `.env`, set `VITE_ENABLE_GOOGLE=true` (and `VITE_ENABLE_EMAIL=false` if you want only Google).

**Option 2: Email sign-in link and code.**
Supabase's built-in email sender only delivers to members of your own Supabase team and is
limited to 2 emails per hour for the whole project. That works for testing with yourself, but
not for other people. To email anyone you must connect an email service under
Authentication > Emails > SMTP Settings (for example Resend, Brevo or Postmark). Most of these
require a domain name you own before they'll send to other people.
To let people type a code instead of clicking a link (this avoids phone email-app browsers), edit
Authentication > Emails > Magic link and add `Your code: {{ .Token }}` to the template.

Tip: if the site is only for you and a few friends, turn off "Allow new users to sign up" in
Authentication settings after everyone has signed in once.

### 3c. Deploy with the keys
The keys are baked into the site when it is built:
- **Build on your computer** (with `.env` filled in): run `npm run build` and upload `dist`.
- **Or let a host build it:** put this folder on GitHub, connect the repo to Vercel or Netlify,
  and add the same variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and the
  `VITE_ENABLE_...` options) in the host's Environment Variables settings.

### First sign-in
If someone used the browser-only version first, Settings > Account shows
"Import trips from this browser" so they can move their trips into their account.

---

## What each outside service is used for

| Service | Needed for |
| --- | --- |
| A web host (Netlify, Vercel, GitHub Pages) | Serving the site. Required for any online version. |
| Supabase | Accounts and cloud storage. Only for sync across devices. |
| Google Cloud Console | Only if you choose "Sign in with Google". |
| An email service and a domain | Only if you choose email sign-in for people outside your team. |
| OpenStreetMap and a public exchange-rate service | Place search and currency conversion. Used directly from each visitor's browser, no sign-up on your side. Heavy use of the free OpenStreetMap search is discouraged by its policy. |
