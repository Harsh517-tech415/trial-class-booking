// A business-rule failure the user can understand. A filter turns it into an HTTP response.
export type BookingErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'SLOT_TAKEN'
  | 'MENTOR_FULL'
  | 'MENTOR_BUSY'
  | 'PARENT_LIMIT'
  | 'SUBJECT_REPEAT';

export class BookingError extends Error {
  constructor(public readonly code: BookingErrorCode, message: string) {
    super(message);
    this.name = 'BookingError';
  }
}
