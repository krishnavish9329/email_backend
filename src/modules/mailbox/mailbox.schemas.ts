import { z } from 'zod';
import { EmailProtocol, ProviderAuthType } from '../../config/constants';

export const mailboxIdParamsSchema = z.object({
  id: z.string().uuid('Invalid mailbox id'),
});

export const createMailboxSchema = z.object({
  providerSlug: z
    .string()
    .trim()
    .min(1, 'providerSlug is required')
    .max(64)
    .transform((v) => v.toLowerCase()),
  emailAddress: z
    .string()
    .trim()
    .email('Invalid email address')
    .max(255)
    .transform((v) => v.toLowerCase()),
  appPassword: z
    .string()
    .min(1, 'appPassword is required')
    .max(256, 'appPassword is too long'),
  displayName: z.string().trim().min(1).max(100).nullable().optional(),
  label: z.string().trim().min(1).max(64).nullable().optional(),
  incomingProtocol: z.nativeEnum(EmailProtocol).optional().default(EmailProtocol.IMAP),
  authType: z.nativeEnum(ProviderAuthType).optional().default(ProviderAuthType.APP_PASSWORD),
});

export const updateMailboxSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100).nullable().optional(),
    label: z.string().trim().min(1).max(64).nullable().optional(),
    appPassword: z.string().min(1).max(256).optional(),
  })
  .refine(
    (data) =>
      data.displayName !== undefined || data.label !== undefined || data.appPassword !== undefined,
    { message: 'At least one field (displayName, label, appPassword) must be provided' },
  );
