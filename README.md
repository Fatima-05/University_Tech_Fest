# University Technology Festival

A MERN (MongoDB, Express, React, Node.js) web application for a three-day University Technology Festival. **Task 1 is complete** across the public, participant, organizer, administrator and judge roles.

- **Live deployment (Vercel Services):** https://universitytechfest.vercel.app/
- **Profile ID:** `P12`
- **Stack:** Node.js 22, Express 5, Mongoose 9, MongoDB Atlas, `express-session` + `connect-mongo`, `bcryptjs`, `helmet`, `dotenv`; React 19, React Router 7, Vite 8, plain CSS.

The repository uses npm workspaces: `server` (API) and `client` (React SPA).

---

## Test accounts for evaluation

The following seeded accounts are provided for instructors and reviewers to test every role on the live app. Sign in at https://universitytechfest.vercel.app/signin.

| Role | Name | Username (email) | Password |
| --- | --- | --- | --- |
| Participant | Demo Participant | `participant@example.com` | `Participant@UTFP12!` |
| Organizer | Ayesha Khan | `organizer1@festival.local` | `Organizer1@UTFP12!` |
| Organizer | Bilal Ahmed | `organizer2@festival.local` | `Organizer2@UTFP12!` |
| Administrator | Festival Administrator | `admin@festival.local` | `Admin@UTFP12!` |
| Judge | Festival Judge | `judge@festival.local` | `Judge@UTFP12!` |

The two organizers own different seeded events, so ownership isolation can be tested by signing in as each one. These are dedicated demo accounts for this assignment deployment only - do not reuse these passwords for personal or real accounts. After grading, rotate or remove these accounts if the app remains online.

---

## 1. Access roles at a glance

| Role | Landing route | Screens / capabilities |
| --- | --- | --- |
| Public visitor | `/` | Home, Events, Event Details, Sign In, Register |
| Participant | `/participant` | Participant Dashboard, My Profile; edit name/university |
| Organizer | `/organizer` | Organizer Dashboard, Manage Events, create/edit/publish/unpublish owned events |
| Administrator | `/admin` | Admin Dashboard (festival settings, Advance Clock, account and event totals), Users (create/search/filter accounts) |
| Judge | `/judge` | Judge identity view only; no organizer or admin privileges |

Every navigation menu includes **Home** and **Events**, role-specific destinations after sign-in, and **Sign Out**. Signed-out visitors also see **Register** and **Sign In**.

---

## 2. Local setup

Requirements: Node.js `>=22.12.0` (tested on 22.18.0) and npm 10+.

```bash
npm install
copy .env.example .env      # Windows (PowerShell)
# cp .env.example .env      # macOS / Linux
```

Edit `.env` and fill in at least:

| Variable | Description |
| --- | --- |
| `MONGODB_URI` | MongoDB Atlas connection string **including the database name**, e.g. `mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/university-technology-festival?retryWrites=true&w=majority` |
| `SESSION_SECRET` | Long random string used to sign the session cookie |
| `PROFILE_ID` | Festival Profile ID displayed on Home and dashboards (`P12` for this assignment) |
| `PORT` | Local API port (default `5000`) |

Never commit `.env` or database/deployment secrets. The **Test accounts for evaluation** section above is the only place account passwords are intentionally published, for grading this assignment; do not add real user passwords or personal data to the repository.

### Seed the database

```bash
npm run seed
```

The seed script is idempotent: it keeps an existing festival configuration, upserts users by normalized email, and upserts events by immutable code. It reads optional `SEED_*` variables from `.env` (documented in `.env.example`):

