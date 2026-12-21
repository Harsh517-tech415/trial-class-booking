# Trial Class Booking

Parents book a free trial class with a mentor. Each time is shown in the parent's own time zone. The system assigns a free mentor automatically. If no time is free, the parent can request a window, and the system matches it when a slot opens.

**Live app:** https://trial-class-booking-production.up.railway.app
- Booking: `/`
- Email outbox (queued emails): `/#outbox`
- Design diagrams: `/#diagrams`

## Tech stack

| Part | Technology |
|---|---|
| Frontend | React 19 with Create React App |
| Backend | NestJS 11 (TypeScript 5), Express platform |
| Database | SQLite through `better-sqlite3`, one file |
| Time zones | Luxon, using IANA zone names |
| Tests | Jest with ts-jest (backend), `playwright-core` with Google Chrome (browser test) |
| Deployment | Docker image on Railway, with a volume for the database |

## Database

SQLite, in one file created by the code on first start.
- Local: `server/data/app.db`
- Railway: `/data/app.db`, on a persistent volume (set by `DB_FILE`)

Tables: `parents`, `children`, `mentors`, `mentor_availability`, `slots`, `bookings`, `slot_requests`. The schema is in `server/src/database/schema.ts`.

## Folder structure

```
trial-class-booking/
├── README.md              this file
├── DECISIONS.md           major decisions, marked as mine or AI-suggested
├── system_design.md       system design: architecture, data model, flows
├── Dockerfile             one image that builds the client and runs the server
├── server/                NestJS API
│   ├── src/
│   │   ├── main.ts              starts the app, serves the React build
│   │   ├── app.module.ts        wires the modules together
│   │   ├── app.bootstrap.ts     startup seeding and the six-hour refresh
│   │   ├── parents/             parent and child endpoints, subject list
│   │   ├── slots/               slot generation, search, mentor daily count
│   │   ├── bookings/            booking rules, requests, request matching
│   │   ├── database/            SQLite connection, schema, seed script
│   │   └── common/              time helpers, constants, error type and filter
│   └── test/booking.spec.ts     backend rule tests
└── client/                React app
    ├── src/
    │   ├── App.js               the booking steps
    │   ├── components/          ParentForm, VerifyStep, ChildForm, TimePicker
    │   ├── api.js               all calls to the backend
    │   ├── time.js              browser-side time helpers
    │   └── demo.js              dummy values that pre-fill the forms
    └── e2e/parent-flow.mjs      browser test of the parent flow
```

## Start the service

Requires Node 20 or later.

```bash
# 1. Backend (port 4000). Creates the database and sample mentors on first start.
cd server
npm install
npm run build
npm start
```

```bash
# 2. Frontend (port 3000), in a second terminal.
cd client
npm install
npm start
```

Open http://localhost:3000. The demo verification code is `123456`.

To run the tests:

```bash
cd server && npm test
```

## Assumptions and decisions

- **Join links are sent when a booking is made,** not 10 minutes before class. This keeps the first version small.
- **Class lists for parents and mentors are out of scope** for this version.
- **Classes last 45 minutes.** This is an assumption, based on Codeyoung's blog. Their booking page says one hour.
- **Email is sent through Resend** once an API key is set. Resend's test mode only delivers to the account owner's address.

## Documents

- **`DECISIONS.md`** lists the major decisions I made for this project, with the reason for each.
- **`system_design.md`** describes the system: scope, architecture, data model, booking and request flows, time handling, and trade-offs.
