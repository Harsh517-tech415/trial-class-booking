import { DateTime } from 'luxon';
import { DatabaseService } from '../src/database/database.service';
import { SlotsService } from '../src/slots/slots.service';
import { BookingsService } from '../src/bookings/bookings.service';
import { EmailService } from '../src/emails/email.service';
import { BookingError } from '../src/common/booking-error';
import { localToUtc, formatInZone, dayKeyInZone } from '../src/common/time';

const FIXED_TODAY = DateTime.fromISO('2026-03-01T00:00:00Z');
const SESSIONS = ['09:00', '18:00', '21:00']; // India time; three sessions so the mentor limit can be reached

let database: DatabaseService;
let slots: SlotsService;
let bookings: BookingsService;
let mentorA: number;
let mentorB: number;

// Runs fn and returns the BookingError code it throws, or undefined.
function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof BookingError ? err.code : 'OTHER';
  }
}

function db() {
  return database.db;
}

function addMentor(name: string): number {
  const { lastInsertRowid } = db().prepare(
    `INSERT INTO mentors (name, experience_years, subjects, timezone, email) VALUES (?, 3, 'Math', 'Asia/Kolkata', 'mentor@example.com')`
  ).run(name);
  for (let weekday = 1; weekday <= 7; weekday++) {
    for (const start of SESSIONS) {
      db().prepare(
        `INSERT INTO mentor_availability (mentor_id, weekday, local_start) VALUES (?, ?, ?)`
      ).run(lastInsertRowid, weekday, start);
    }
  }
  return Number(lastInsertRowid);
}

function addParent(zone = 'America/New_York', name = 'P'): number {
  const { lastInsertRowid } = db().prepare(
    `INSERT INTO parents (name, email, mobile_number, timezone) VALUES (?, 'p@example.com', '9999999999', ?)`
  ).run(name, zone);
  return Number(lastInsertRowid);
}

function addChild(parentId: number): number {
  const { lastInsertRowid } = db().prepare(
    `INSERT INTO children (parent_id, name, grade, city, school_name) VALUES (?, 'C', '5', 'Pune', 'School')`
  ).run(parentId);
  return Number(lastInsertRowid);
}

function slotAt(mentorId: number, startUtc: string): { id: number } {
  return db().prepare(`SELECT id FROM slots WHERE mentor_id = ? AND start_utc = ?`).get(mentorId, startUtc) as { id: number };
}

beforeEach(() => {
  database = new DatabaseService();
  database.open(':memory:');
  slots = new SlotsService(database);
  bookings = new BookingsService(database, slots, new EmailService(database));
  mentorA = addMentor('Mentor A');
  mentorB = addMentor('Mentor B');
  slots.generateSlots({ daysAhead: 20, today: FIXED_TODAY });
});

afterEach(() => {
  database.onApplicationShutdown();
});

test('DST: the same 9:00 AM New York time maps to a different UTC hour before and after the clock change', () => {
  expect(localToUtc('2026-03-02T09:00', 'America/New_York')).toBe('2026-03-02T14:00:00Z'); // EST
  expect(localToUtc('2026-03-09T09:00', 'America/New_York')).toBe('2026-03-09T13:00:00Z'); // EDT
});

test('display: a stored UTC instant shows the viewer local time', () => {
  expect(formatInZone('2026-03-09T13:00:00Z', 'America/New_York')).toMatch(/9:00 AM/);
});

test('slots come from the mentor rule and are not duplicated', () => {
  const before = (db().prepare('SELECT COUNT(*) AS n FROM slots').get() as { n: number }).n;
  expect(before).toBeGreaterThan(0);
  expect(slots.generateSlots({ daysAhead: 20, today: FIXED_TODAY })).toBe(0);
  expect((db().prepare('SELECT COUNT(*) AS n FROM slots').get() as { n: number }).n).toBe(before);
});

test('search returns only open slots inside the window, in UTC order', () => {
  const found = slots.searchSlots(
    localToUtc('2026-03-02T00:00', 'America/New_York'),
    localToUtc('2026-03-03T00:00', 'America/New_York'),
  );
  expect(found.length).toBeGreaterThan(0);
  for (let i = 1; i < found.length; i++) {
    expect(found[i - 1].startUtc <= found[i].startUtc).toBe(true);
  }
});