- `SEED_TITLE`, `SEED_CLOCK`, `SEED_FIRST_DATE` — festival title, stored clock and first date, interpreted in Pakistan time (`YYYY-MM-DDTHH:mm`). If omitted, the clock is the current Pakistan time rounded down to the minute and the festival starts 14 days later (matching the required at-least-7-days lead time).
- `SEED_PARTICIPANT_*` — optional participant test account (name, email, password, university, division).
- `SEED_ADMIN_*`, `SEED_JUDGE_*`, `SEED_ORGANIZER_1_*`, `SEED_ORGANIZER_2_*` — seeded accounts and their passwords. If a password is omitted, a random unusable password is generated, so set passwords in `.env` when you need test access.
- `SEED_RESET=true` — **deletes all events, users, festival configuration and sessions** before seeding. Use only when you intentionally want a clean database.

With `SEED_CLOCK=2026-12-20T10:00` and `SEED_FIRST_DATE=2027-01-03`, the seed creates:

- **11 published events** covering both formats and all three public states:
  - Closed: `CLS101`, `CLS102`, `CMP201`, `CMP202`
  - Open: `OPN301`, `CMP401`, `CMP402`
  - Upcoming: `UPP501`, `CMP601`, `CMP602`, `UPP701`
- **2 draft events** (`DRF801`, `DRF802`) — one owned by each organizer — visible only to their owner and the administrator.
- **1 administrator, 1 judge and 2 organizers** (plus a participant if `SEED_PARTICIPANT_*` are set).
- All closing times are strictly before 00:00 PKT on the first festival date, and same-fee published competitions satisfy the two-open-window limit.

The seed also sets the festival dates locked because published events exist.

> Seeding an existing festival keeps its original clock and first date. If the generated event closing times no longer fit before that first date, the seed stops with a message; set a later `SEED_FIRST_DATE` or use `SEED_RESET=true`.

### Run locally

```bash
npm run dev
```

- API: http://localhost:5000
- React (Vite dev server with `/api` proxy): http://localhost:5173

### Production-style local run (single server)

```bash
npm run build
npm start
```

Then open http://localhost:5000. Express serves the built SPA and falls back to `index.html` for client-side routes such as `/events/CMP401`, `/organizer/events`, `/admin/users` or `/judge`.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run API (watch mode) and Vite dev server together |
| `npm run dev:server` / `npm run dev:client` | Run only one side |
| `npm run build` | Build the React app into `client/dist` |
| `npm start` | Start the production Express server (`PORT`, default `5000`) |
| `npm run seed` | Seed/update users, festival configuration and events |
| `npm test` | Run all unit and API tests |
| `npm run test:unit` | Fast unit tests for time and event rules |
| `npm run test:api` | API integration tests (`api.test.js` + `task1.test.js`) against an in-memory MongoDB |

`npm run test:api` uses `mongodb-memory-server`, cached in the user profile after first use. The repository's `.npmrc` sets `ignore-scripts=true` so this dev-only binary is never downloaded during `npm install` or hosting builds.

---

## 3. Screens and routes

| # | Screen heading (`<h1>`) | Route | Access |
| --- | --- | --- | --- |
| 01 | Home | `/` | Public |
| 02 | Events | `/events` | Public |
| 03 | Event Details | `/events/:code` | Public; unpublished drafts only owner organizer or admin |
| 04 | Sign In | `/signin` | Public |
| 05 | Register | `/register` | Public (always creates a participant) |
| 06 | Participant Dashboard | `/participant` | Participant only |
| 07 | My Profile | `/profile` | Participant only |
| 08 | Organizer Dashboard | `/organizer` | Organizer only |
| 09 | Manage Events | `/organizer/events` | Organizer only |
| 10 | Admin Dashboard | `/admin` | Admin only |
| 11 | Users | `/admin/users` | Admin only |
| — | Judge | `/judge` | Judge only (identity landing view) |
| — | Manage Events — Create/Edit | `/organizer/events/new`, `/organizer/events/:code/edit` | Organizer only (owned events) |
| — | Page Not Found | any other path | Public |

### Navigation and refresh behaviour

