# OD ADS website and admin CRM

The public OD ADS website and the private admin CRM run from the same Express server. Open the site through the server, not by double-clicking `index.html`; the server stores inquiries in PostgreSQL and serves the protected admin pages.

## Open the website and CRM

1. Open PowerShell in this project folder.
2. Make sure PostgreSQL is running and the project `.env` file has the correct local database URL and admin credentials.
3. Start the server:

   ```powershell
   npm start
   ```

4. Open these addresses in a browser:

   - Public website: <http://localhost:3000>
   - Admin sign-in: <http://localhost:3000/admin/login>
   - Admin dashboard: <http://localhost:3000/admin/dashboard> (sign-in required)

Leave the PowerShell window open while using the site. Press **Ctrl+C** in that window to stop the server. For development with automatic restart, use `npm run dev`.

Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from your local `.env` file. Do not share that file or paste its secrets into chat. If you need to reset the bootstrap admin password, change `ADMIN_PASSWORD` in `.env` and run `npm run create-admin`; this command intentionally resets or reactivates the configured bootstrap admin account.

### Closed admin signup

Admin signup is never public. When `admin_users` is empty, open `/admin/setup` to create the first administrator; the endpoint is transaction-locked and becomes unavailable after the first account exists. After setup, only an active administrator can create an invite from `/admin/users`. Each invite stores only a SHA-256 token hash, expires after 48 hours, can be revoked or resent, and displays its raw link only once. Invite signup is available at `/admin/signup?token=...`, requires the invited email, and logs the new user in immediately. Setup and signup passwords must be at least 10 characters and contain both a letter and a number; common short passwords are rejected. `npm run create-admin` remains available as a local bootstrap alternative.

## Local setup

Requirements: Node.js 18 or newer (Node 20+ recommended), npm, and PostgreSQL 14 or newer.

1. Create a PostgreSQL database named `odads_db` if you do not already have one. For example, with `psql`:

   ```powershell
   psql -U postgres -c "CREATE DATABASE odads_db;"
   ```

   If PostgreSQL uses a different username or host, adjust the command and `DATABASE_URL`.

2. If this project does not already have a `.env`, copy the example:

   ```powershell
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

3. Edit `.env` and set:
   - `DATABASE_URL` to the PostgreSQL connection for `odads_db`.
   - `JWT_SECRET` to a new random secret of at least 32 characters. Production rejects the example/default secret.
   - `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of at least 12 characters.
   - Optional Gmail settings if you want inquiry email notifications.

   Treat `.env` as private. It is ignored by git and must not be uploaded or committed.

4. Install dependencies and apply the database schema:

   ```powershell
   npm install
   npm run migrate
   ```

   The migration is safe to run again. It creates the tables and indexes; it does not create an admin login automatically.

5. Create or reset the bootstrap admin account and start the app:

   ```powershell
   npm run create-admin
   npm start
   ```

## Environment variables

Copy the plain `KEY=value` entries from `.env.example` into `.env` and replace the example database credentials, JWT secret, and admin password.

- `DATABASE_URL`: PostgreSQL connection string ending in `/odads_db`.
- `PORT`: web server port; defaults to `3000`.
- `NODE_ENV`: use `development` locally and `production` when deployed.
- `TRUST_PROXY`: `0` for direct local access; configure the trusted proxy hop count or address list when deployed behind a reverse proxy.
- `JWT_SECRET`: private signing secret, at least 32 characters for production.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: values used by `npm run create-admin`.
- `BUSINESS_PHONE`, `WHATSAPP_NUMBER`: OD ADS contact information displayed in the CRM and email.
- `MAIL_USER`, `MAIL_APP_PASSWORD`, `MAIL_TO`: optional Gmail SMTP notification settings.
- `APP_URL`: public base URL used in inquiry email links; set this to the HTTPS site URL in production.
- `DATABASE_SSL=1`: enable PostgreSQL TLS with certificate verification when the hosting provider requires it.

If you change database or admin credentials, update the local `.env` directly. Do not post passwords in the terminal output, screenshots, or chat.

## Gmail inquiry notifications

Notifications are optional; inquiry data is committed to PostgreSQL first and never depends on successful email delivery.

1. Sign in to the Google account used for OD ADS email.
2. Enable Google 2-Step Verification.
3. In Google Account security settings, create an **App Password** for this application.
4. Put the generated app password in `MAIL_APP_PASSWORD` in `.env`; set `MAIL_USER` to the Gmail account and `MAIL_TO` to the inbox that should receive leads.
5. Restart the server. If the mail password is empty, the app skips email. If Gmail is unavailable, the inquiry remains saved.

Do not use the normal Gmail account password as `MAIL_APP_PASSWORD`.

## How the website and CRM work

