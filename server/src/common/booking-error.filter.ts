import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { BookingError } from './booking-error';

const STATUS_BY_CODE: Record<string, number> = {
  NOT_FOUND: HttpStatus.NOT_FOUND,
  VALIDATION: HttpStatus.BAD_REQUEST,
};

@Catch(BookingError)
export class BookingErrorFilter implements ExceptionFilter {
  catch(exception: BookingError, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    res.status(STATUS_BY_CODE[exception.code] ?? HttpStatus.CONFLICT).json({
      error: exception.code,
      message: exception.message,
    });
  }
}
