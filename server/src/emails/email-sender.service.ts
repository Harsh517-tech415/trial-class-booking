import { Injectable, Logger } from '@nestjs/common';
import { DateTime } from 'luxon';
import { DatabaseService } from '../database/database.service';

// Sends queued emails through Resend when RESEND_API_KEY is set.
// Without the key, nothing is sent and the emails stay in the outbox.
@Injectable()
export class EmailSenderService {
  private readonly logger = new Logger(EmailSenderService.name);

  constructor(private readonly database: DatabaseService) {}

  get enabled(): boolean {
    return Boolean(process.env.RESEND_API_KEY);
  }

  async sendPending(limit = 20): Promise<number> {
    if (!this.enabled) return 0;
    const from = process.env.EMAIL_FROM || 'onboarding@resend.dev';
    const pending = this.database.db.prepare(
      `SELECT id, recipient, subject, body FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT ?`
    ).all(limit) as { id: number; recipient: string; subject: string; body: string }[];

    let sent = 0;
    for (const email of pending) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [email.recipient], subject: email.subject, text: email.body }),
      });
      if (res.ok) {
        this.database.db.prepare(`UPDATE outbox SET sent_at = ? WHERE id = ?`)
          .run(DateTime.utc().toISO({ suppressMilliseconds: true }), email.id);
        sent++;
      } else {
        // Leave it unsent so the next run retries it.
        this.logger.error(`Resend rejected email ${email.id}: ${res.status} ${await res.text()}`);
      }
    }
    return sent;
  }
}
