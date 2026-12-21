import { Injectable, Logger } from '@nestjs/common';
import { DateTime } from 'luxon';
import { DatabaseService } from '../database/database.service';
import { MENTOR_DAILY_LIMIT } from '../common/constants';
import { SLOT_MINUTES, addMinutesUtc, dayKeyInZone, localToUtc } from '../common/time';

export interface SlotOption {
  slotId: number;
  mentorId: number;
  startUtc: string;
  endUtc: string;
}

interface RuleRow {
  mentor_id: number;
  weekday: number;
  local_start: string;
  timezone: string;
}

// Owns mentor slots: creating them from availability rules, and finding the open ones.
// Mentor email address. Set MENTOR_TEST_EMAIL in the environment; the default is a placeholder.
function mentorEmail(): string {
  return process.env.MENTOR_TEST_EMAIL || 'mentor-test@example.com';
}

@Injectable()
export class SlotsService {
  private readonly logger = new Logger(SlotsService.name);

  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  // Create open slots for the next `daysAhead` days from each mentor's weekly rule.
  // UNIQUE (mentor_id, start_utc) makes repeat runs safe.
  generateSlots(options: { daysAhead?: number; today?: DateTime } = {}): number {
    const daysAhead = options.daysAhead ?? 14;
    const today = options.today ?? DateTime.utc();
    // The mentor's own zone is the only source of truth for their rules.
    const rules = this.db.prepare(
      `SELECT a.mentor_id, a.weekday, a.local_start, m.timezone AS timezone
         FROM mentor_availability a JOIN mentors m ON m.id = a.mentor_id`
    ).all() as RuleRow[];
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO slots (mentor_id, start_utc, end_utc, status) VALUES (?, ?, ?, 'open')`
    );

    let created = 0;
    this.db.transaction(() => {
      for (const rule of rules) {
        try {
          // Walk days in the MENTOR's zone so the weekday and clock time are theirs.
          const startDay = today.setZone(rule.timezone).startOf('day');
          for (let i = 0; i <= daysAhead; i++) {
            const day = startDay.plus({ days: i });
            if (day.weekday !== rule.weekday) continue;
            const startUtc = localToUtc(`${day.toISODate()}T${rule.local_start}`, rule.timezone);
            const endUtc = addMinutesUtc(startUtc, SLOT_MINUTES);
            if (insert.run(rule.mentor_id, startUtc, endUtc).changes) created++;
          }
        } catch (err) {
          // One bad rule (for example a local time that doesn't exist) must not stop every other mentor.
          this.logger.error(`Skipped a rule for mentor ${rule.mentor_id}: ${(err as Error).message}`);
        }
      }
    })();
    return created;
  }

  // Open slots that start after now.
  openFutureSlots(now: DateTime = DateTime.utc()): number {
    const nowUtc = now.toISO({ suppressMilliseconds: true }) as string;
    return (this.db.prepare(
      `SELECT COUNT(*) AS n FROM slots WHERE status = 'open' AND start_utc > ?`
    ).get(nowUtc) as { n: number }).n;
  }

  // Make sure at least `minimum` open slots exist ahead of now, widening the window until they do.
  // Used at startup so testers always find times to book.
  ensureMinimumOpenSlots(minimum = 15, now: DateTime = DateTime.utc()): number {
    let daysAhead = 14;
    let created = this.generateSlots({ daysAhead, today: now });
    while (this.openFutureSlots(now) < minimum && daysAhead < 365) {
      daysAhead += 14;
      created += this.generateSlots({ daysAhead, today: now });
    }
    return created;
  }

  // Classes a mentor already has on a mentor-local day.
  mentorLoad(mentorId: number, mentorZone: string, dayKey: string): number {
    const rows = this.db.prepare(
      `SELECT start_utc FROM slots WHERE mentor_id = ? AND status = 'booked'`
    ).all(mentorId) as { start_utc: string }[];
    return rows.filter((r) => dayKeyInZone(r.start_utc, mentorZone) === dayKey).length;
  }

  // Open slots starting in [startUtc, endUtc) whose mentor is under the daily limit.
  searchSlots(startUtc: string, endUtc: string): SlotOption[] {
    const rows = this.db.prepare(
      `SELECT s.id, s.mentor_id, s.start_utc, s.end_utc, m.timezone AS mentor_zone
         FROM slots s JOIN mentors m ON m.id = s.mentor_id
        WHERE s.status = 'open' AND s.start_utc >= ? AND s.start_utc < ?
          AND NOT EXISTS (
            SELECT 1 FROM bookings b JOIN slots bs ON bs.id = b.slot_id
             WHERE bs.mentor_id = s.mentor_id AND b.status = 'confirmed'
               AND bs.start_utc < s.end_utc AND bs.end_utc > s.start_utc
          )
        ORDER BY s.start_utc, s.mentor_id`
    ).all(startUtc, endUtc) as {
      id: number; mentor_id: number; start_utc: string; end_utc: string; mentor_zone: string;
    }[];

    return rows
      .filter((row) => {
        const day = dayKeyInZone(row.start_utc, row.mentor_zone);
        return this.mentorLoad(row.mentor_id, row.mentor_zone, day) < MENTOR_DAILY_LIMIT;
      })
      .map((row) => ({
        slotId: row.id,
        mentorId: row.mentor_id,
        startUtc: row.start_utc,
        endUtc: row.end_utc,
      }));
  }

  // Gives mentors without an email the configured address (used for testing the email outbox).
  fillMissingMentorEmails(): number {
    return this.db.prepare(`UPDATE mentors SET email = ? WHERE email IS NULL OR email = ''`)
      .run(mentorEmail()).changes;
  }

  // Fills an empty database with 10 mentors and two daily sessions each, then creates their slots.
  seedIfEmpty(): { seeded: boolean; mentors?: number; slotsCreated?: number } {
    const count = (this.db.prepare('SELECT COUNT(*) AS n FROM mentors').get() as { n: number }).n;
    if (count > 0) return { seeded: false };

    const MENTORS: [string, number, string][] = [
      ['Aarav Sharma', 6, 'Coding & AI'], ['Diya Patel', 4, 'Math'],
      ['Rohan Gupta', 5, 'Science'], ['Ananya Iyer', 3, 'English'],
      ['Kabir Mehta', 7, 'Coding & AI'], ['Meera Nair', 4, 'Math'],
      ['Vihaan Rao', 2, 'Science'], ['Isha Kapoor', 5, 'English'],
      ['Arjun Das', 6, 'Math'], ['Saanvi Reddy', 3, 'Coding & AI'],
    ];
    // Local India times, two sessions per day. Change here to adjust the schedule.
    const SESSIONS = ['18:00', '21:00'];

    const insertMentor = this.db.prepare(
      `INSERT INTO mentors (name, experience_years, subjects, timezone, max_classes_per_day, email)
       VALUES (?, ?, ?, 'Asia/Kolkata', 2, ?)`
    );
    const insertRule = this.db.prepare(
      `INSERT INTO mentor_availability (mentor_id, weekday, local_start)
       VALUES (?, ?, ?)`
    );
    this.db.transaction(() => {
      for (const [name, years, subject] of MENTORS) {
        const { lastInsertRowid } = insertMentor.run(name, years, subject, mentorEmail());
        for (let weekday = 1; weekday <= 7; weekday++) {
          for (const start of SESSIONS) insertRule.run(lastInsertRowid, weekday, start);
        }
      }
    })();
    return { seeded: true, mentors: MENTORS.length, slotsCreated: this.generateSlots() };
  }
}
