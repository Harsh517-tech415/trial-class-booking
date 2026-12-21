# Features and Project Reference

Live app: https://trial-class-booking-production.up.railway.app

This file covers everything the project does: the parent UI, the backend, emails, deployment, setup, testing, and known limits.

---

## 1. What the system does

Parents book a free trial class with a mentor. Parents are mostly in the US and UK, and mentors are in India. Every time shows in the viewer's own time zone. The parent picks a time, and the system assigns a free mentor. If nothing is free, the parent can ask for a time, and the system matches it later.

---

## 2. Parent UI

The app is a single page with five steps. A progress bar at the top shows the current step.

| Step | Screen | What the parent does |
|---|---|---|
| 1 | **Parent details** | Enters name, email, mobile number, and time zone. Pre-filled with demo data. |
| 2 | **Verify** | Enters a one-time code. `123456` is pre-filled for testing. |
| 3 | **Child details** | Enters the child's name, grade, city, and school. Subjects load from the server. |
| 4 | **Choose a time** | Picks a class time (section 3). |
| 5 | **Done** | Sees the confirmation. The join link is emailed to the parent and mentor. |

- Times are shown in the parent's time zone, including daylight saving changes.
- Changing the time zone on step 1 updates the times shown later.

### Choose a time

- **Search my times:** open times in the next 7 days, in the parent's time zone.
- **Show all times:** every open time in the next 7 days.
- Each start time is listed once, even when several mentors are free.
- If nothing is free, the parent can **send a request** (section 5).
- The parent books a start time. The server assigns the mentor. The parent never picks a mentor.

### Review popup (for the demo)

A **Review: emails and diagrams** button sits under the progress bar. It opens a popup with two tabs.

- **Emails:** every queued email, newest first. Each card shows the recipient, role (parent or mentor), time created, subject, and body. A **Refresh** button reloads the list.
- **Diagrams:** the class diagram and the database schema. The same diagrams are in `DIAGRAMS.md`.

Both tabs also work on their own at `/#outbox` and `/#diagrams`.

### Done screen

Confirms the booking and says the join link is emailed 10 minutes before the class. Emails actually go out right away, so the wording should be checked before the demo.

---

## 3. Booking rules (server)

The server checks these in one database transaction. If a check fails, nothing is saved.

- The slot must still be open. Two parents cannot take the same slot.
- A mentor cannot have overlapping classes. Back-to-back classes are allowed.
- A mentor takes at most **2 classes per day**, counted in the mentor's time zone.
- A parent books at most **2 classes per day**, counted in the parent's time zone.
- The same child cannot book the same subject twice on the same day.
- A parent can only book children they own.

On success, the server:
- creates a join link for the booking,
- queues two emails (parent and mentor), each in that person's time zone.

---

## 4. Mentors, subjects, and slots

- 10 mentors are seeded, each with one subject.
- Each mentor has a fixed time zone (`Asia/Kolkata`).
- Mentors offer sessions at **09:00, 18:00, and 21:00 IST**, every day.
- Each slot is 45 minutes long.
- Subjects: Coding & AI, Math, Science, English.
- Each mentor has an email. For testing, all mentors use `MENTOR_TEST_EMAIL`.
- On startup, the system makes sure **at least 15 future slots are open**. This check also runs every 6 hours.

---

## 5. Requests when no time is free

- The parent gives a time window and a subject.
- The request is saved as **pending**.
- The server tries to match it right away and again every 6 hours. A match creates a booking.
- The parent sees whether the request is pending or matched.

---

## 6. Emails

- A booking queues two emails in an `outbox` table: one to the parent, one to the mentor.
- Each email shows the subject, the class time in the recipient's time zone, and the join link.
- The sender runs every 30 seconds and sends each email once. It uses **Resend**.
- With no `RESEND_API_KEY` set, emails stay in the outbox and nothing is sent.
- Resend's test mode only delivers to the account owner's address. Other addresses are rejected, and the sender retries them. Verify a sending domain before sending to real parents.

---

## 7. Backend structure

NestJS 11 on Node 20, TypeScript, CommonJS. SQLite through `better-sqlite3`.

| Module | Responsibility |
|---|---|
| `parents` | Create parents and children; list subjects |
| `slots` | Generate slots, search open times, keep 15 open, seed mentors |
| `bookings` | Book a start time; create and match requests; booking rules |
| `emails` | Outbox, queueing emails, Resend sender, outbox API |
| `database` | Opens SQLite, creates the schema, small in-place migrations |
| `common` | Time-zone helpers (Luxon), constants, error codes and their HTTP mapping |
| `app.bootstrap` | Startup seeding, slot minimum, request matching, timers |

### API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/subjects` | List of subjects |
| POST | `/api/parents` | Create a parent |
| POST | `/api/children` | Create a child for a parent |
| GET | `/api/slots?start&end&tz` | Open times in a window, one per start time |
| POST | `/api/bookings` | Book a start time for a parent, child, and subject |
| POST | `/api/requests` | Request a time window when nothing is free |
| POST | `/api/admin/generate-slots` | Generate slots now |
| GET | `/api/outbox` | Queued and sent emails, with sent time |