- Every menu contains **Home** and **Events**.
- Signed-out menu: Home, Events, Register, Sign In.
- Participant: Home, Events, Participant Dashboard, My Profile, Sign Out.
- Organizer: Home, Events, Organizer Dashboard, Manage Events, Sign Out.
- Administrator: Home, Events, Admin Dashboard, Users, Sign Out.
- Judge: Home, Events, Judge, Sign Out.
- All views and filters are URL-driven so refreshing the browser preserves the current view (including `/events?...`, `/organizer/events?search=...`, `/admin/users?search=...&role=...` and edit routes).
- On narrow/mobile screens the navigation collapses behind a hamburger button; cards and forms reflow to one column.

### Public and participant screens

- **Home** shows the festival title, three-day date range, Profile ID, stored festival clock, total number of published events, and the next three registration deadlines (published events closing strictly after the clock, earliest closing first, ties by code descending), with links to Event Details and **Browse Events**, **Register** and **Sign In** actions.
- **Events** supports debounced title search, Format and State filters, sorting and pagination. All filter/search/sort changes reset to page 1. **Clear Filters** restores the full catalog. Page size is fixed at 6 and the total count is shown before pagination. Event cards show code, title, format, entry fee, closing time and state.
- **Event Details** shows event code, title, description, format, capacity (`N entries`), entry fee, organizer name, opening and closing times in PKT, and the current registration state. Drafts show a private-draft note.
- **Sign In** signs in with email and password, preserves the server-side session across refreshes, and lands each role on its own dashboard (or returns to the originally requested protected path when safe).
- **Register** collects name, email, password, university and academic division (A/B/C). It creates a **participant only**, does not auto-sign-in, and redirects to Sign In with a confirmation notice and the email prefilled.
- **Participant Dashboard** shows the stored festival clock, festival dates, Profile ID, personal details and all published events currently **Open**, with a link to **My Profile**.
- **My Profile** lets a participant edit **Name** and **University** only. Email and academic division are read-only and the API rejects any attempt to change them or any other field.

### Organizer screens

- **Organizer Dashboard** shows the stored festival clock, owns-event counts by state including **Draft**, and actions **Create Event** and **Manage Events**.
- **Manage Events** lists only the signed-in organizer's own events, including drafts. Search matches owned event title or code (trimmed, case-insensitive, stored in the URL). It shows Draft/Upcoming/Open/Closed counts, a **Create Event** action, an **Edit** link per event, and **Publish** / **Unpublish** buttons. Rejected actions show the server's reason without changing stored data.
- **Create Event / Edit Event** (reached from Manage Events) validates all fields, keeps the code immutable when editing, and labels the primary action **Create Event** or **Save**. After a published event has opened, the form locks format, capacity, fee, opening and closing, and only sends title/description changes.

### Administrator screens

- **Admin Dashboard** shows the stored festival clock, dates label, Profile ID and dates-lock state; festival settings (title, first date — first date disabled once locked); an **Advance Clock** form; festival-wide event totals by state (including drafts); account totals by role; a **Create User** shortcut; and a list of drafts with links to Event Details.
- **Users** contains a **Create User** form (role Organizer or Judge only) and the account directory with search by name or email, role filter, **Clear Filters**, match count and role totals. Passwords are never returned by the API or displayed.

### Judge screen

- **Judge** (`/judge`) shows the judge's own account identity (name, email, role) and explains that organizer, admin and participant tools are unavailable. Judge accounts are denied organizer/admin/participant APIs (`403`) and protected routes show an Access Denied panel with the role's own dashboard link.

Access control is enforced on the server for every request; client route guards are only a convenience. Anonymous calls to protected APIs return `401`; signed-in users with the wrong role receive `403`.

---

## 4. Festival rules

### Time and festival calendar

