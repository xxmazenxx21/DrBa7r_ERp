import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';

/**
 * multer's limits.fileSize answers 413 "File too large": an upload route with
 * @UseFilters(new FileTooLargeFilter('...')) answers 400 BAD_REQUEST field
 * `file` with its own message instead (the Excel import, the product image).
 */
@Catch(PayloadTooLargeException)
export class FileTooLargeFilter implements ExceptionFilter {
  constructor(private readonly message: string) {}

  catch(_exception: PayloadTooLargeException, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(400)
      .json(errorBody(400, this.message, ErrorCode.BAD_REQUEST, 'file'));
  }
}