test('booking succeeds and marks the slot booked', () => {
  const parentId = addParent();
  const slot = slotAt(mentorA, '2026-03-02T03:30:00Z');
  const result = bookings.bookSlot({ slotId: slot.id, parentId, childId: addChild(parentId), subject: 'Math' });
  expect(result.bookingId).toBeTruthy();
  expect((db().prepare('SELECT status FROM slots WHERE id = ?').get(slot.id) as { status: string }).status).toBe('booked');
});

test('a slot can be booked only once (no double booking)', () => {
  const slot = slotAt(mentorA, '2026-03-02T03:30:00Z');
  const p1 = addParent('America/New_York', 'A');
  const p2 = addParent('Europe/London', 'B');
  bookings.bookSlot({ slotId: slot.id, parentId: p1, childId: addChild(p1), subject: 'Math' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slot.id, parentId: p2, childId: addChild(p2), subject: 'Science' }))).toBe('SLOT_TAKEN');
});

test('a mentor takes at most two classes per day', () => {
  const s1 = slotAt(mentorA, '2026-03-02T03:30:00Z'); // 9:00 AM IST
  const s2 = slotAt(mentorA, '2026-03-02T12:30:00Z'); // 6:00 PM IST
  const s3 = slotAt(mentorA, '2026-03-02T15:30:00Z'); // 9:00 PM IST
  const [p1, p2, p3] = ['A', 'B', 'C'].map((n) => addParent('Europe/London', n));
  bookings.bookSlot({ slotId: s1.id, parentId: p1, childId: addChild(p1), subject: 'Math' });
  bookings.bookSlot({ slotId: s2.id, parentId: p2, childId: addChild(p2), subject: 'Science' });
  expect(codeOf(() => bookings.bookSlot({ slotId: s3.id, parentId: p3, childId: addChild(p3), subject: 'English' }))).toBe('MENTOR_FULL');
});

test('a mentor cannot be in two overlapping classes', () => {
  // Add a 45-minute slot for mentor A that starts 15 minutes into the 9:00 AM class.
  db().prepare(`INSERT INTO slots (mentor_id, start_utc, end_utc, status) VALUES (?, '2026-03-02T03:45:00Z', '2026-03-02T04:30:00Z', 'open')`).run(mentorA);
  const p1 = addParent('Europe/London', 'Overlap1');
  const p2 = addParent('Europe/London', 'Overlap2');
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId: p1, childId: addChild(p1), subject: 'Math' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:45:00Z').id, parentId: p2, childId: addChild(p2), subject: 'Science' })))
    .toBe('MENTOR_BUSY');
});

test('a mentor can start a class the moment the previous one ends', () => {
  // 03:30 + 45 minutes = 04:15, so a class starting at 04:15 does not overlap.
  db().prepare(`INSERT INTO slots (mentor_id, start_utc, end_utc, status) VALUES (?, '2026-03-02T04:15:00Z', '2026-03-02T05:00:00Z', 'open')`).run(mentorA);
  const p1 = addParent('Europe/London', 'Back1');
  const p2 = addParent('Europe/London', 'Back2');
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId: p1, childId: addChild(p1), subject: 'Math' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T04:15:00Z').id, parentId: p2, childId: addChild(p2), subject: 'Science' })))
    .toBeUndefined();
});

test('a parent cannot book more than two classes in one day', () => {
  const parentId = addParent('Europe/London', 'Busy');
  const childId = addChild(parentId);
  // All on London day 2 March, with two different mentors so the mentor limit is not the cause.
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId, childId, subject: 'Math' });
  bookings.bookSlot({ slotId: slotAt(mentorB, '2026-03-02T12:30:00Z').id, parentId, childId, subject: 'Science' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T15:30:00Z').id, parentId, childId, subject: 'English' }))).toBe('PARENT_LIMIT');
});

