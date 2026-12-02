import { z } from 'zod'

export const signUpSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(1).max(120),
}).strict()

export const signInSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(128),
}).strict()

export const emailSchema = z.object({ email: z.string().trim().email().max(320) }).strict()
export const recoveryCodeSchema = z.object({
  email: z.string().trim().email().max(320),
  token: z.string().trim().regex(/^\d{6,10}$/),
}).strict()
export const passwordSchema = z.object({
  password: z.string().min(8).max(128),
  signOutAfterUpdate: z.boolean().optional(),
}).strict()
export const sessionSchema = z.object({
  accessToken: z.string().min(20).max(8192),
  refreshToken: z.string().min(20).max(8192),
}).strict()

export const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(32).nullable().optional(),
}).strict()
