# CaterNest server

TypeScript/Express API for the CaterNest catering management platform. This project is in development and is not ready for production or payments.

## Setup

Use Node.js 20.9+ and MongoDB 4.2+. Copy `.env.example` to `.env` and configure a MongoDB connection, a random Better Auth secret of at least 32 characters, the API URL, and the exact client origin. Supply Google OAuth credentials and the Gemini key only if those integrations are configured. Run `npm install` then `npm run dev`.

To seed test data, set the six `SEED_*` account variables in `.env`, then run `npm run seed`. The script creates an admin, two managers, categories and packages; it does not update existing passwords. Never run a seed with unintended production credentials. Seed data is illustrative, without photographs or payment records.

`npm test` runs integration tests against an ephemeral MongoDB server; its first run downloads a MongoDB binary. `npm run typecheck` and `npm run build` perform additional checks.

## Current security boundary

Role changes are admin-only; JWT verification uses Better Auth JWKS and loads the current role from the database. Booking totals and state transitions are enforced server-side. Reviews require a paid completed booking. Sandbox payment endpoints reserve a booking, validate the payment server-to-server and check the amount, currency and risk. Gateway requests and callbacks are covered by mocked integration tests only: real SSLCommerz sandbox credentials, a public callback URL and end-to-end tests are still required. A checkout with an uncertain gateway response remains locked pending manual reconciliation; never clear the lock without verifying the gateway transaction. Google OAuth, production cookie/CORS behavior, Gemini, and payment workflows require live end-to-end verification.

## Serverless deployment

`api/index.ts` and `vercel.json` provide an alternative Node serverless entry point. Set the database, auth, trusted origin, Google and Gemini environment variables on the deployment before use. A public callback URL and sandbox gateway credentials are still required to test payment. The in-process rate limiter is per instance, not a shared production abuse-control solution.

### Occasion category defaults

`npx tsx src/scripts/seed-occasion-categories.ts` inserts the ten occasion categories if absent and fills only missing `shortNote`, `details`, `highlights`, and `faqs` fields. It does not overwrite existing administrator edits or undelete categories. Review category copy and availability in the admin dashboard; included services and prices must be verified against each package.
