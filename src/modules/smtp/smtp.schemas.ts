import { z } from 'zod';

const recipientSchema = z.union([
  z.string().trim().email('Invalid recipient email address'),
  z.object({
    name: z.string().trim().max(255).optional(),
    address: z.string().trim().email('Invalid recipient email address'),
  }),
]);

export const sendEmailParamsSchema = z.object({
  id: z.string().uuid('Invalid mailbox id'),
});

export const sendEmailBodySchema = z
  .object({
    to: z.array(recipientSchema).min(1, 'At least one recipient (to) is required').max(50),
    cc: z.array(recipientSchema).max(50).optional().default([]),
    bcc: z.array(recipientSchema).max(50).optional().default([]),
    subject: z.string().trim().min(1, 'Subject is required').max(998),
    text: z.string().optional(),
    html: z.string().optional(),
    inReplyTo: z.string().trim().max(512).optional(),
    references: z.array(z.string().trim().max(512)).max(20).optional(),
  })
  .refine(
    (data) =>
      (typeof data.text === 'string' && data.text.trim().length > 0) ||
      (typeof data.html === 'string' && data.html.trim().length > 0),
    { message: 'Either text or html body must be provided' },
  );
