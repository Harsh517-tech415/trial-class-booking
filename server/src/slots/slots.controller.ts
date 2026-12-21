import { BadRequestException, Controller, Get, Post, Query } from '@nestjs/common';
import { isValidZone, localToUtc } from '../common/time';
import { SlotsService } from './slots.service';

@Controller('api')
export class SlotsController {
  constructor(private readonly slots: SlotsService) {}

  // Parent searches a local window in their zone. Returns one entry per start time;
  // the system picks the mentor when the parent books.
  @Get('slots')
  search(@Query('start') start?: string, @Query('end') end?: string, @Query('tz') tz?: string) {
    if (!isValidZone(tz) || !start || !end) {
      throw new BadRequestException('Please give a start time, an end time, and a valid time zone.');
    }
    const startUtc = localToUtc(start, tz);
    const endUtc = localToUtc(end, tz);
    if (endUtc <= startUtc) {
      throw new BadRequestException('The end time must be after the start time.');
    }
    const seen = new Set<string>();
    const times: { startUtc: string; endUtc: string }[] = [];
    for (const s of this.slots.searchSlots(startUtc, endUtc)) {
      if (seen.has(s.startUtc)) continue;
      seen.add(s.startUtc);
      times.push({ startUtc: s.startUtc, endUtc: s.endUtc });
    }
    return { times };
  }

  @Post('admin/generate-slots')
  generate() {
    return { created: this.slots.generateSlots() };
  }
}
