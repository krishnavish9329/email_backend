import rateLimit from 'express-rate-limit';
import { ErrorCode } from '../errors/error-codes';

function createRateLimitResponse(message: string) {
  return {
    success: false,
    data: null,
    error: {
      code: ErrorCode.RATE_LIMIT_EXCEEDED,
      message,
    },
  };
}

export const generalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: createRateLimitResponse('Too many requests, please try again later'),
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: createRateLimitResponse('Too many authentication attempts, please try again later'),
});

export const loginIpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: createRateLimitResponse('Too many login attempts from this IP, please try again later'),
});

export const mailboxVerifyRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: createRateLimitResponse('Too many mailbox verification attempts, please try again later'),
});
