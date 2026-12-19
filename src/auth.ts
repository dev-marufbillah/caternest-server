import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { config } from './config.js';
import { db } from './db.js';
export const auth = betterAuth({
  database: mongodbAdapter(db),
  baseURL: config.BETTER_AUTH_URL,
  secret: config.BETTER_AUTH_SECRET,
  trustedOrigins: [config.CLIENT_ORIGIN],
  emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
  socialProviders: config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET ? { google: { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET } } : {},
  user: { additionalFields: { role: { type: 'string', required: false, defaultValue: 'customer', input: false }, active: { type: 'boolean', required: false, defaultValue: true, input: false } } },
  plugins: [jwt()],
});