- All festival and event times are stored as UTC instants normalized to whole minutes and displayed in **Pakistan Standard Time (Asia/Karachi, UTC+5)**; labels use minute precision, e.g. `20 Dec 2026, 10:00 PKT`. Pakistan has no daylight saving, so a fixed +05:00 offset is exact.
- Date-time inputs without an offset (`YYYY-MM-DDTHH:mm`) are interpreted as Pakistan local time. ISO strings with `Z` or an explicit offset are also accepted. Non-zero seconds/milliseconds are rejected.
- The **festival clock is stored data**, never the real system time. It changes only when an administrator submits a strictly later minute via **Advance Clock**. Equal, earlier, malformed or sub-minute values are rejected. One advance may cross multiple opening/closing boundaries and updates all states on the next request.
- The festival spans **three consecutive Pakistan calendar days** starting at `firstDate` (00:00 PKT). All event closing times must be strictly before 00:00 PKT on the first festival date.
- Administrators can edit the festival title at any time. Changing the first date is rejected if it would invalidate any existing event's closing time. The **first successful publication permanently locks the festival dates**; later unpublishing does not unlock them.

### Event records and states

- Event code matches `^[A-Z0-9]+$`, is unique, and is immutable after creation.
- Required fields: non-blank title (max 200) and description (max 5000), format `Workshop` or `Competition`, capacity integer 1–30, entry fee integer 0–4500 (PKR), opening and closing times with `opening < closing < first festival date 00:00`.
- New events are always saved as **drafts** regardless of payload. Only the owner organizer may edit, publish or unpublish an event; another organizer or an administrator receives `403`. Drafts are visible only to their owner and the administrator; they never appear in public listings, Home counts/deadlines or participant open events.
- Derived states for published events using half-open windows `[opening, closing)`:
  - `Upcoming`: `clock < opening`
  - `Open`: `opening <= clock < closing`
  - `Closed`: `clock >= closing`
  - `Draft`: not published
- **Publish** and **Unpublish** are allowed only before the event's opening time. A draft whose opening has passed cannot be published, and a published event that has opened cannot be unpublished.
- Drafts may always be edited/rescheduled. After a published event opens, only its **title** and **description** remain editable; changing format, capacity, fee or times is rejected.
- **Same-fee competition limit:** among published `Competition` events sharing the same fee, at most **two** registration windows may be open at any instant across the full calendar. Windows are half-open `[opening, closing)`, so windows touching at an endpoint do not overlap. Workshops are exempt. Publishing or editing a published competition that would exceed the limit is rejected and leaves the stored record and all derived counts unchanged. Unpublishing releases the slot.
- No event delete, booking, payment or email verification features exist.

### Catalog ordering and filtering

- **Default order:** grouped `Closed → Upcoming → Open`; within each group closing time earliest first, ties by code **descending as plain text**.
- An explicit fee or closing sort (`fee_asc`, `fee_desc`, `closing_asc`, `closing_desc`) replaces the state grouping entirely; ties still use code descending.
- **Search:** trimmed, case-insensitive literal substring match on the event **title** only. Search combines with Format and State filters.
- **Pagination:** 6 events per page; the total is counted before pagination. Out-of-range pages return an empty `items` array with true totals. Invalid `format`, `state`, `sort` or `page` values return `400`.
- **Home deadlines:** published events with `closing > clock`, earliest closing first, ties by code descending, first 3.

### Accounts and security

- Emails are trimmed and lowercased and must be unique across **all** roles (participant, organizer, judge, admin).
- Public `/api/auth/register` creates participant accounts only and rejects any other `role` with `400`.
- Passwords are at least 6 and at most 128 characters and are not trimmed; stored only as bcrypt hashes. Password hashes are never returned by the API.
- Sessions are opaque server-side records in MongoDB; the cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production. Sign-out destroys the session record and clears the cookie, so replaying an old cookie is rejected.
- Administrators can create **organizer** and **judge** accounts only via `Create User`. Role and identity always come from the database session record, never from client payloads.

---

## 5. API overview

