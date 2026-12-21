export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS parents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    mobile_number TEXT NOT NULL,
    timezone TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS children (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id INTEGER NOT NULL REFERENCES parents(id),
    name TEXT NOT NULL,
    grade TEXT NOT NULL,
    city TEXT NOT NULL,
    school_name TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS mentors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    experience_years INTEGER NOT NULL,
    subjects TEXT NOT NULL,
    timezone TEXT NOT NULL,
    max_classes_per_day INTEGER NOT NULL DEFAULT 2,
    email TEXT
  );

  CREATE TABLE IF NOT EXISTS mentor_availability (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mentor_id INTEGER NOT NULL REFERENCES mentors(id),
    weekday INTEGER NOT NULL,
    local_start TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mentor_id INTEGER NOT NULL REFERENCES mentors(id),
    start_utc TEXT NOT NULL,
    end_utc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    UNIQUE (mentor_id, start_utc)
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot_id INTEGER NOT NULL UNIQUE REFERENCES slots(id),
    parent_id INTEGER NOT NULL REFERENCES parents(id),
    child_id INTEGER NOT NULL REFERENCES children(id),
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    join_link TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS slot_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id INTEGER NOT NULL REFERENCES parents(id),
    child_id INTEGER NOT NULL REFERENCES children(id),
    desired_start_utc TEXT NOT NULL,
    desired_end_utc TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    booking_id INTEGER REFERENCES bookings(id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL REFERENCES bookings(id),
    role TEXT NOT NULL,
    kind TEXT NOT NULL,
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sent_at TEXT,
    UNIQUE (booking_id, role, kind)
  );
`;