test('the same child cannot book the same subject twice on one day', () => {
  const parentId = addParent('Europe/London', 'Repeat');
  const childId = addChild(parentId);
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId, childId, subject: 'Math' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slotAt(mentorB, '2026-03-02T12:30:00Z').id, parentId, childId, subject: 'Math' }))).toBe('SUBJECT_REPEAT');
});

test('the same child can book the same subject on another day', () => {
  const parentId = addParent('Europe/London', 'NextDay');
  const childId = addChild(parentId);
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId, childId, subject: 'Math' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slotAt(mentorB, '2026-03-03T03:30:00Z').id, parentId, childId, subject: 'Math' }))).toBeUndefined();
});

test('a sibling of the same parent can take the same subject that day', () => {
  const parentId = addParent('Europe/London', 'Siblings');
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId, childId: addChild(parentId), subject: 'Math' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slotAt(mentorB, '2026-03-02T12:30:00Z').id, parentId, childId: addChild(parentId), subject: 'Math' }))).toBeUndefined();
});

test('a child must belong to the booking parent', () => {
  const owner = addParent('Europe/London', 'Owner');
  const other = addParent('Europe/London', 'Other');
  expect(codeOf(() => bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId: owner, childId: addChild(other), subject: 'Math' }))).toBe('NOT_FOUND');
});

test('booking by time assigns a free mentor automatically', () => {
  const parentId = addParent('Europe/London', 'Auto');
  const result = bookings.bookAtTime({ startUtc: '2026-03-02T03:30:00Z', parentId, childId: addChild(parentId), subject: 'Math' });
  const booked = db().prepare('SELECT mentor_id, start_utc FROM slots WHERE id = ?').get(result.slotId) as { mentor_id: number; start_utc: string };
  expect(booked.start_utc).toBe('2026-03-02T03:30:00Z');
  expect([mentorA, mentorB]).toContain(booked.mentor_id);
});

test('booking by time moves to the second mentor when the first is full', () => {
  for (const [time, subj] of [['2026-03-02T12:30:00Z', 'Science'], ['2026-03-02T15:30:00Z', 'English']] as const) {
    const p = addParent('Europe/London', subj);
    bookings.bookSlot({ slotId: slotAt(mentorA, time).id, parentId: p, childId: addChild(p), subject: subj });
  }
  const parentId = addParent('Europe/London', 'Second');
  const result = bookings.bookAtTime({ startUtc: '2026-03-02T03:30:00Z', parentId, childId: addChild(parentId), subject: 'Math' });
  expect((db().prepare('SELECT mentor_id FROM slots WHERE id = ?').get(result.slotId) as { mentor_id: number }).mentor_id).toBe(mentorB);
});

test('a request with no free slot stays pending, then is matched when a slot opens', () => {
  const parentId = addParent('Europe/London', 'Waiter');
  const childId = addChild(parentId);
  const requestId = bookings.createRequest({
    parentId, childId,
    desiredStartUtc: '2030-06-01T00:00:00Z',
    desiredEndUtc: '2030-06-02T00:00:00Z',
    subject: 'English',
  });
  expect(bookings.fulfilPendingRequests()).toBe(0);
  expect(bookings.requestStatus(requestId)).toBe('pending');

  slots.generateSlots({ daysAhead: 3, today: DateTime.fromISO('2030-05-31T00:00:00Z') });
  expect(bookings.fulfilPendingRequests()).toBe(1);
  expect(bookings.requestStatus(requestId)).toBe('accepted');
});

test('day keys follow the zone they are asked in', () => {
  // 03:30 UTC on 2 March is still 2 March in London, but 9:00 AM on 2 March in India.
  expect(dayKeyInZone('2026-03-02T03:30:00Z', 'Europe/London')).toBe('2026-03-02');
  expect(dayKeyInZone('2026-03-02T03:30:00Z', 'Asia/Kolkata')).toBe('2026-03-02');
  expect(dayKeyInZone('2026-03-02T03:30:00Z', 'America/New_York')).toBe('2026-03-01');
});

