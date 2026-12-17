# University Technology Festival

A MERN (MongoDB, Express, React, Node.js) web application for a three-day University Technology Festival. The repository is being built in modules; **Module 1 (Public + Participant)** is complete.

| Area | Status |
| --- | --- |
| Public: Home, Events, Event Details | Complete |
| Participant: Register, Sign In, Participant Dashboard, My Profile, Sign Out | Complete |
| Backend: Express API, MongoDB models, session auth, seed script, tests | Complete |
| Organizer (Create Event, Publish/Unpublish and related screens) | Planned for Module 2 |
| Administrator (clock, festival setup, user management) and Judge view | Planned for Module 2 |

> **Placeholders to replace before deployment:** `MONGODB_URI` (MongoDB Atlas), `PROFILE_ID` (currently falls back to `P12`), `SESSION_SECRET`. The seed organizer/participant passwords are also read from environment variables.

---

## 1. Tech stack

- **Backend:** Node.js 22, Express 5, Mongoose 9, `express-session` + `connect-mongo` (sessions stored in MongoDB), `bcryptjs`, `helmet`, `dotenv`.
- **Frontend:** React 19, React Router 7, Vite 8, plain CSS (no UI framework or state library).
- **Deployment:** one Render Web Service (Node) serving both the JSON API and the built React SPA from `client/dist`. Database on MongoDB Atlas (M0, Singapore region).
- **Tests:** Node's built-in test runner, `supertest`, and `mongodb-memory-server` for API integration tests.

The repository uses npm workspaces: `server` (API) and `client` (React SPA).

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
| `PROFILE_ID` | Value displayed as the festival Profile ID on the Home page and dashboards |
| `PORT` | Local API port (default `5000`) |

`NODE_ENV` is set automatically to `production` by Render; leave it as `development` locally.

### Seed the database

```bash
npm run seed
```

The seed script is idempotent: it keeps an existing festival configuration, upserts users by normalized email, and upserts events by immutable code. It reads optional `SEED_*` variables from `.env` (see `.env.example`):

- `SEED_TITLE`, `SEED_CLOCK`, `SEED_FIRST_DATE` — festival title, stored clock, and first date. If omitted, the clock is the current Pakistan time rounded down to the minute and the festival starts 14 days later.
- `SEED_PARTICIPANT_*` — optional demo participant account for testing.
- `SEED_ORGANIZER_1_*`, `SEED_ORGANIZER_2_*` — two organizers who own the seeded events. If a password is omitted, a random unusable password is generated.
- `SEED_RESET=true` — **deletes all events, users, festival configuration and sessions** before seeding. Never use this on the live database unless you intend to wipe it.

The seed creates 11 published events (workshops and competitions) that cover all three public states (Closed, Upcoming, Open) relative to the stored clock, with closing times strictly before midnight on the first festival date. With `SEED_CLOCK=2026-12-20T10:00` and `SEED_FIRST_DATE=2027-01-03`, the expected closed / open / upcoming sets are `CLS101, CLS102, CMP201, CMP202` / `OPN301, CMP401, CMP402` / `UPP501, CMP601, CMP602, UPP701`.

> Seeding an existing festival keeps its original clock and first date. If the new generated event closing times no longer fit before the first date, the seed stops with a message; set a later `SEED_FIRST_DATE` or use `SEED_RESET=true`.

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

Then open http://localhost:5000. Express serves the built SPA and falls back to `index.html` for client-side routes such as `/events/CMP401`.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run API (watch mode) and Vite dev server together |
| `npm run dev:server` / `npm run dev:client` | Run only one side |
| `npm run build` | Build the React app into `client/dist` |
| `npm start` | Start the production Express server (`PORT`, default `5000`) |
| `npm run seed` | Seed/update users, festival configuration and events |
| `npm test` | Run all server tests |
| `npm run test:unit` | Fast unit tests for time and event rules |
| `npm run test:api` | API integration tests against an in-memory MongoDB |

`npm run test:api` downloads a MongoDB binary on first run (cached in the user profile), so the first run takes longer. The repository's `.npmrc` sets `ignore-scripts=true` so that this dev-only binary is **not** downloaded during `npm install` or on hosting builds; it is fetched lazily only when the API tests actually run.

---

## 3. Screens and routes

| Screen (`<h1>` text) | Route | Access |
| --- | --- | --- |
| Home | `/` | Public |
| Events | `/events` | Public |
| Event Details | `/events/:code` | Public (unpublished drafts: owner organizer or admin only) |
| Sign In | `/signin` | Public |
| Register | `/register` | Public (always creates a **participant**) |
| Participant Dashboard | `/participant` | Participant only |
| My Profile | `/profile` | Participant only |
| Page Not Found | any other path | Public |