- Express serves the existing public `index.html`, `styles.css`, `app.js`, `assets/`, and the two public integration scripts from explicit paths. The original public design and `app.js` are not modified by the CRM.
- `public/inquiry-client.js` intercepts the existing inquiry form in the capture phase so the older `app.js` submit handler cannot send it a second time. It uses the existing toast element and its `.visible` class, posts JSON, and opens an email-app fallback if the server is unavailable.
- A showcase booking is saved in the current browser session and marks the following inquiry as `showcase_booking`.
- `public/analytics-client.js` records allowlisted events only when Do Not Track is not enabled. It sends a page path, event name, and referrer; it does not send form contents or personal data.
- Admin pages are served only after authentication (except `/admin/login`). Admin mutations use the `X-Requested-With: XMLHttpRequest` request header. The API also checks the user's active state and role on each request.
- Staff can view and update inquiries, log events, and manage campaigns. Only admins can manage users and download inquiry or analytics CSV files.
- The CRM displays times and dates in the browser's India locale. Analytics summaries are all-time unless the endpoint says “last 30 days”; website traffic and the daily inquiry chart cover the last 30 days.

## Main API routes

Public:

- `POST /api/inquiry` (also `POST /api/leads`): validate, de-duplicate, and save a customer inquiry.
- `POST /api/showcase-submission`: save a showcase booking.
- `POST /api/analytics/event`: record an allowlisted, privacy-minimized website event.

Admin authentication and team:

- `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me`.
- `GET /admin/setup`, `POST /api/admin/setup` for one-time first-admin setup.
- `GET /admin/signup?token=...`, `GET /api/admin/invite-preview`, `POST /api/admin/signup` for one-time invite signup.
- `GET /api/admin/users`, `POST /api/admin/users`, `PATCH /api/admin/users/:id` (admin only).
- `GET|POST /api/admin/invites`, `POST /api/admin/invites/:id/resend`, `DELETE /api/admin/invites/:id` (admin only).
- `GET /api/admin/assignees`: list active team members for assignment.

Inquiries and follow-ups:

- `GET /api/admin/inquiries`: filters include `status`, `source`, `q`, `from`, `to`, `page`, `limit`, `sort`, and `direction`.
- `GET /api/admin/inquiries/export`: formula-safe CSV (admin only).
- `GET /api/admin/inquiries/:id`, `PATCH /api/admin/inquiries/:id`.
- `POST /api/admin/inquiries/:id/events`, `GET /api/admin/followups`.

Campaigns and analytics:

- `GET|POST /api/admin/campaign-leads`, `GET|PATCH /api/admin/campaign-leads/:id`.
- `POST /api/admin/campaign-leads/:id/events`.
- `GET /api/admin/analytics/summary`, `/timeseries`, `/services`, `/sources`, `/campaigns`, `/locations`, and `/site`.
- `GET /api/admin/analytics/export`: aggregate CSV (admin only).

Admin API responses use JSON errors shaped as `{ "ok": false, "error": "..." }`. Admin cookies are HTTP-only, same-site strict, and eight hours long; production cookies require HTTPS.

## Deployment and backups

- Deploy the project files, `admin/`, `public/`, `assets/`, and the database schema together. Configure secrets in the hosting provider's secret manager, not in source control.
- Use HTTPS, a valid long random `JWT_SECRET`, strong database credentials, and a reverse proxy configured to forward the original client address. Set `TRUST_PROXY` only to the actual trusted proxy hop count or address list.
- Keep PostgreSQL private to the application, apply database security updates, and schedule encrypted backups. A typical backup command is:

  ```powershell
  pg_dump --format=custom --file=odads-backup.dump --dbname="postgresql://USER:PASSWORD@HOST:5432/odads_db"
  ```

- Test restoring backups. Restrict access to backup files and never commit them.
- Rotate any database or admin credentials that have been shared outside the private environment.

## Checks and manual test checklist

Run `npm run check` for JavaScript syntax checks. A running PostgreSQL database is required for end-to-end testing.

- [ ] Public homepage loads at `/`; CSS, scripts, images, and showcase assets load.
- [ ] Submit a valid inquiry with email notifications enabled; verify the inquiry and timeline event in the CRM.
- [ ] Submit with email disabled; verify the inquiry still appears in the CRM.
- [ ] Submit the same email twice within ten minutes; verify only one inquiry is created.
- [ ] Fill the hidden honeypot or submit too quickly; verify no inquiry is stored.
- [ ] Exceed the inquiry rate limit; verify the friendly rate-limit response.
- [ ] Stop the backend and submit the public form; verify the mailto fallback opens.
- [ ] Book a showcase ad and then send the contact form; verify the inquiry source is `showcase_booking`.
- [ ] Sign in at `/admin/login`; verify invalid credentials receive a generic error.
- [ ] Verify staff can manage inquiries and campaigns but cannot open team-user management or export CSV.
- [ ] Change inquiry status, assign a team member, add a note, and log a call or WhatsApp event; verify the timeline and last-activity time update.
- [ ] Verify follow-ups become attention/urgent after more than one/two days without activity.
- [ ] Convert an inquiry to a campaign; verify duplicate conversion is rejected and the inquiry is marked won only when selected.
- [ ] Add campaign events, edit campaign details, and verify campaign analytics.
- [ ] As an admin, export inquiry and analytics CSV; verify spreadsheet-formula values are escaped.
- [ ] Verify analytics charts and site activity; confirm no analytics are sent when Do Not Track is enabled.

## Credentials safety

Credentials pasted into a chat or otherwise shared should be considered exposed. Rotate the database password, admin password, and any JWT signing secret before deploying or sharing access.