test('a request must use a child of that parent', () => {
  const owner = addParent('Europe/London', 'Req owner');
  const other = addParent('Europe/London', 'Req other');
  expect(codeOf(() => bookings.createRequest({
    parentId: owner, childId: addChild(other),
    desiredStartUtc: '2030-06-01T00:00:00Z', desiredEndUtc: '2030-06-02T00:00:00Z', subject: 'Math',
  }))).toBe('NOT_FOUND');
});

test('a request window must end after it starts', () => {
  const parentId = addParent('Europe/London', 'Req window');
  expect(codeOf(() => bookings.createRequest({
    parentId, childId: addChild(parentId),
    desiredStartUtc: '2030-06-02T00:00:00Z', desiredEndUtc: '2030-06-01T00:00:00Z', subject: 'Math',
  }))).toBe('VALIDATION');
});

test('search hides a slot that overlaps a booked class for the same mentor', () => {
  db().prepare(`INSERT INTO slots (mentor_id, start_utc, end_utc, status) VALUES (?, '2026-03-02T03:45:00Z', '2026-03-02T04:30:00Z', 'open')`).run(mentorA);
  const parentId = addParent('Europe/London', 'Search overlap');
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId, childId: addChild(parentId), subject: 'Math' });
  const found = slots.searchSlots('2026-03-02T03:00:00Z', '2026-03-02T05:00:00Z');
  expect(found.some((s) => s.startUtc === '2026-03-02T03:45:00Z' && s.mentorId === mentorA)).toBe(false);
});

test('startup keeps at least 15 open future slots', () => {
  // Use an empty window far from the seeded dates, so only the minimum rule matters.
  const future = DateTime.fromISO('2032-01-01T00:00:00Z');
  slots.ensureMinimumOpenSlots(15, future);
  expect(slots.openFutureSlots(future)).toBeGreaterThanOrEqual(15);
});

test('one bad availability rule does not stop slots for other mentors', () => {
  const broken = addMentor('Broken zone');
  db().prepare(`UPDATE mentors SET timezone = 'Not/A_Zone' WHERE id = ?`).run(broken);
  const before = (db().prepare('SELECT COUNT(*) AS n FROM slots').get() as { n: number }).n;
  expect(() => slots.generateSlots({ daysAhead: 3, today: DateTime.fromISO('2030-01-01T00:00:00Z') })).not.toThrow();
  expect((db().prepare('SELECT COUNT(*) AS n FROM slots').get() as { n: number }).n).toBeGreaterThan(before);
  expect((db().prepare('SELECT COUNT(*) AS n FROM slots WHERE mentor_id = ?').get(broken) as { n: number }).n).toBe(0);
});

test('booking queues the join-link emails at once, each in the recipient\'s own zone', () => {
  const parentId = addParent('Europe/London', 'Mail parent');
  bookings.bookSlot({ slotId: slotAt(mentorA, '2026-03-02T03:30:00Z').id, parentId, childId: addChild(parentId), subject: 'Math' });
  const rows = db().prepare(`SELECT role, recipient, body FROM outbox ORDER BY role`).all() as { role: string; recipient: string; body: string }[];
  expect(rows).toHaveLength(2);
  const parent = rows.find((r) => r.role === 'parent')!;
  const mentor = rows.find((r) => r.role === 'mentor')!;
  expect(parent.recipient).toBe('p@example.com');
  expect(parent.body).toMatch(/3:30 AM/); // London, GMT
  expect(mentor.recipient).toBe('mentor@example.com');
  expect(mentor.body).toMatch(/9:00 AM/); // India
});

test('a failed booking queues no emails', () => {
  const first = addParent('Europe/London', 'First');
  const second = addParent('Europe/London', 'Second');
  const slot = slotAt(mentorA, '2026-03-02T03:30:00Z').id;
  bookings.bookSlot({ slotId: slot, parentId: first, childId: addChild(first), subject: 'Math' });
  expect(codeOf(() => bookings.bookSlot({ slotId: slot, parentId: second, childId: addChild(second), subject: 'Science' })))
    .toBe('SLOT_TAKEN');
  expect((db().prepare('SELECT COUNT(*) AS n FROM outbox').get() as { n: number }).n).toBe(2);
});
