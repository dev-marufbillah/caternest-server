import 'dotenv/config';
import { z } from 'zod';
const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:3000'),
  MONGODB_URI: z.string().min(1),
  MONGODB_DATABASE: z.string().default('caternest'),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:4000'),
  AUTH_JWKS_URL: z.string().url().optional().or(z.literal('')),
  BETTER_AUTH_SECRET: z.string().min(32),
  PUBLIC_API_URL: z.string().url().optional().or(z.literal('')),
  PAYMENT_GATEWAY: z.enum(['stripe','shurjopay']).default('stripe'),
  SHURJOPAY_USERNAME: z.string().optional(),
  SHURJOPAY_PASSWORD: z.string().optional(),
  SHURJOPAY_PREFIX: z.string().optional(),
  SHURJOPAY_BASE_URL: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  GEMINI_MODEL: z.string().regex(/^[a-zA-Z0-9._-]+$/).default('gemini-3.5-flash-lite'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
});
export const config = schema.parse(process.env);
