# CaterNest server

TypeScript/Express API for the CaterNest catering management platform. The preview API is deployed at https://caternest-server.vercel.app for https://caternest-client.vercel.app. It is not ready for real payments.

## Setup

Use Node.js 20.9+ and MongoDB 4.2+. Copy `.env.example` to `.env` and configure a MongoDB connection, a random Better Auth secret of at least 32 characters, the API URL, and the exact client origin. Supply Google OAuth credentials and the Gemini key only if those integrations are configured. Run `npm install` then `npm run dev`.

To seed test data, set the six `SEED_*` account variables in `.env`, then run `npm run seed`. The script creates an admin, two managers, categories and packages; it does not update existing passwords. Never run a seed with unintended production credentials. Seed data uses an explicitly labeled, licensed illustrative buffet photograph, not images of actual package items; it does not create payment records.

`npm test` runs integration tests against an ephemeral MongoDB server; its first run downloads a MongoDB binary. `npm run typecheck` and `npm run build` perform additional checks.

## Current security boundary

Role changes are admin-only; JWT verification uses Better Auth JWKS and loads the current role from the database. Booking totals and state transitions are enforced server-side. Reviews require a paid completed booking. Sandbox payment endpoints reserve a booking, validate the payment server-to-server and check the amount, currency and risk. Gateway requests and callbacks are covered by mocked integration tests only: real SSLCommerz sandbox credentials, a public callback URL and end-to-end tests are still required. A checkout with an uncertain gateway response remains locked pending manual reconciliation; never clear the lock without verifying the gateway transaction. Live email/admin login and a real Gemini response have been exercised. Complete Google account login and real sandbox payment workflows require end-to-end verification. A customer can report an issue privately to admins, who can mark bookings for manual review without changing payment state.

## Serverless deployment

`api/index.ts` and `vercel.json` provide an alternative Node serverless entry point. Set the database, auth, trusted origin, Google and Gemini environment variables on the deployment before use. A public callback URL and sandbox gateway credentials are still required to test payment. The in-process rate limiter is per instance, not a shared production abuse-control solution.

### Occasion category defaults

`npx tsx src/scripts/seed-occasion-categories.ts` inserts the ten occasion categories if absent and fills only missing `shortNote`, `details`, `highlights`, and `faqs` fields. It does not overwrite existing administrator edits or undelete categories. Review category copy and availability in the admin dashboard; included services and prices must be verified against each package.

## OAuth and deployment configuration

Google Cloud OAuth must use the deployed callback `https://caternest-client.vercel.app/api/auth/callback/google` when Better Auth is reached through the client proxy. Local development requires its own authorized JavaScript origin and callback matching the actual local Better Auth base URL; a localhost callback must not be assumed authorized. Never commit OAuth secrets. `CLIENT_ORIGIN` must exactly match the deployed client origin; configure `BETTER_AUTH_URL`, `AUTH_JWKS_URL` and `PUBLIC_API_URL` for the selected deployment, then verify cookies and callbacks. The current API uses Vercel serverless, not Render. A five-minute external uptime monitor is not currently configured and would not guarantee availability.

## Dependencies and demo account

Runtime packages include Express, MongoDB driver, Better Auth, Zod, CORS, Helmet, express-rate-limit, JOSE and dotenv. TypeScript, tsx, Supertest and mongodb-memory-server are development/test tools; see `package.json` for versions. Seed-admin credentials are in the ignored environment variables `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`; never publish passwords in this README. Seed packages have menu items and explicitly labeled illustrative photos; sample bookings and reviews are not generated. Image/video credits for the client are documented in the client README.

For a local client proxy listening at `http://localhost:3204`, use `CLIENT_ORIGIN=http://localhost:3204`, `BETTER_AUTH_URL=http://localhost:3204`, and `AUTH_JWKS_URL=http://localhost:3204/api/auth/jwks` in the local server environment; use the port actually running the client. Register `http://localhost:3204/api/auth/callback/google` as an authorized redirect URI for that development OAuth client. The redirect is generated correctly with this configuration, but a complete Google sign-in still requires Google Console authorization and a user to authenticate.

### Illustrative seed package photos

`npx tsx src/scripts/seed-package-images.ts` fills an empty image array on existing, non-deleted seed packages only; it never replaces an existing photo. The client labels these as illustrative. When a manager edits the package image, the illustrative flag is cleared. The image source and license are listed in the client README.

### Enabling SSLCommerz sandbox later

Set `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` in the server environment, together with the already configured public HTTPS `PUBLIC_API_URL` and exact `CLIENT_ORIGIN`, then restart the server or redeploy Vercel so the new environment is loaded. The API uses the SSLCommerz sandbox endpoints only. The callback base must be publicly reachable over HTTPS; trailing slashes are normalized. Never place the store password in client-side variables. Credentials alone do not guarantee the gateway is available or that the store is activated: complete a real sandbox checkout and verify the server-side transaction before treating payment as working. If checkout initialization or an unverified fail/cancel leaves a transaction pending, reconcile it with the gateway before any manual intervention; do not automatically clear the lock.
