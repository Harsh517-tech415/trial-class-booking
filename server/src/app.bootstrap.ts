import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { BookingsService } from './bookings/bookings.service';
import { SlotsService } from './slots/slots.service';
import { EmailSenderService } from './emails/email-sender.service';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

// On startup: seed an empty database, keep two weeks of slots, and match pending requests.
// Repeats every six hours.
@Injectable()
export class AppBootstrap implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AppBootstrap.name);
  private timer?: NodeJS.Timeout;
  private mailTimer?: NodeJS.Timeout;

  constructor(
    private readonly slots: SlotsService,
    private readonly bookings: BookingsService,
    private readonly sender: EmailSenderService,
  ) {}

  onApplicationBootstrap(): void {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), SIX_HOURS_MS);
    // Send queued emails every 30 seconds (no-op when RESEND_API_KEY is not set).
    this.mailTimer = setInterval(() => {
      this.sender.sendPending().catch((err) => this.logger.error(`Email send failed: ${(err as Error).message}`));
    }, 30 * 1000);

  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.mailTimer) clearInterval(this.mailTimer);
  }

  private refresh(): void {
    try {
      this.slots.seedIfEmpty();
      this.slots.fillMissingMentorEmails();
      const created = this.slots.ensureMinimumOpenSlots(15);
      this.logger.log(`Slots ready: ${this.slots.openFutureSlots()} open (${created} created this run)`);
      this.bookings.fulfilPendingRequests();
    } catch (err) {
      // Log and carry on: a failed refresh must not stop the server or the next refresh.
      this.logger.error(`Refresh failed: ${(err as Error).message}`);
    }
  }
}