All API responses are JSON and send `Cache-Control: no-store`. Errors use `{ "message": "..." }` (and optional `details`) with an appropriate status.

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok" }` for uptime checks (no database access) |
| `GET /api/festival` | Public | Festival title, first/last date, labels, stored clock, Profile ID, lock state |
| `GET /api/home` | Public | Festival metadata, total published events, next three deadlines |
| `GET /api/events` | Public | Published catalog. Query: `search`, `format`, `state`, `sort`, `page` |
| `GET /api/events/:code` | Public/draft owner/admin | Event Details; unknown/malformed code `404`; unpublished draft `403` unless owner or admin |
| `POST /api/auth/register` | Public | Create participant only (`name`, `email`, `password`, `university`, `academicDivision`) |
| `POST /api/auth/login` | Public | Sign in with `email` and `password`; starts session |
| `POST /api/auth/logout` | Session | Destroy session and clear cookie |
| `GET /api/auth/me` | Public | `{ "user": ... }` or `{ "user": null }` |
| `GET /api/participant/dashboard` | Participant | Festival info, own profile, currently open published events |
| `GET /api/profile` | Participant | Own profile |
| `PATCH /api/profile` | Participant | Update `name` and/or `university`; any other key `400` with no changes |
| `GET /api/organizer/dashboard` | Organizer | Festival clock and owned event counts by state including drafts |
| `GET /api/organizer/events` | Organizer | Owned events (including drafts); optional `?search=` on title/code |
| `POST /api/organizer/events` | Organizer | Create event (always saved as draft) |
| `GET /api/organizer/events/:code` | Owner organizer | Owned event editable values plus festival metadata |
| `PATCH /api/organizer/events/:code` | Owner organizer | Edit owned event respecting post-opening and overlap rules |
| `POST /api/organizer/events/:code/publish` | Owner organizer | Publish before opening; locks festival dates on first publication |
| `POST /api/organizer/events/:code/unpublish` | Owner organizer | Unpublish before opening |
| `GET /api/judge/identity` | Judge | Judge's own account identity |
| `GET /api/admin/dashboard` | Admin | Festival info, account totals by role, event totals by state, drafts |
| `PATCH /api/admin/festival` | Admin | Update `title` and/or `firstDate`; `clockAt` rejected (`Use Advance Clock`) |
| `POST /api/admin/clock` | Admin | Advance stored clock to a strictly later minute (`{ "clockAt": "YYYY-MM-DDTHH:mm" }`) |
| `GET /api/admin/users` | Admin | Accounts; optional `?search=` (name/email) and `?role=` |
| `POST /api/admin/users` | Admin | Create `organizer` or `judge` account (`name`, `email`, `password`, `role`) |

Event DTOs include ISO instants (`openingAt`, `closingAt`), PKT display labels (`openingLabel`, `closingLabel`) and derived `state`.

---

## 6. Tests

```bash
npm test            # unit + API + edge-case tests (currently 57 tests)
npm run test:unit   # time parsing/formatting and event-rule unit tests
npm run test:api    # API integration suites (core + Task 1 + edge-case suites)
```

Coverage includes: PKT parsing/formatting, minute precision, three-day calendar boundaries, state transitions, Home deadlines, catalog ordering/search/filter/sort/pagination, draft privacy, public participant-only registration and cross-role email uniqueness, sessions/sign-out cookie replay, profile edit limits, organizer ownership/search/create/edit/publish/unpublish, post-opening restrictions, same-fee competition overlap sweep (including touching endpoints, workshops exempt, unpublish releasing slot, rejected edits preserving data/counts), concurrent publish races, admin totals/user creation/search/filter, judge identity and privilege denial, admin festival date validation and permanent date lock on first publication, forward-only clock advancement across boundaries, malformed/oversized requests, security headers and forbidden-route checks.

Constraint-sensitive writes (event creation/edit/publish/unpublish, festival settings and date lock, clock advances) are serialized with a short-lived database-backed `ConstraintLock`, so concurrent publishes cannot exceed the two-window limit and concurrent clock changes stay monotonic even when requests land on different server instances.

---

## 7. Deployment (Vercel Hobby Services + MongoDB Atlas)

The live deployment uses **Vercel Services** mode with one project and two services defined in `vercel.json`:

