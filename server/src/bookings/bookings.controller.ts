import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { isValidZone, localToUtc } from '../common/time';
import { BookingsService } from './bookings.service';

interface BookingBody {
  start_utc?: string;
  parent_id?: number;
  child_id?: number;
  subject?: string;
}

interface RequestBody {
  parent_id?: number;
  child_id?: number;
  start?: string;
  end?: string;
  tz?: string;
  subject?: string;
}

@Controller('api')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  // The parent picks a time; the system picks a free mentor for it.
  @Post('bookings')
  book(@Body() body: BookingBody) {
    const { start_utc, parent_id, child_id, subject } = body ?? {};
    if (!start_utc || !parent_id || !child_id || !subject) {
      throw new BadRequestException('Please pick a time and make sure the child and subject are set.');
    }
    return this.bookings.bookAtTime({ startUtc: start_utc, parentId: parent_id, childId: child_id, subject });
  }

  // No free slot: store the request and try to match it straight away.
  @Post('requests')
  request(@Body() body: RequestBody) {
    const { parent_id, child_id, start, end, tz, subject } = body ?? {};
    if (!parent_id || !child_id || !start || !end || !subject || !isValidZone(tz)) {
      throw new BadRequestException('Please give the time window, time zone, child, and subject.');
    }
    const requestId = this.bookings.createRequest({
      parentId: parent_id,
      childId: child_id,
      desiredStartUtc: localToUtc(start, tz),
      desiredEndUtc: localToUtc(end, tz),
      subject,
    });
    const matched = this.bookings.fulfilPendingRequests();
    return { requestId, status: this.bookings.requestStatus(requestId), matchedNow: matched > 0 };
  }
}