Errors use these codes, mapped to HTTP status: `NOT_FOUND` (404), `VALIDATION` (400), and `SLOT_TAKEN`, `MENTOR_FULL`, `MENTOR_BUSY`, `PARENT_LIMIT`, `SUBJECT_REPEAT` (409).

### Database

SQLite, with WAL mode and foreign keys on. Tables:

- `parents`, `children`
- `mentors` (includes `email`), `mentor_availability` (weekly rules)
- `slots` (open or booked, unique per mentor and start time)
- `bookings` (one per slot)
- `slot_requests` (pending, accepted, or rejected)
- `outbox` (emails, with `sent_at`)

The schema is created in code on startup. Older databases get new columns through small migrations.

### Time handling

- All instants are stored in UTC.
- Each parent and mentor stores an IANA zone name (for example `America/New_York`), not a fixed offset.
- Offsets are looked up per date, so daylight saving changes are handled.

---

## 8. Frontend structure

React 19, built with Create React App.

| File | Role |
|---|---|
| `App.js` | Step flow, progress bar, Review button, `#outbox` and `#diagrams` routes |
| `components/ParentForm.js` | Step 1 |
| `components/VerifyStep.js` | Step 2 |
| `components/ChildForm.js` | Step 3 |
| `components/TimePicker.js` | Step 4: search, all times, booking, requests |
| `components/ReviewModal.js` | Review popup with the two tabs |
| `components/OutboxView.js` | Email list |
| `components/DiagramsView.js` | Renders the diagrams with Mermaid |
| `api.js` | Calls to the backend |
| `time.js` | Time-zone helpers and the zone list |
| `demo.js` | Demo parent and child data |
| `diagrams.js` | Diagram source text |

---

## 9. Deployment

- **Platform:** Railway. The project is `trial-class-booking`.
- **Build:** one Docker image, from `Dockerfile`. Stage 1 builds the React app. Stage 2 builds the server, with the C++ tools that `better-sqlite3` needs. Stage 3 runs the server, which also serves the React build.
- **Start:** `node dist/src/main.js` on port 4000.
- **Storage:** a Railway volume is mounted at `/data`, and the database is `/data/app.db`. Data survives redeploys.
- **Deploy:** `railway up --detach`.
- **Startup:** seeds if empty, fills mentor emails, keeps 15 open slots, matches pending requests.

### Environment variables

| Name | Purpose | Where it is set |
|---|---|---|
| `PORT` | Server port (default 4000) | Dockerfile |
| `DB_FILE` | SQLite path (`/data/app.db`) | Dockerfile |
| `CLIENT_BUILD_DIR` | React build folder | Dockerfile |
| `MENTOR_TEST_EMAIL` | Email used for every mentor | Railway |
| `RESEND_API_KEY` | Turns on real email sending | Railway (secret) |
| `EMAIL_FROM` | Sender address (default `onboarding@resend.dev`) | Optional |

Secrets are never stored in the code. `.gitignore` excludes `.env` files.

---

## 10. Running it locally

```bash
cd server
npm install
npm run dev          # builds, then starts on port 4000
```

In another terminal:

```bash
cd client
npm install
npm start            # React dev server on port 3000
```

- Other commands: `npm test` (backend tests), `npm run seed` (creates the database and data if missing).
- To send real email locally, set `RESEND_API_KEY` and `MENTOR_TEST_EMAIL` for the server process.

---

## 11. Testing

- **Backend:** 25 Jest tests in `server/test/booking.spec.ts`. They cover time zones and daylight saving, slot generation, search, booking rules, requests, the 15-slot minimum, bad rules, and emails. All pass.
- **Browser:** `client/e2e/parent-flow.mjs` runs the full parent flow against a local or live URL. It uses Chrome with `BASE_URL`. It passes on the live site.

---

## 12. Repository layout

```
trial-class-booking/
├── Dockerfile, .dockerignore, .gitignore
├── README.md                 overview and start steps
├── FEATURES.md               this file
├── DECISIONS.md              design decisions (not committed yet)
├── system_design.md          system design (not committed yet)
├── DIAGRAMS.md               class and schema diagrams
├── server/                   NestJS API, database, tests
└── client/                   React app, e2e test
```

---

## 13. Known limits

These are the honest gaps. Be upfront about them in the demo.

- **Real email sending needs a verified domain.** Without one, Resend only reaches the account owner's address.
- **No login or real verification.** The code step is a demo, and `123456` always works.
- **Admin endpoints are open.** `POST /api/admin/generate-slots` needs no authentication.
- **Mentor availability is fixed in code.** A mentor portal to set hours is not built.
- **No class lists** for parents or mentors (Phase 2, not built).
- **Mentor emails are a test address.** Real mentors need their own emails.
- **Same-subject rule** covers one day only, not the whole course. This is an open decision in `DECISIONS.md`.
- **Requests match every 6 hours,** not the moment a slot opens. Also an open decision.
- **Single process.** SQLite and one server keep booking safe, but it doesn't scale to many servers.
