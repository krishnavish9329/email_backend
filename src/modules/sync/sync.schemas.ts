import { z } from 'zod';

export const syncMailboxParamsSchema = z.object({
  id: z.string().uuid('Invalid mailbox id'),
});

export const syncMailboxBodySchema = z
  .object({
    folders: z
      .array(z.enum(['INBOX', 'SENT', 'SPAM', 'TRASH', 'DRAFTS']))
      .min(1)
      .max(5)
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .optional()
  .default({});
