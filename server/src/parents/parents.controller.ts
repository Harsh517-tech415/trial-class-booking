import { BadRequestException, Body, Controller, Get, NotFoundException, Post } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { SUBJECTS } from '../common/constants';
import { isValidZone } from '../common/time';

interface ParentBody {
  name?: string;
  email?: string;
  mobile_number?: string;
  timezone?: string;
}

interface ChildBody {
  parent_id?: number;
  name?: string;
  grade?: string;
  city?: string;
  school_name?: string;
}

@Controller('api')
export class ParentsController {
  constructor(private readonly database: DatabaseService) {}

  @Get('subjects')
  subjects(): string[] {
    return SUBJECTS;
  }

  @Post('parents')
  createParent(@Body() body: ParentBody) {
    const { name, email, mobile_number, timezone } = body ?? {};
    if (!name || !email || !mobile_number) {
      throw new BadRequestException('Please fill in your name, email, and mobile number.');
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new BadRequestException('Please enter a valid email address.');
    }
    if (!isValidZone(timezone)) {
      throw new BadRequestException('Please choose a valid time zone.');
    }
    const result = this.database.db.prepare(
      `INSERT INTO parents (name, email, mobile_number, timezone) VALUES (?, ?, ?, ?)`
    ).run(name.trim(), email.trim(), mobile_number.trim(), timezone);
    return { id: Number(result.lastInsertRowid) };
  }

  @Post('children')
  createChild(@Body() body: ChildBody) {
    const { parent_id, name, grade, city, school_name } = body ?? {};
    if (!parent_id || !name || !grade || !city || !school_name) {
      throw new BadRequestException('Please fill in the child name, grade, city, and school.');
    }
    const parent = this.database.db.prepare(`SELECT id FROM parents WHERE id = ?`).get(parent_id);
    if (!parent) throw new NotFoundException('Parent not found.');
    const result = this.database.db.prepare(
      `INSERT INTO children (parent_id, name, grade, city, school_name) VALUES (?, ?, ?, ?, ?)`
    ).run(parent_id, name.trim(), grade.trim(), city.trim(), school_name.trim());
    return { id: Number(result.lastInsertRowid) };
  }
}