The navigation bar always shows **Home** and **Events**. Signed-out visitors see **Register** and **Sign In**; signed-in participants see **Participant Dashboard**, **My Profile** and **Sign Out**. On narrow screens the navigation collapses behind a hamburger button.

Behaviour notes:

- **Home** shows the festival title, three-day date range, Profile ID, stored festival clock, total number of published events, and the next three registration deadlines (`closing > clock`, earliest closing first, ties by code descending), plus **Browse Events**, **Register** and **Sign In** actions.
- **Events** supports title search, Format filter, State filter, and sorting, all stored in the URL so refreshing or sharing the link preserves the view. Search is debounced (350 ms) and updates the URL; changing any filter, search or sort resets to page 1. **Clear Filters** restores the full catalog. Page size is fixed at 6, and the page shows `Total matching events: N`.
- **Event Details** shows code, title, description, format, capacity (as entries), entry fee, organizer name, opening and closing times in Pakistan time, and registration state.
- **Sign In** returns the user to the page they were trying to open when safe, otherwise to the Participant Dashboard for participants (other roles land on Home until their modules exist). Sign-in state survives a page refresh because the session lives in a server-side store.
- **Sign Out** destroys the server-side session and clears the cookie. Reusing an old cookie afterwards is rejected.
- **Register** validates Name, Email, Password, University and Academic Division (A, B or C). On success it redirects to Sign In with a confirmation message; it does not sign the user in automatically.
- **Participant Dashboard** shows the stored festival clock, the participant's details, and all published events whose registration is currently **Open**, with a link to **My Profile**.
- **My Profile** lets a participant edit **Name** and **University** only. **Email** and **Academic Division** are read-only, and the API rejects any attempt to change them (or any other field). The button is labelled **Save**.

Access control is enforced on the server for every request; the client route guard is only a convenience. Anonymous calls to protected APIs return `401`; signed-in users with the wrong role receive `403`.

---

## 4. API overview

All responses are JSON. API responses send `Cache-Control: no-store`. Errors use `{ "message": "..." }` with an appropriate status code.

| Method & path | Description |
| --- | --- |
| `GET /api/health` | `{ "status": "ok" }` for uptime checks |
| `GET /api/festival` | Festival title, first/last date, labels, stored clock, profile ID |
| `GET /api/home` | Festival metadata, total published events, next three deadlines |
| `GET /api/events` | Published catalog. Query: `search`, `format` (`Workshop`/`Competition`), `state` (`Closed`/`Upcoming`/`Open`), `sort` (`default`/`fee_asc`/`fee_desc`/`closing_asc`/`closing_desc`), `page` (≥ 1) |
| `GET /api/events/:code` | Event details. Unknown or malformed code → `404`; unpublished event → `403` unless viewer is the owner organizer or an admin |
| `POST /api/auth/register` | Create a participant account. Body: `name`, `email`, `password`, `university`, `academicDivision`. Sending a `role` other than `participant` → `400`; duplicate email (after trim/lowercase) → `409` |
| `POST /api/auth/login` | Sign in with `email` and `password`; starts a session cookie (`utf.sid`) |
| `POST /api/auth/logout` | Destroy the session and clear the cookie |
| `GET /api/auth/me` | `{ "user": ... }` for the signed-in user or `{ "user": null }` |
| `GET /api/participant/dashboard` | Participant only: festival info, own profile, currently open published events |
| `GET /api/profile` | Participant only: own profile |
| `PATCH /api/profile` | Participant only: update `name` and/or `university`; any other key → `400` and no changes are applied |

Event DTOs include raw ISO timestamps (`openingAt`, `closingAt`) plus Pakistan-time display labels (`openingLabel`, `closingLabel`, e.g. `20 Dec 2026, 10:00 PKT`) and the derived `state`.

---

## 5. Rules and assumptions

### Time and dates

- All festival and event times are stored as UTC instants and **displayed in Pakistan Standard Time (Asia/Karachi, UTC+5)**; labels use minute precision, e.g. `20 Dec 2026, 10:00 PKT`. Because Pakistan has no daylight saving, a fixed +05:00 offset is used.
- Date-time inputs without an offset (`YYYY-MM-DDTHH:mm`) are interpreted as Pakistan local time. ISO strings with `Z` or an explicit offset are also accepted. Seconds/milliseconds are accepted only when zero; stored values are whole minutes.
- The **festival clock is stored data**, not the real system time; states are derived from it on every request. Module 2 adds the administrator's **Advance Clock** action, which will only move the clock forward.
- The festival spans **three consecutive Pakistan calendar days** starting at `firstDate` (00:00 PKT). All event closing times must be strictly before midnight PKT at the start of `firstDate`.
- The first date is locked permanently once the first event is published (the seed writes `datesLocked: true`).