- `server` (`server/`, Express, entry `server/vercel.mjs`, production deps only) receives every `/api/*` request.
- `client` (`client/`, Vite) receives all other paths and falls back to `/index.html` for client-side routes.
- No service-to-service bindings are needed: the browser calls `/api/*` on the same public domain.

### Environment variables (Production/Preview in Vercel)

| Key | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGODB_URI` | Atlas connection string (with database name) |
| `SESSION_SECRET` | Long random secret (different from local) |
| `PROFILE_ID` | `P12` |

`SEED_*` variables are only needed when running `npm run seed` from your own machine; they do not need to be in Vercel.

### Deploying changes

1. Commit and push to the GitHub repository (`main` branch). Vercel auto-deploys on push, or redeploy from the Vercel dashboard.
2. Seed the Atlas database once from your machine with the same `MONGODB_URI` and your chosen test-account `SEED_*` variables. Use `SEED_RESET=true` only when you want to wipe existing data and start clean.
3. Verify `/api/health`, Home, all role sign-ins and a refresh on deep links against the production HTTPS URL.
4. Reviewer test accounts are listed in the **Test accounts for evaluation** section at the top of this README, as required for grading. Submit the live URL, repository URL and deploy commit ID through the private channel; never commit `.env` values or deployment secrets.

### MongoDB Atlas

- Use a free M0 cluster (Singapore is closest to Pakistan), a strong database user password, and include the database name in `MONGODB_URI`.
- Under Network Access allow access from Vercel (`0.0.0.0/0`) unless using a static egress option.

### Secrets checklist — never commit

- `.env` (already in `.gitignore`)
- `MONGODB_URI`, `SESSION_SECRET` or any other deployment secret
- real user passwords, personal data or private keys (only the dedicated evaluation test accounts above are intentionally included in this README)
- `node_modules/`, `client/dist/`, logs

Commit only `.env.example` with placeholders; never copy actual `.env` values or deployment secrets into tracked files.

---

## 8. Project structure

```text
.
├── package.json                 # workspaces + root scripts
├── .env.example                 # documented environment variables (no secrets)
├── .gitignore
├── .node-version
├── .npmrc                       # ignore-scripts=true
├── vercel.json                  # Vercel Services config: client + server routing
├── server/
│   ├── package.json
│   ├── vercel.mjs               # Vercel Function entry (lazy DB connection)
│   └── src/
│       ├── index.js             # startup, DB connect, graceful shutdown
│       ├── app.js               # Express app, sessions, static SPA, error handler
│       ├── config.js            # environment configuration
│       ├── db.js                # Mongoose connection helpers
│       ├── lib/                 # errors, time (PKT), validation, event rules (+ unit tests)
│       ├── models/              # User, FestivalConfig, Event, ConstraintLock
│       ├── middleware/          # session user loading, requireRole
│       ├── routes/              # festival, events, auth, participant, profile,
│       │                        # organizer, admin, judge
│       ├── services/            # DTOs, festival/home, event catalog/details,
│       │                        # organizer rules, admin/users, password hashing,
│       │                        # constraint lock
│       ├── seed/seed.js         # idempotent seed script
│       └── test/                # api.test.js + task1.test.js + edgecases.test.js
└── client/
    ├── index.html
    ├── vite.config.js
    ├── public/favicon.svg
    └── src/
        ├── main.jsx, App.jsx, api.js, styles.css
        ├── auth/AuthContext.jsx
        ├── hooks/               # useApiResource, useDocumentTitle
        ├── lib/format.js        # fee/entries formatting, role landing, URL filter helper
        ├── components/          # Header, Footer, Layout, RequireRole, EventCard, StateBadge...
        └── pages/               # Home, Events, EventDetails, SignIn, Register,
                                 # ParticipantDashboard, MyProfile,
                                 # OrganizerDashboard, ManageEvents, OrganizerEventForm,
                                 # AdminDashboard, AdminUsers, Judge, NotFound
```
