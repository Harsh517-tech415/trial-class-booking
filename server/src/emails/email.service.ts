import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { DatabaseService } from '../database/database.service';
import { formatInZone } from '../common/time';

interface BookingEmailRow {
  booking_id: number;
  start_utc: string;
  join_link: string;
  subject: string;
  child_name: string;
  parent_name: string;
  parent_email: string;
  parent_zone: string;
  mentor_email: string;
  mentor_zone: string;
}

// Sends are stored in the `outbox` table instead of leaving the system.
// A real email provider can replace the insert in `queue` later.
@Injectable()
export class EmailService {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  // Store one email. The unique key on (booking, role, kind) means each person gets it once.
  queue(email: { bookingId: number; role: 'parent' | 'mentor'; kind: string; recipient: string; subject: string; body: string }): boolean {
    const result = this.db.prepare(
      `INSERT OR IGNORE INTO outbox (booking_id, role, kind, recipient, subject, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(email.bookingId, email.role, email.kind, email.recipient, email.subject, email.body,
      DateTime.utc().toISO({ suppressMilliseconds: true }));
    return result.changes === 1;
  }

  // Queue the join-link emails for one booking, right away. Each shows the time in its recipient's zone.
  // Called inside the booking transaction, so a failed booking sends nothing.
  queueBookingEmails(bookingId: number): number {
    const row = this.db.prepare(
      `SELECT b.id AS booking_id, s.start_utc, b.join_link, b.subject,
              c.name AS child_name, p.name AS parent_name, p.email AS parent_email, p.timezone AS parent_zone,
              m.email AS mentor_email, m.timezone AS mentor_zone
         FROM bookings b
         JOIN slots s ON s.id = b.slot_id
         JOIN parents p ON p.id = b.parent_id
         JOIN children c ON c.id = b.child_id
         JOIN mentors m ON m.id = s.mentor_id
        WHERE b.id = ?`
    ).get(bookingId) as BookingEmailRow | undefined;
    if (!row) return 0;

    const parentTime = formatInZone(row.start_utc, row.parent_zone);
    const mentorTime = formatInZone(row.start_utc, row.mentor_zone);
    let queued = 0;
    if (this.queue({
      bookingId: row.booking_id,
      role: 'parent',
      kind: 'join_link',
      recipient: row.parent_email,
      subject: `Your ${row.subject} class is booked`,
      body: `Hi ${row.parent_name}, ${row.child_name}'s ${row.subject} class is booked for ${parentTime} (your time).\nJoin link: ${row.join_link}`,
    })) queued++;
    if (this.queue({
      bookingId: row.booking_id,
      role: 'mentor',
      kind: 'join_link',
      recipient: row.mentor_email,
      subject: `Your ${row.subject} class is booked`,
      body: `Your class with ${row.child_name} (${row.subject}) is booked for ${mentorTime} (your time).\nJoin link: ${row.join_link}`,
    })) queued++;
    return queued;
  }

  listOutbox(limit = 100) {
    return this.db.prepare(
      `SELECT id, booking_id, role, kind, recipient, subject, body, created_at, sent_at
         FROM outbox ORDER BY id DESC LIMIT ?`
    ).all(limit);
  }
}
