// Run with: npm run seed. Creates the database, mentors, and slots if they are missing.
import 'reflect-metadata';
import { DatabaseService } from './database.service';
import { SlotsService } from '../slots/slots.service';

const database = new DatabaseService();
database.onModuleInit();
const result = new SlotsService(database).seedIfEmpty();
console.log(result);
database.onApplicationShutdown();
