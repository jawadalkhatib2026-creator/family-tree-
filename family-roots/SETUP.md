# Family Roots: setup (about 20 minutes, all free)

The site is static (GitHub Pages). Login codes and event emails need a small free backend:

- **Supabase** keeps the logins and the saved trees.
- **Brevo** sends the emails (300 a day free).
- **GitHub Actions** runs the daily event-email job.

Until you finish, `index.html` runs in demo mode: no login, data stays on the device.

## 1. Brevo (email sender)
1. Create a free account at brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender.** Use an email you own and click the verification link.
3. **SMTP & API → API Keys → Generate** a key. Save it: this is `BREVO_API_KEY`.
4. **SMTP & API → SMTP → Generate a new SMTP key.** Note the SMTP login and key (used in step 2.4).

## 2. Supabase (login and database)
1. Create a free project at supabase.com.
2. **SQL Editor → New query:** paste `setup.sql`, then Run.
3. **Authentication → Sign In / Providers → Email:** make sure Email is on.
4. **Authentication → Emails → SMTP Settings → Enable custom SMTP:**
   - Host `smtp-relay.brevo.com`, port `587`
   - Username and password are the Brevo SMTP login and key from step 1.4
   - Sender email is the one you verified in Brevo
5. **Authentication → Emails → Templates.** Edit both **Magic Link** and **Confirm signup**. Replace the body with:
   ```html
   <h2>Your Family Roots code</h2>
   <p>Enter this code to log in:</p>
   <h1 style="letter-spacing:6px">{{ .Token }}</h1>
   ```
   Both are needed: new people get "Confirm signup", returning people get "Magic Link".
6. **Project Settings → API:** copy the **Project URL** and the **anon public** key.

## 3. Put the keys in the site
Open `index.html` and fill in the top of the script:
```js
const CONFIG={SUPABASE_URL:"https://xxxx.supabase.co",SUPABASE_ANON_KEY:"eyJ..."};
```
The anon key is meant to be public. The database rules in `setup.sql` make each person see only their own trees.

## 4. GitHub
1. Create a public repository and upload everything in this folder. The hidden `.github/workflows/event-emails.yml` must keep its path. If the upload skips it, use **Add file → Create new file** and type that path.
2. **Settings → Pages:** deploy from branch `main`, folder `/ (root)`.
3. **Settings → Secrets and variables → Actions → New repository secret.** Add:
   - `SUPABASE_URL`: same URL as above
   - `SUPABASE_SERVICE_KEY`: Supabase **service_role** key (Project Settings → API). Never put it in index.html.
   - `BREVO_API_KEY`: from step 1.3
   - `SENDER_EMAIL`: the sender you verified in Brevo
   - `APP_URL`: your site address, e.g. `https://you.github.io/family-roots/`
4. **Actions → Event emails → Run workflow**, tick **Dry run** first. The log lists who would get an email. Untick it to send for real.

Emails then go out every day at 08:00 Amman time.

## How it behaves
- A login code arrives by email. Codes expire (Supabase default 1 hour; change it under Authentication → Providers → Email).
- Each login can have several trees (header → tree name button). Birthdays and events are per tree. Emails cover all of them.
- A birthday is emailed only if the person has a full birth date like `1990-05-21` and no death date.
- Events can also email up to 5 extra addresses. The job sends at most 10 recipients per account per day.

## Good to know
- GitHub pauses scheduled workflows in a public repo after 60 days without repo activity. Re-enable them in the Actions tab, or make any small commit.
- Free Supabase projects pause after a week with no use. Opening the site or the daily job counts as use.
- Before relying on it, log in once yourself and add a test event dated today.
