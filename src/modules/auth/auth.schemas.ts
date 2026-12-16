import { z } from 'zod';

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(30, 'Username must be at most 30 characters')
  .regex(/^[a-zA-Z0-9_.]+$/, 'Username may only contain letters, numbers, underscores, and dots');

const emailSchema = z.string().trim().email('Invalid email address').toLowerCase();

const indianMobileSchema = z
  .string()
  .trim()
  .regex(/^[6-9]\d{9}$/, 'Mobile number must be a valid 10-digit Indian number');

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

export const registerStartSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  mobile: indianMobileSchema,
});

export const registerVerifyLinkSchema = z.object({
  token: z.string().trim().min(1, 'Token is required'),
});

export const registerProfileSchema = z.object({
  token: z.string().trim().min(1, 'Token is required'),
  firstName: z.string().trim().min(1, 'First name is required').max(50),
  middleName: z.string().trim().max(50).optional(),
  lastName: z.string().trim().min(1, 'Last name is required').max(50),
  email: emailSchema,
});

export const registerVerifyOtpSchema = z.object({
  token: z.string().trim().min(1, 'Token is required'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const registerSetPasswordSchema = z
  .object({
    token: z.string().trim().min(1, 'Token is required'),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Confirm password is required'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const registerResendLinkSchema = z.object({
  email: emailSchema,
});

export const loginBodySchema = z.object({
  loginRequest: z.string().trim().min(1, 'loginRequest is required').optional(),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code')
    .optional(),
});

export const approveDeviceSchema = z.object({
  username: usernameSchema,
  ipAddress: z.string().trim().min(1, 'IP address is required'),
});

export type RegisterStartInput = z.infer<typeof registerStartSchema>;
export type RegisterVerifyLinkInput = z.infer<typeof registerVerifyLinkSchema>;
export type RegisterProfileInput = z.infer<typeof registerProfileSchema>;
export type RegisterVerifyOtpInput = z.infer<typeof registerVerifyOtpSchema>;
export type RegisterSetPasswordInput = z.infer<typeof registerSetPasswordSchema>;
export type RegisterResendLinkInput = z.infer<typeof registerResendLinkSchema>;
export type LoginBodyInput = z.infer<typeof loginBodySchema>;
export type ApproveDeviceInput = z.infer<typeof approveDeviceSchema>;
