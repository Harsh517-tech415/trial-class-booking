import { DateTime } from 'luxon';

export const SLOT_MINUTES = 45;

export function isValidZone(zone: unknown): zone is string {
  return typeof zone === 'string' && DateTime.now().setZone(zone).isValid;
}

// Wall-clock time in a named zone -> UTC ISO string. The offset comes from the zone rules for that date, so DST is handled.
export function localToUtc(localDateTime: string, zone: string): string {
  const dt = DateTime.fromISO(localDateTime, { zone });
  if (!dt.isValid) {
    throw new Error(`Invalid local time "${localDateTime}" in zone ${zone}`);
  }
  return dt.toUTC().toISO({ suppressMilliseconds: true }) as string;
}

// Stored UTC instant -> readable text in a zone. Used by tests and the server side only.
export function formatInZone(utcIso: string, zone: string): string {
  return DateTime.fromISO(utcIso, { zone: 'utc' })
    .setZone(zone)
    .toFormat('ccc d LLL yyyy, h:mm a ZZZZ');
}

// The calendar day ("YYYY-MM-DD") an instant falls on, in a given zone.
export function dayKeyInZone(utcIso: string, zone: string): string {
  return DateTime.fromISO(utcIso, { zone: 'utc' }).setZone(zone).toISODate() as string;
}

export function addMinutesUtc(utcIso: string, minutes: number): string {
  return DateTime.fromISO(utcIso, { zone: 'utc' })
    .plus({ minutes })
    .toISO({ suppressMilliseconds: true }) as string;
}

export function nowUtcIso(): string {
  return DateTime.utc().toISO({ suppressMilliseconds: true }) as string;
}
