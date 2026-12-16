import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../../config/env';
import { logger } from '../logger/logger';
import { AppError } from './app-error';
import { ErrorCode } from './error-codes';

export interface ApiResponse<T = unknown> {
  success: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
}

export function sendSuccess<T>(res: Response, data: T, statusCode = 200): Response {
  const payload: ApiResponse<T> = {
    success: true,
    data,
    error: null,
  };
  return res.status(statusCode).json(payload);
}

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  const requestId = req.requestId;

  if (err instanceof AppError) {
    if (!err.isOperational) {
      logger.error({ err, requestId }, 'Non-operational AppError');
    } else {
      logger.warn({ code: err.code, message: err.message, requestId }, 'Operational AppError');
    }

    const payload: ApiResponse<null> = {
      success: false,
      data: null,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
        ...(env.NODE_ENV !== 'production' && !err.isOperational ? { stack: err.stack } : {}),
      },
    };
    return res.status(err.statusCode).json(payload);
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    logger.warn({ details, requestId }, 'Zod validation error');

    const payload: ApiResponse<null> = {
      success: false,
      data: null,
      error: {
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details,
      },
    };
    return res.status(400).json(payload);
  }

  logger.error({ err, requestId }, 'Unhandled error');

  const payload: ApiResponse<null> = {
    success: false,
    data: null,
    error: {
      code: ErrorCode.INTERNAL_SERVER_ERROR,
      message: env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
      ...(env.NODE_ENV !== 'production' ? { details: { stack: err.stack } } : {}),
    },
  };

  return res.status(500).json(payload);
}
