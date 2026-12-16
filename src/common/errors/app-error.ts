import { ErrorCode } from './error-codes';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode: number,
    code: ErrorCode,
    details?: unknown,
    isOperational = true,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message: string, code = ErrorCode.VALIDATION_ERROR, details?: unknown): AppError {
    return new AppError(message, 400, code, details);
  }

  static unauthorized(message: string, code = ErrorCode.UNAUTHORIZED, details?: unknown): AppError {
    return new AppError(message, 401, code, details);
  }

  static forbidden(message: string, code = ErrorCode.FORBIDDEN, details?: unknown): AppError {
    return new AppError(message, 403, code, details);
  }

  static notFound(message: string, code = ErrorCode.NOT_FOUND, details?: unknown): AppError {
    return new AppError(message, 404, code, details);
  }

  static conflict(message: string, code = ErrorCode.USER_ALREADY_EXISTS, details?: unknown): AppError {
    return new AppError(message, 409, code, details);
  }

  static tooManyRequests(
    message: string,
    code = ErrorCode.RATE_LIMIT_EXCEEDED,
    details?: unknown,
  ): AppError {
    return new AppError(message, 429, code, details);
  }

  static internal(message = 'Internal server error'): AppError {
    return new AppError(message, 500, ErrorCode.INTERNAL_SERVER_ERROR, undefined, false);
  }
}
