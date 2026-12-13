# Acacia Safaris API

NestJS + Prisma + Neon (Postgres). Runs on http://localhost:4000/api

## Run it

```bash
cd backend
npm install            # also runs "prisma generate"
npm run start:dev      # starts the API and restarts on every save
```

**API docs (Swagger):** http://localhost:4000/api/docs. Every route, with what to send and a "Try it out" button. Only on your computer: online (`NODE_ENV=production`) they are off, unless `ENABLE_API_DOCS=true` is set on purpose.
For routes with a lock: call `POST /api/auth/login`, copy the `token`, click **Authorize** and paste it.

`.env` holds the Neon connection, the storage keys and `JWT_SECRET` (copy `.env.example` on a new machine).

The website (Next.js, in the folder above) reads `NEXT_PUBLIC_API_URL` from its `.env.local`
(default `http://localhost:4000/api`).

## Admin login

Admins are **workers with "Admin access"** (their second role). They log in at `/admin/login`
with their company email and password.

Every worker has two emails:
- **Company email** (the login): made by the server from the first name, e.g. "Jean Bosco Habimana"
  → `jean@acaciasafarisrwanda.com` (a second Jean gets `jean2@`). It changes when the first name changes.
- **Personal email**: their own address. "Forgot password?" on the login page emails a 6 digit
  code there (needs the SMTP settings from "Quotation emails"). The code works for 15 minutes and
  5 tries; then they choose a new password and every other device is logged out.

