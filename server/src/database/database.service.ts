import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import * as path from 'path';
import Database from 'better-sqlite3';
import { SCHEMA } from './schema';

// Owns the SQLite connection. Other services use `db` and never open their own.
@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  db!: Database.Database;

  onModuleInit(): void {
    this.open(process.env.DB_FILE ?? path.join(process.cwd(), 'data', 'app.db'));
  }

  open(file: string): void {
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(SCHEMA);
    // Databases created before the email feature lack the mentor email column. Add it once.
    const columns = (this.db.prepare('PRAGMA table_info(mentors)').all() as { name: string }[]).map((c) => c.name);
    if (!columns.includes('email')) {
      this.db.exec('ALTER TABLE mentors ADD COLUMN email TEXT');
    }
    const outboxColumns = (this.db.prepare('PRAGMA table_info(outbox)').all() as { name: string }[]).map((c) => c.name);
    if (!outboxColumns.includes('sent_at')) {
      this.db.exec('ALTER TABLE outbox ADD COLUMN sent_at TEXT');
    }
    // A mentor's zone lives only on the mentors table, so drop the duplicate column from older databases.
    const availability = (this.db.prepare('PRAGMA table_info(mentor_availability)').all() as { name: string }[]).map((c) => c.name);
    if (availability.includes('timezone')) {
      this.db.exec('ALTER TABLE mentor_availability DROP COLUMN timezone');
    }
  }

  onApplicationShutdown(): void {
    this.db?.close();
  }
}
