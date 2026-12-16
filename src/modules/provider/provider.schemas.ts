import { z } from 'zod';
import {
  EmailProtocol,
  ProviderAuthType,
  SecurityProtocol,
} from '../../config/constants';

export const providerSlugParamsSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Slug must be at least 2 characters')
    .max(64, 'Slug must be at most 64 characters')
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens'),
});

export const providerIdParamsSchema = z.object({
  id: z.string().uuid('Invalid provider ID'),
});

export const resolveProviderQuerySchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
});

const hostSchema = z.string().trim().min(1, 'Host is required').max(255);
const portSchema = z.number().int().min(1).max(65535);
const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Domain is too short')
  .max(253, 'Domain is too long')
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Invalid domain format');

export const createProviderSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Slug must be at least 2 characters')
    .max(64, 'Slug must be at most 64 characters')
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens'),
  name: z.string().trim().min(1, 'Name is required').max(100),
  isActive: z.boolean().optional().default(true),
  logoUrl: z.string().trim().url('Invalid logoUrl').nullable().optional(),
  helpUrl: z.string().trim().url('Invalid helpUrl').nullable().optional(),
  authType: z.nativeEnum(ProviderAuthType),
  supportedProtocols: z
    .array(z.nativeEnum(EmailProtocol))
    .min(1, 'At least one supported protocol is required'),
  imapHost: hostSchema.nullable().optional(),
  imapPort: portSchema.nullable().optional(),
  imapSecurity: z.nativeEnum(SecurityProtocol).nullable().optional(),
  smtpHost: hostSchema,
  smtpPort: portSchema,
  smtpSecurity: z.nativeEnum(SecurityProtocol),
  pop3Host: hostSchema.nullable().optional(),
  pop3Port: portSchema.nullable().optional(),
  pop3Security: z.nativeEnum(SecurityProtocol).nullable().optional(),
  domains: z.array(domainSchema).min(1, 'At least one domain is required'),
});

export const updateProviderSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    isActive: z.boolean().optional(),
    logoUrl: z.string().trim().url('Invalid logoUrl').nullable().optional(),
    helpUrl: z.string().trim().url('Invalid helpUrl').nullable().optional(),
    authType: z.nativeEnum(ProviderAuthType).optional(),
    supportedProtocols: z.array(z.nativeEnum(EmailProtocol)).min(1).optional(),
    imapHost: hostSchema.nullable().optional(),
    imapPort: portSchema.nullable().optional(),
    imapSecurity: z.nativeEnum(SecurityProtocol).nullable().optional(),
    smtpHost: hostSchema.optional(),
    smtpPort: portSchema.optional(),
    smtpSecurity: z.nativeEnum(SecurityProtocol).optional(),
    pop3Host: hostSchema.nullable().optional(),
    pop3Port: portSchema.nullable().optional(),
    pop3Security: z.nativeEnum(SecurityProtocol).nullable().optional(),
    domains: z.array(domainSchema).min(1).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type ProviderSlugParams = z.infer<typeof providerSlugParamsSchema>;
export type ProviderIdParams = z.infer<typeof providerIdParamsSchema>;
export type ResolveProviderQuery = z.infer<typeof resolveProviderQuerySchema>;
export type CreateProviderBody = z.infer<typeof createProviderSchema>;
export type UpdateProviderBody = z.infer<typeof updateProviderSchema>;