There is one **main admin**. They cannot be deleted, always keep admin access, and are the only
one who can give or remove admin access (and set other admins' passwords). To create them, fill
these in `.env`, then run the command:

```
OWNER_NAME="Your Name"
OWNER_EMAIL="you@example.com"
OWNER_PASSWORD="at least 8 characters"
OWNER_PHONE="+250 7xx xxx xxx"
```

```bash
npm run admin:main
```

Run it again after changing `OWNER_PASSWORD` to reset the password. Putting another email there
makes that person the main admin instead. Other admins can still add and edit regular workers.

## Image uploads (Neon Storage)

Images are stored in the Neon buckets `tourpackages`, `destinations`, `gallery` and `workers`.
The buckets are private, so the website loads them through `GET /api/files/<bucket>/<key>`.

To turn uploads on, put your Neon storage credentials in `.env`
(Neon Console → Storage → Connect, or `neon credentials create --scope storage:read --scope storage:write`):

```
AWS_ENDPOINT_URL_S3="https://<branch>.storage.<region>.aws.neon.tech"
AWS_REGION="us-east-2"
AWS_ACCESS_KEY_ID="nak_live_..."
AWS_SECRET_ACCESS_KEY="nsk_live_..."
```

Without them everything else works; uploads answer "Storage is not configured".
When a record is deleted, its uploaded images are deleted from the bucket too.

**Booking chat files.** Photos and documents sent in a booking's conversation go to a separate,
truly private bucket (`CHAT_BUCKET`, default `chat`; create it in Neon Console > Storage). They
are never served by `/api/files`: only the customer's link (`/api/bookings/track/<token>/files/<key>`)
and logged-in admins (`/api/bookings/<id>/files/<key>`) can open them. Customers may send photos
and PDFs, the team also Word / Excel / PowerPoint / text / zip files (10 MB each). The file's first
bytes must match its type. Deleting a booking deletes its chat files.

## Quotation emails

Each package has a quotation PDF, made on the server from the package (`src/packages/quotation.service.ts`).
It is made when a package is created and remade each time it is saved. Admins can upload their own PDF instead (max 10 MB),
which is then left alone. Visitors can download it, or get it by WhatsApp or email.
Email requests are saved under Messages, and limited to 3 per address and 100 in total per hour.

To send with Gmail, turn on 2-Step Verification on the account, create an
[App password](https://myaccount.google.com/apppasswords), and put it in `.env` and in the hosting provider's environment variables:

```
SMTP_HOST="smtp.gmail.com"
SMTP_PORT="465"
SMTP_USER="your-address@gmail.com"
SMTP_PASS="the 16 letter app password"
MAIL_FROM="Acacia Safaris <your-address@gmail.com>"
```

Without them the request is still saved under Messages, and the visitor is told to download the quotation instead.
`PUBLIC_API_URL` must be the real address of the API, because the PDF is attached from that URL.

## WhatsApp alerts

Each new booking sends a WhatsApp message to every active admin with a Rwandan number,
using the phone number on their worker record (`+250`, or starting with 0).
Admins with a foreign number are skipped.
A failed message is only logged: the booking is still saved.

1. In [Meta for Developers](https://developers.facebook.com/apps), create a Business app and add the WhatsApp product.
2. Add a phone number that is not already on the WhatsApp app, and note its Phone number ID.
3. In WhatsApp Manager, create a template named `new_booking` (category Utility, language English) and wait for approval:

   ```
   New booking on Acacia Safaris.
   Customer: {{1}} from {{2}}
   Phone: {{3}}
   Trip: {{4}}
   Dates: {{5}}
   Travelers: {{6}}
   Please review it in the admin panel.
   ```

4. Create a permanent access token (Business Settings → System users) with `whatsapp_business_messaging`.
5. Put them in `.env`, and in the hosting provider's environment variables:

```
WHATSAPP_TOKEN="..."
WHATSAPP_PHONE_NUMBER_ID="..."
WHATSAPP_TEMPLATE="new_booking"
WHATSAPP_TEMPLATE_LANGUAGE="en"
```

Without the token and the ID nothing is sent. Failed messages appear in the backend logs as `WhatsApp message failed`.

## Quick reply (answer customers without logging in)

When a customer writes on their booking page and the team had answered everything, every
active admin gets an email (to their personal email) with a **Reply now** button.
More messages before the team answers
send no new alert. Code: `src/bookings/quick-reply.*`, PIN and links in `AuthService`.

- The link (`/reply/<token>` on the website) is personal: one admin, one booking, 48 hours.
- On a new device it asks for the admin's 4 digit PIN (Admin > Settings > Security, needs the
  password). The device is then trusted for 30 days (`acacia_reply_device` cookie).
- 5 wrong PINs lock quick replies for 15 minutes and email the admin and the owner.
- Deactivating the worker, removing admin access, a new password or "log out everywhere"
  ends every link and trusted device at once.
- Replies, prices and accepted prices go into the normal conversation (the customer is emailed)
  and into Admin > Activity as "... (quick reply)".

Also in the booking conversations:

- **Reminder:** still no answer 3 hours after the customer's last message → one "Still waiting" email
  with fresh links (checked every 15 minutes, `chat-reply-reminders`).
- **Seen:** opening a conversation (admin panel or quick reply) shows "Seen by <name>" to the customer.
- **Typing, both ways:** live `typing` (team → customer) and `customerTyping` (customer → team).
- **Saved replies:** ready answers (Admin > Settings > Saved replies, `/api/saved-replies`), shown
  as buttons above every reply box.

After pulling these changes: `npx prisma migrate deploy` (PIN columns, seen/reminder columns and
the SavedReply table with 4 starter replies), then restart.

## Database commands

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | After editing `prisma/schema.prisma`: updates the tables in Neon |
| `npm run db:seed` | Fills the database with the starting data (`prisma/seed-data.ts`). Safe to run again |
| `npm run db:studio` | Opens a web page to browse and edit the data |

## How the code is organised

```
prisma/schema.prisma      the tables
src/main.ts               starts the app (/api prefix, CORS, validation)
src/app.module.ts         lists every feature module
src/prisma/               the database connection (PrismaService)
src/auth/                 admin login (email + password -> token)
src/common/admin.guard.ts checks the login token on admin routes
src/<feature>/            one folder per feature:
    dto/                  what a request may contain (checked automatically)
    <feature>.controller  the URLs
    <feature>.service     the database work
    <feature>.module      connects the two
```

A request goes: **controller** (which URL?) → **DTO** (is the body valid?) → **service** (talk to the database) → JSON response.

To add a new feature, copy the `destinations` folder, rename it, add a model to the schema, run `npm run db:migrate`, and add the module to `app.module.ts`.

## Routes

🔒 = admin only, send the header `Authorization: Bearer <token>` (the token comes from `POST /api/auth/login`)

| Method | URL | Who |
| --- | --- | --- |
| POST | `/api/auth/login` | `{ email, password }` → `{ token, worker }` (active admins only) |
| GET | `/api/auth/me` | 🔒 the logged-in worker |
| PATCH | `/api/auth/me` | 🔒 edit your own account: `{ name?, personalEmail?, phone?, photo?, currentPassword? }`. `currentPassword` is needed to change the personal email |
| PATCH | `/api/auth/me/password` | 🔒 `{ currentPassword, newPassword }` → `{ token, worker }`. Other devices are logged out |
| POST | `/api/auth/logout` | 🔒 ends the login on every device (the token stops working) |
| POST | `/api/auth/forgot-password` | `{ email }` (company email) → emails a 6 digit code to the personal email. Same answer for every email; one email per minute |
| POST | `/api/auth/verify-reset-code` | `{ email, code }` → `{ valid: true }`, or 400 if wrong / expired (5 tries) |
| POST | `/api/auth/reset-password` | `{ email, code, newPassword }` → `{ token, worker }`. Uses up the code, logs out other devices |
| GET | `/api/packages` | website: published packages |
| GET | `/api/packages/all` | 🔒 drafts included |
| GET | `/api/packages/:id` | website (ids are UUIDs) |
| POST / PUT / DELETE | `/api/packages[/:id]` | 🔒 `quotation` is the URL of a PDF from `POST /api/uploads/tourpackages` |
| POST | `/api/packages/:id/quotation` | 🔒 makes the quotation PDF from the package, replacing the current one |
| POST | `/api/packages/:id/quotation/email` | website: `{ name, email }` sends the quotation by email |
| GET | `/api/destinations[/:id]` | website |
| POST / PUT / DELETE | `/api/destinations[/:id]` | 🔒 |
| GET | `/api/team` | website: workers with `showOnWebsite` (and Active) for the About us page: name, companyRole, photo, bio, personalEmail, phone, languages, socials |
| GET / POST / PUT / DELETE | `/api/workers[/:id]` | 🔒 send `personalEmail`, not `email` (the company email is made from the first name). About us fields: `showOnWebsite`, `companyRole` (needed when shown), `bio`, `socials: { youtube?, instagram?, x?, tiktok?, snapchat?, facebook? }` (full links). `role` must be a role name from `/api/roles`; body may include `isAdmin` and `password` (min 8 chars, only to set a new one) |
| GET / POST / PUT / DELETE | `/api/roles[/:id]` | 🔒 `{ name, description }`. Renaming updates workers; a role in use cannot be deleted |
| POST | `/api/bookings` | website (package bookings also send `guests: [{ label, count }]` per price group, and `offer?` + `offerNote?` to ask for a lower price): `{ customer, email, phone?, country, startDate, travelers, children?, notes? }` plus `packageId` (end date and price are calculated by the server) or `destinations: [{ title, travelStyle, accommodation, budget }]` + `endDate` (the admin sets the price later) |
| GET | `/api/bookings/track/:token` | website: the visitor's booking page (`/my-booking/<token>`, link emailed on booking): trip, price, offers and messages |
| GET | `/api/bookings/track/:token/qr` | website: the ticket QR code (PNG), once the booking is confirmed |
| POST | `/api/bookings/track/:token/messages` | website: `{ text?, offer? }` the visitor writes or proposes a lower price |
| POST | `/api/bookings/track/:token/accept` | website: accepts the team's price (or books at the full price) → Confirmed |
| POST | `/api/bookings/:id/messages` | 🔒 `{ text?, offer? }` reply or counter-offer; emails the visitor |
| POST | `/api/bookings/:id/accept` | 🔒 accepts the visitor's price → Confirmed; emails the visitor |
| GET | `/api/bookings/ticket/:code` | 🔒 Admin > Check-in: the booking of a ticket (the code, or the scanned `ACACIA:<code>`) |
| POST | `/api/bookings/ticket/:code/check-in` | 🔒 marks the travelers as arrived → `{ booking, alreadyCheckedIn }` |
| GET | `/api/packages/all/:id` | 🔒 one package with `minPrice` (the lowest bargaining price, never sent to the website) |
| GET / PATCH / DELETE | `/api/bookings[/:id]` | 🔒 PATCH body: `{ status?, payment?, amount?, notes? }` |
| POST | `/api/messages` | website contact form: `{ name, email, subject, body }` |
| GET / PATCH / DELETE | `/api/messages[/:id]` | 🔒 PATCH body: `{ read?, starred? }` |
| GET | `/api/reviews` | website: published reviews |
| GET | `/api/reviews/all` | 🔒 |
| POST | `/api/reviews` | website: `{ name, country, rating, packageTitle?, text }` (starts as Pending) |
| PATCH / DELETE | `/api/reviews/:id` | 🔒 PATCH body: `{ status: "Published" \| "Hidden" \| "Pending" }` |
| GET | `/api/gallery` | website |
| POST / PUT / DELETE | `/api/gallery[/:id]` | 🔒 `{ title, category, location?, image }` |
| GET | `/api/gallery/admin` | 🔒 every album (with `visibility` and `password`) and every photo (`private` ones with a preview link) |
| POST / PUT | `/api/gallery/albums[/:id]` | 🔒 also `visibility`: `public` (everyone), `private` (every photo needs the password), `hybrid` (photo by photo), and `password` (needed unless public). A new visibility moves the photos in the background |
| POST | `/api/gallery/albums/:id/photos` | 🔒 private/hybrid album: upload a photo (multipart `file`, `title?`, `private?` `"true"`/`"false"`). Private photos get our logo and are kept in `ALBUM_BUCKET` (default: the chat bucket) |
| PUT | `/api/gallery/:id/privacy` | 🔒 hybrid album: `{ private: true \| false }` moves the photo's files |
| POST | `/api/gallery/albums/:id/unlock` | website: `{ password }` → `{ id, token }` (10 tries / 10 min) |
| GET | `/api/gallery/trip/albums/:id?t=` | website: the whole album with the token (`preview`, `download` links) |
| GET | `/api/gallery/trip/photos/:id/(preview\|full)?t=` | website: a photo with our logo |
| GET | `/api/gallery/trip/albums/:id/zip?t=[&ids=a,b]` | website: the album's photos (or some) in a zip, with our logo |
| POST | `/api/uploads/:bucket` | 🔒 multipart form, field `file`. Returns `{ url }` |
| GET | `/api/files/:bucket/:key` | website: serves an uploaded image |
| POST | `/api/bookings/track/:token/files` | customer: a photo / PDF in the chat (multipart `file`, optional `text`) |
| POST | `/api/bookings/:id/files` | 🔒 team: a photo / document in the chat (emails the customer) |
| POST | `/api/bookings/:id/quotation` | 🔒 team: `{ packageId, text? }` sends that package's quotation PDF in the chat |

A package is sent as one object with its days in order:

```json
{
  "title": "5-Day Classic Wildlife Safari",
  "category": "Wildlife Safari",
  "location": "Tanzania",
  "description": "...", "tripType": "Wildlife Safari", "lodging": "Comfort Lodges",
  "image": "https://...", "price": 1850, "active": true,
  "route": ["Serengeti NP", "Ngorongoro Rim"],
  "inclusions": ["..."], "exclusions": ["..."], "perks": [],
  "itinerary": [
    { "title": "Arrival", "description": "...", "image": "" },
    { "title": "Game drive", "description": "...", "image": "" }
  ]
}
```

The number of days is the length of `itinerary`; day numbers are given by the order.

## Live updates (WebSockets)

Socket.IO on the same port, namespace `/live` (allowed websites: `FRONTEND_URL`).
- The admin panel connects with `auth: { token }` and gets `booking` (every change) and `booking:deleted`.
- A visitor's booking page connects with `auth: { booking: <accessToken> }` and gets `booking`.
So new bookings, messages, offers, confirmations and check-ins show up instantly, without reloading.

## Confirmation and tickets

A booking is **Confirmed** when the visitor books at the full price (at once), when an offer is accepted,
or when an admin sets the status to Confirmed. It then gets a ticket code, and the visitor is emailed
the confirmation (trip, day by day itinerary, included / not included, price and deposit) with a **QR code**.
On the day, the team scans it in **Admin > Check-in** (the camera needs https or localhost; the code can also be typed).
Online payment is not built yet: the deposit text says the team sends the payment details.


## Request limits

Each visitor (IP address) can make 120 requests per minute. Stricter limits (see `src/common/limits.ts`):
admin login 5 per minute, "forgot password" 3 per 15 minutes, reset code 10 per 15 minutes,
website forms (booking, contact, review, quotation email) 5 per 10 minutes, booking chat 30 per minute.
Images (`/api/files`) and ticket QR codes have no limit. Over the limit: 429 "Too many attempts…".
Online behind a proxy, set `TRUST_PROXY=1` so each visitor's real IP is counted.

## Secrets

Real keys and passwords go only in `backend/.env` (ignored by git). `.env.example` is public: placeholders only.

## Admin login and security

- **Account lock.** The login limit above counts per IP address. On top of that, 10 wrong passwords
  in a row for one account (from any IP) lock it for 15 minutes, even for the right password. The admin
  and the main admin get an email, and Admin > Activity shows "Account locked".
- **What each admin may open.** The main admin ticks the areas of every other admin in
  Admin > Workers > Edit (Statistics, Bookings & customers, Calendar, Departures, Check-in,
  Messages, Tour packages & quotations, Trips, Destinations, Reviews, Gallery, Workers & roles;
  list in `src/common/permissions.ts`). Routes say what they need with `@Access('bookings')`
  or `@OwnerOnly()`, and `AdminGuard` checks it on every request, so a change works at once.
  The admin's open panel is told live (`access` event): its menu updates, lost pages close.
  Live updates, alert emails and WhatsApp alerts only go to admins with that area.
  Admins who existed before keep every area; new admins start with none.
- **Two-step login.** After the password, a 6 digit code is emailed to the admin's personal email
  (valid 10 minutes, 5 tries). "Trust this device" skips the code on that browser for 7 days.
  Logging out keeps that trust; a new password (changed, reset, or set by the main admin) ends
  every trusted device. An admin without a
  personal email cannot sign in until the main admin adds one under Workers.
- **Login cookie.** The login is an httpOnly cookie (`acacia_session`, 7 days): the page's JavaScript
  never sees it. The website calls `/api/...` on its own address and Next.js forwards it to the backend
  (`next.config.ts`), so it is a first-party cookie. Changes also need the `X-Requested-With` header
  (sent by `lib/api.ts`), which other websites cannot add (CSRF). Swagger can still use `Authorization: Bearer`.
- **Live connection.** The admin panel asks `GET /api/auth/live-token` for a 2-minute token to open the WebSocket.
- **Activity log.** Admin > Activity (main admin only): logins, failed logins, and every change marked
  with `@Audit(...)` in the controllers (prices, offers, deletions, check-ins, workers…), with who, when and IP.
  Passwords and codes are removed before saving.
- **Booking links** (`/my-booking/<token>`) stop working 90 days after the trip ends (`src/bookings/link.ts`).
- **Security headers:** `helmet` on the API, and headers for every website page in `next.config.ts`.

## Backups (src/backups)

Every night at 02:15 (Kigali) the whole database is exported, compressed, **encrypted** (AES-256-GCM)
and saved in the private Neon Storage bucket `backups`. Each backup is downloaded again, decrypted and
its rows counted before it counts as OK. Backups are kept `BACKUP_KEEP_DAYS` (30) days, never fewer
than the last 7. A failed backup is emailed to the main admin. Admin > Backups (main admin only) shows
them, makes one now, and downloads a file. Photos are not in it: they stay in their storage buckets.

Set up once:
1. Neon Console > Storage: create a bucket named `backups`. Never use an image bucket: those are
   served publicly by `/api/files/...` (the code refuses it).
2. Make a key: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`, put it in
   `BACKUP_ENCRYPTION_KEY` (backend/.env and Render), **and in a password manager**. Without this key the
   backups cannot be opened; anyone with the files but not the key cannot read them.
3. Admin > Backups > Back up now: it should say "Backups are working".

Check a backup (do it once a month; changes nothing):
`npm run db:restore -- ~/Downloads/acacia-2026-11-12T00-15-00Z.acb --check`

Restore (only into an **empty** database, e.g. a new Neon branch or database):
1. Point `DATABASE_URL` / `DIRECT_URL` in backend/.env to the empty database, run `npx prisma migrate deploy`.
2. `npm run db:restore -- <file>`: it refuses a database that already has data, or that is at another
   migration version than the backup.
3. Point the API (Render settings) to that database.

Neon's own history (point-in-time restore, Neon Console > Branches > Restore) is the fastest fix for a
mistake made a few hours ago; these files are the independent copy if the Neon project itself is lost.

## Automatic emails to travelers (src/reminders)

Every morning at 8:00 (Kigali time), in each traveler's language, each sent only once per booking:
- **7 days before the trip:** "Your trip is coming", with the QR code ticket
  (not for bookings made in the last week: they just got the confirmation with the ticket).
- **The remaining 50%:** from 14 days before the trip when payment is "Deposit"; again a week later while still unpaid.
  Set the payment to "Paid" in Admin > Bookings and the reminders stop.
- **After the trip:** "How was it?" (trips that ended in the last 14 days). The booking becomes Completed, and the
  email links to a review form on the booking page. Reviews arrive in Admin > Reviews as Pending.

To send what is due right now (e.g. to test): `POST /api/reminders/run` (admin).

