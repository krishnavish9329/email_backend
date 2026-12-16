import { z } from 'zod';

export const mailboxEmailsParamsSchema = z.object({
  id: z.string().uuid('Invalid mailbox id'),
});

export const emailIdParamsSchema = z.object({
  id: z.string().uuid('Invalid email id'),
});

export const listEmailsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).optional(),
  folder: z.string().trim().min(1).max(128).default('INBOX'),
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
});

export const getEmailQuerySchema = z.object({
  blockRemoteImages: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const updateEmailSchema = z
  .object({
    isRead: z.boolean().optional(),
    isStarred: z.boolean().optional(),
  })
  .refine((data) => data.isRead !== undefined || data.isStarred !== undefined, {
    message: 'At least one field (isRead, isStarred) must be provided',
  });
