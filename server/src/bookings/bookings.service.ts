import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { DatabaseService } from '../database/database.service';
import { BookingError } from '../common/booking-error';
import { MENTOR_DAILY_LIMIT, PARENT_DAILY_LIMIT } from '../common/constants';
import { dayKeyInZone, nowUtcIso } from '../common/time';
import { SlotsService } from '../slots/slots.service';
import { EmailService } from '../emails/email.service';

export interface BookingResult {
  bookingId: number;
  slotId: number;
  startUtc: string;
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly slots: SlotsService,
    private readonly emails: EmailService,
  ) {}

  private get db() {
    return this.database.db;
  }

  // Book one slot. Every rule is checked inside one transaction.
  bookSlot(input: { slotId: number; parentId: number; childId: number; subject: string }): BookingResult {
    const { slotId, parentId, childId, subject } = input;
    return this.db.transaction((): BookingResult => {
      const parent = this.db.prepare(`SELECT id, timezone FROM parents WHERE id = ?`).get(parentId) as
        | { id: number; timezone: string } | undefined;
      if (!parent) throw new BookingError('NOT_FOUND', 'Parent not found.');

      const child = this.db.prepare(`SELECT id FROM children WHERE id = ? AND parent_id = ?`).get(childId, parentId);
      if (!child) throw new BookingError('NOT_FOUND', 'Child not found for this parent.');

      const slot = this.db.prepare(
        `SELECT s.id, s.mentor_id, s.start_utc, s.end_utc, s.status, m.timezone AS mentor_zone
           FROM slots s JOIN mentors m ON m.id = s.mentor_id WHERE s.id = ?`
      ).get(slotId) as
        | { id: number; mentor_id: number; start_utc: string; end_utc: string; status: string; mentor_zone: string } | undefined;
      if (!slot) throw new BookingError('NOT_FOUND', 'That time slot does not exist.');
      if (slot.status !== 'open') {
        throw new BookingError('SLOT_TAKEN', 'Sorry, that time was just taken. Please pick another.');
      }

      // Mentor limit: per mentor-local day.
      const mentorDay = dayKeyInZone(slot.start_utc, slot.mentor_zone);
      if (this.slots.mentorLoad(slot.mentor_id, slot.mentor_zone, mentorDay) >= MENTOR_DAILY_LIMIT) {
        throw new BookingError('MENTOR_FULL', 'This mentor has no classes left that day.');
      }

      // A mentor can be in only one class at a time. Two classes overlap when each starts before the other ends.
      // A class ending exactly when the next one starts is fine.
      const overlap = this.db.prepare(
        `SELECT b.id FROM bookings b JOIN slots s ON s.id = b.slot_id
          WHERE s.mentor_id = ? AND b.status = 'confirmed'
            AND s.start_utc < ? AND s.end_utc > ?`
      ).get(slot.mentor_id, slot.end_utc, slot.start_utc);
      if (overlap) {
        throw new BookingError('MENTOR_BUSY', 'This mentor is already in a class at that time.');
      }

      // Parent limit: per parent-local day.
      const parentDay = dayKeyInZone(slot.start_utc, parent.timezone);
      const parentBookings = this.db.prepare(
        `SELECT s.start_utc FROM bookings b JOIN slots s ON s.id = b.slot_id
          WHERE b.parent_id = ? AND b.status = 'confirmed'`
      ).all(parentId) as { start_utc: string }[];
      const parentCount = parentBookings.filter((b) => dayKeyInZone(b.start_utc, parent.timezone) === parentDay).length;
      if (parentCount >= PARENT_DAILY_LIMIT) {
        throw new BookingError('PARENT_LIMIT', 'You can book at most 2 classes in one day.');
      }

      // Subject rule (requirement 14): the same child cannot book the same subject twice on one day.
      const sameSubject = this.db.prepare(
        `SELECT s.start_utc FROM bookings b JOIN slots s ON s.id = b.slot_id
          WHERE b.child_id = ? AND b.subject = ? AND b.status = 'confirmed'`
      ).all(childId, subject) as { start_utc: string }[];
      if (sameSubject.some((b) => dayKeyInZone(b.start_utc, parent.timezone) === parentDay)) {
        throw new BookingError('SUBJECT_REPEAT', `This child already has a ${subject} class booked that day.`);
      }

      // Claim the slot. The WHERE clause fails the claim if another booking got there first.
      const claimed = this.db.prepare(`UPDATE slots SET status = 'booked' WHERE id = ? AND status = 'open'`).run(slotId);
      if (claimed.changes !== 1) {
        throw new BookingError('SLOT_TAKEN', 'Sorry, that time was just taken. Please pick another.');
      }

      const result = this.db.prepare(
        `INSERT INTO bookings (slot_id, parent_id, child_id, subject, status, join_link, created_at)
         VALUES (?, ?, ?, ?, 'confirmed', ?, ?)`
      ).run(slotId, parentId, childId, subject, `https://example.com/join/${slotId}`, nowUtcIso());

      const bookingId = Number(result.lastInsertRowid);
      this.emails.queueBookingEmails(bookingId); // same transaction: a failed booking sends nothing
      return { bookingId, slotId, startUtc: slot.start_utc };
    })();
  }

  // Book a start time without naming a mentor: try each free mentor for that time.
  bookAtTime(input: { startUtc: string; parentId: number; childId: number; subject: string }): BookingResult {
    const endUtc = DateTime.fromISO(input.startUtc, { zone: 'utc' }).plus({ seconds: 1 }).toISO({ suppressMilliseconds: true }) as string;
    const candidates = this.slots.searchSlots(input.startUtc, endUtc);
    let lastError = new BookingError('SLOT_TAKEN', 'No mentor is free at that time.');
    for (const candidate of candidates) {
      try {
        return this.bookSlot({ slotId: candidate.slotId, parentId: input.parentId, childId: input.childId, subject: input.subject });
      } catch (err) {
        if (!(err instanceof BookingError)) throw err;
        // Parent-side rules fail for every mentor, so stop early.
        if (err.code !== 'SLOT_TAKEN' && err.code !== 'MENTOR_FULL' && err.code !== 'MENTOR_BUSY') throw err;
        lastError = err;
      }
    }
    throw lastError;
  }

  // Store a request for a window with no free slot.
  createRequest(input: { parentId: number; childId: number; desiredStartUtc: string; desiredEndUtc: string; subject: string }): number {
    if (input.desiredEndUtc <= input.desiredStartUtc) {
      throw new BookingError('VALIDATION', 'The end time must be after the start time.');
    }
    const child = this.db.prepare(`SELECT id FROM children WHERE id = ? AND parent_id = ?`).get(input.childId, input.parentId);
    if (!child) throw new BookingError('NOT_FOUND', 'Child not found for this parent.');
    const result = this.db.prepare(
      `INSERT INTO slot_requests (parent_id, child_id, desired_start_utc, desired_end_utc, subject, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?)`
    ).run(input.parentId, input.childId, input.desiredStartUtc, input.desiredEndUtc, input.subject, nowUtcIso());
    return Number(result.lastInsertRowid);
  }

  // Match pending requests to free slots in their window. Returns how many were matched.
  fulfilPendingRequests(): number {
    const pending = this.db.prepare(`SELECT * FROM slot_requests WHERE status = 'pending' ORDER BY id`).all() as {
      id: number; parent_id: number; child_id: number; desired_start_utc: string; desired_end_utc: string; subject: string;
    }[];
    let matched = 0;
    for (const req of pending) {
      for (const option of this.slots.searchSlots(req.desired_start_utc, req.desired_end_utc)) {
        try {
          const booking = this.bookSlot({ slotId: option.slotId, parentId: req.parent_id, childId: req.child_id, subject: req.subject });
          this.db.prepare(`UPDATE slot_requests SET status = 'accepted', booking_id = ? WHERE id = ?`).run(booking.bookingId, req.id);
          matched++;
          break;
        } catch (err) {
          if (!(err instanceof BookingError)) throw err;
          // The slot or a limit changed; try the next option.
        }
      }
    }
    return matched;
  }

  requestStatus(requestId: number): string {
    return (this.db.prepare(`SELECT status FROM slot_requests WHERE id = ?`).get(requestId) as { status: string }).status;
  }
}