### Event states (published events)

Using the stored clock and half-open windows `[opening, closing)`:

- `Upcoming`: `clock < opening`
- `Open`: `opening <= clock < closing`
- `Closed`: `clock >= closing`
- `Draft`: not published (never appears in public lists, Home counts or deadlines)

### Events catalog

- **Default order:** grouped `Closed` → `Upcoming` → `Open`; within each group closing time ascending, then code **descending as plain text**. An explicit fee or closing sort replaces the state grouping: `fee_asc`, `fee_desc`, `closing_asc`, `closing_desc`, with ties broken by code descending.
- **Search:** trimmed, case-insensitive, literal substring match on the event **title** only (so `.*` searches for those literal characters). Search and filters combine.
- **Pagination:** 6 events per page; the total is counted before pagination. Out-of-range pages return an empty `items` array with the true totals.
- Invalid `format`, `state`, `sort` or `page` values return `400`. Unknown query parameters are ignored.

### Accounts

- Email addresses are trimmed and lowercased and must be unique across all roles.
- Public registration creates participant accounts only.
- Passwords are stored as bcrypt hashes (minimum 6 characters, maximum 128; passwords are not trimmed).
- Sessions are opaque server-side records in MongoDB; the cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` in production.

### Planned event rules (Module 2, not yet exposed as UI/API)

- Event code matches `^[A-Z0-9]+$` and is immutable after creation.
- Capacity is a whole number 1–30; entry fee is a whole number 0–4500 (PKR).
- `opening < closing < festival midnight`.
- Publish/Unpublish is allowed only before opening; after opening only title and description are editable.
- At most two published **competitions** with the same fee may have overlapping windows at any instant across the whole calendar (`[opening, closing)`, touching endpoints allowed). Workshops are exempt. Unpublishing releases the slot.
- Admins can view drafts but cannot manage events owned by others.

### Out of scope (by brief)

No event deletion, booking/registration for events, payments, or email verification.

---

## 6. Tests

```bash
npm test            # unit + API tests
npm run test:unit   # time parsing/formatting and event rule unit tests
npm run test:api    # full API integration suite (in-memory MongoDB)
```

The API suite seeds the in-memory database and verifies Home data and deadlines, catalog ordering, search/filter/sort/pagination and validation, Event Details and draft privacy, registration normalization and role restrictions, sign-in/session/sign-out (including old-cookie rejection), profile edit limits, role authorization, health and error responses.

---

## 7. Deploying free over HTTPS (Render or Vercel + MongoDB Atlas)

Either host below works with the same repository, Atlas database and environment variables. **Vercel Hobby does not require a credit card**; Render usually does not either, but may ask for card verification for some accounts.

### MongoDB Atlas

1. Create a free **M0** cluster in the **Singapore** region (closest to Pakistan).
2. Create a database user with a strong password.
3. Under **Network Access**, allow access from Render. Render's free service has no static egress IP, so use `0.0.0.0/0` (or Atlas's Render option where available).
4. Copy the connection string and add a database name, e.g. `...mongodb.net/university-technology-festival?retryWrites=true&w=majority`.

### Render Web Service

1. Push this repository to a **private** GitHub repository (branch `main`).
2. In Render: **Create a new project** (not "Migrate existing project") → **New → Web Service** → connect the GitHub repository → branch `main`.
3. Runtime **Node**, region **Singapore**, instance type **Free**.
4. Build command: `npm install --include=dev && npm run build`

   > `--include=dev` is required because `NODE_ENV=production` (set below) makes npm skip devDependencies such as Vite, which are needed to build the React app. `.npmrc` disables install scripts, so the dev-only MongoDB test binary is never downloaded during the build.
5. Start command: `npm start`
6. Health check path: `/api/health`
7. Environment variables:

   | Key | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `MONGODB_URI` | Atlas connection string (with database name) |
   | `SESSION_SECRET` | Long random secret (different from any local value) |
   | `PROFILE_ID` | Your festival Profile ID |

   Add the `SEED_*` values only if you plan to run the seed from the Render Shell.
8. After the first successful deploy, run `npm run seed` once **from your own machine** with the same `MONGODB_URI` (Render's Free plan has no Shell or one-off jobs). Do not run seed during every deploy.

Render's free instance sleeps after inactivity; the first request after sleeping may take several seconds while it wakes.

### Vercel (Hobby plan, no credit card)

The repository already contains a Vercel **Services** configuration (Vercel auto-detects the `client` and `server` apps in this workspace and deploys both as one project):

- `vercel.json` — defines two services and routes public traffic:
  - `server` (`server/`, Express, entry `server/vercel.mjs`, production deps only) receives every `/api/*` request.
  - `client` (`client/`, Vite) receives all other paths and falls back to `/index.html` for client-side routes.
  - No service-to-service bindings are needed: the browser calls `/api/*` on the same public domain, and Express does not call the frontend.
- `server/vercel.mjs` — exports the same Express app as a Vercel Function. `/api/health` answers without touching MongoDB; the first API request connects lazily and reuses that connection while the instance stays warm.

Steps:

1. Push this repository to GitHub (branch `main`).
2. Go to **https://vercel.com/new**, sign in with GitHub and **Import** the repository. Choose the **Hobby** (free) plan — no card is required. Vercel detects `client` and `server` under **Services** and reads the routing from `vercel.json`.
3. Under **Environment Variables**, add the same four variables for Production (and Preview if desired) before deploying:

   | Key | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `MONGODB_URI` | Same Atlas connection string (with database name) |
   | `SESSION_SECRET` | Same long random secret (or a new one — sessions are stored in Atlas) |
   | `PROFILE_ID` | Your festival Profile ID |

4. Click **Deploy**. Vercel gives you an HTTPS URL such as `https://university-tech-fest.vercel.app`.
5. Atlas **Network Access** must allow Vercel's dynamic IPs — use `0.0.0.0/0` (same as for Render).
6. Seed Atlas once from your machine (`npm run seed` with `MONGODB_URI` in `.env`), exactly as for Render. No re-seed is needed after Vercel deploys.

Notes: Vercel Functions scale to zero when idle and cold-start on the next request (normally a few seconds, since MongoDB is external in Atlas). Sessions live in MongoDB, so sign-in works across function instances. The Hobby plan is intended for personal/non-commercial projects, which covers a university exam project.

### Secrets checklist

Never commit these files/values:

- `.env` (already listed in `.gitignore`)
- `MONGODB_URI`, `SESSION_SECRET`, `PROFILE_ID` values
- seed account passwords
- `node_modules/`, `client/dist/`, logs

Commit `.env.example` with placeholders only. `.node-version` pins Node 22 for Render.

### Git commands (run these yourself)

```bash
git init
git add .
git status                # confirm .env is NOT listed
git commit -m "Module 1: public and participant experience"
git branch -M main
git remote add origin https://github.com/<your-username>/university-technology-festival.git
git push -u origin main
```

---

## 8. Project structure

```text
.
├── package.json               # workspaces + root scripts
├── .env.example               # documented environment variables (no secrets)
├── .gitignore
├── .node-version
├── .npmrc                     # ignore-scripts=true (see Tests section)
├── vercel.json                # Vercel Services config: client + server routing
├── server/
│   ├── package.json
│   ├── vercel.mjs             # Vercel Function entry (exports the Express app)
│   └── src/
│       ├── index.js           # startup, DB connect, graceful shutdown
│       ├── app.js             # Express app, sessions, static SPA, error handler
│       ├── config.js          # environment configuration
│       ├── db.js              # Mongoose connection helpers
│       ├── lib/               # errors, time (PKT), validation, event rules (+ unit tests)
│       ├── models/            # User, FestivalConfig, Event
│       ├── middleware/        # session user loading, requireRole
│       ├── routes/            # festival/public, events, auth, participant, profile
│       ├── services/          # DTOs, festival data, event catalog, password hashing
│       ├── seed/seed.js       # idempotent seed script
│       └── test/api.test.js   # API integration tests
└── client/
    ├── index.html
    ├── vite.config.js
    ├── public/favicon.svg
    └── src/
        ├── main.jsx, App.jsx, api.js, styles.css
        ├── auth/AuthContext.jsx
        ├── hooks/             # useApiResource, useDocumentTitle
        ├── lib/format.js      # fee/entries formatting, role landing, URL filter helper
        ├── components/        # Header, Footer, Layout, RequireRole, EventCard, etc.
        └── pages/             # Home, Events, EventDetails, SignIn, Register,
                               # ParticipantDashboard, MyProfile, NotFound
```
