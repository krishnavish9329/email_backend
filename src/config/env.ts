import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const booleanStringSchema = z
  .enum(['true', 'false'])
  .default('false')
  .transform((val) => val === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGINS: z
    .string()
    .optional()
    .default('')
    .transform((val) =>
      val
        .split(',')
        .map((s) => s.trim().replace(/\/+$/, ''))
        .filter(Boolean),
    ),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_ACCESS_SECRET: z
    .string()
    .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters')
    .default('dev_access_secret_change_me_in_production'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16, 'JWT_REFRESH_SECRET must be at least 16 characters')
    .default('dev_refresh_secret_change_me_in_production'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  LOGIN_PASSPHRASE: z.string().min(1).default('login_key_smpp_key'),
  LEGACY_QUERY_LOGIN: booleanStringSchema,

  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: booleanStringSchema,
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().min(1).default('Email Client <no-reply@emailclient.local>'),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  MAILBOX_KEYS: z
    .string()
    .min(1, 'MAILBOX_KEYS is required')
    .transform((raw, ctx): Record<string, string> => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(raw);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'MAILBOX_KEYS must be valid JSON',
        });
        return z.NEVER;
      }

      if (
        typeof parsedJson !== 'object' ||
        parsedJson === null ||
        Array.isArray(parsedJson) ||
        Object.keys(parsedJson).length === 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'MAILBOX_KEYS must be a non-empty JSON object mapping version to base64 key',
        });
        return z.NEVER;
      }

      const keyMap: Record<string, string> = {};
      for (const [version, value] of Object.entries(parsedJson)) {
        if (!version.trim() || typeof value !== 'string') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `MAILBOX_KEYS["${version}"] must be a base64 string`,
          });
          return z.NEVER;
        }
        const decoded = Buffer.from(value, 'base64');
        if (decoded.length !== 32) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `MAILBOX_KEYS["${version}"] must decode to exactly 32 bytes`,
          });
          return z.NEVER;
        }
        keyMap[version] = value;
      }

      return keyMap;
    }),
  MAILBOX_KEY_CURRENT: z.string().min(1, 'MAILBOX_KEY_CURRENT is required'),
  MAX_MAILBOXES_PER_USER: z.coerce.number().int().positive().default(5),
  IMAP_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  SMTP_VERIFY_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
}).superRefine((data, ctx) => {
  if (!Object.prototype.hasOwnProperty.call(data.MAILBOX_KEYS, data.MAILBOX_KEY_CURRENT)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['MAILBOX_KEY_CURRENT'],
      message: `MAILBOX_KEY_CURRENT "${data.MAILBOX_KEY_CURRENT}" is not present in MAILBOX_KEYS`,
    });
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const formatted = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Environment validation failed: ${formatted}`);
}

export const env = parsed.data;
export type Env = typeof env;
