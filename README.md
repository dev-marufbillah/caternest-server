# CaterNest server

TypeScript/Express API for the CaterNest catering management platform. The preview API is deployed at https://caternest-server.vercel.app for https://caternest-client.vercel.app. It is not ready for real payments.

## Setup

Use Node.js 20.9+ and MongoDB 4.2+. Copy `.env.example` to `.env` and configure a MongoDB connection, a random Better Auth secret of at least 32 characters, the API URL, and the exact client origin. Supply Google OAuth credentials and the Gemini key only if those integrations are configured. Run `npm install` then `npm run dev`.

To seed test data, set the six `SEED_*` account variables in `.env`, then run `npm run seed`. The script creates an admin, two managers, categories and packages; it does not update existing passwords. Never run a seed with unintended production credentials. Seed data uses an explicitly labeled, licensed illustrative buffet photograph, not images of actual package items; it does not create payment records.

`npm test` runs integration tests against an ephemeral MongoDB server; its first run downloads a MongoDB binary. `npm run typecheck` and `npm run build` perform additional checks.

## Current security boundary

Role changes are admin-only; JWT verification uses Better Auth JWKS and loads the current role from the database. Booking totals and state transitions are enforced server-side. Reviews require a paid completed booking. Sandbox checkout is available once a booking is confirmed; it is **sandbox, no real money is transferred**. The API retrieves the Stripe Checkout Session and verifies paid status, booking and transaction identifiers, USD amount and currency before updating payment state. Uncertain payments remain locked for manual reconciliation. Sandbox transactions are excluded from real revenue aggregates.

The Stripe webhook endpoint `/api/payments/stripe/webhook` verifies the Stripe signature and independently retrieves the session; it returns 503 until `STRIPE_WEBHOOK_SECRET` is configured. Provider-originated webhook delivery has not been verified. If the browser return is missed, the transaction can remain pending until reconciled; do not clear the lock without checking the provider. This is not a real-money payment integration.

## Serverless deployment

`api/index.ts` and `vercel.json` provide an alternative Node serverless entry point. Set the database, auth, trusted origin, Google and Gemini environment variables on the deployment before use. Set the Stripe test key and exact client origin to test hosted Checkout; configure the optional webhook secret to receive signed webhook events. The in-process rate limiter is per instance, not a shared production abuse-control solution.

### Occasion category defaults

`npx tsx src/scripts/seed-occasion-categories.ts` inserts the ten occasion categories if absent and fills only missing `shortNote`, `details`, `highlights`, and `faqs` fields. It does not overwrite existing administrator edits or undelete categories. Review category copy and availability in the admin dashboard; included services and prices must be verified against each package.

## OAuth and deployment configuration

Google Cloud OAuth must use the deployed callback `https://caternest-client.vercel.app/api/auth/callback/google` when Better Auth is reached through the client proxy. Local development requires its own authorized JavaScript origin and callback matching the actual local Better Auth base URL; a localhost callback must not be assumed authorized. Never commit OAuth secrets. `CLIENT_ORIGIN` must exactly match the deployed client origin; configure `BETTER_AUTH_URL` and `AUTH_JWKS_URL` for the selected deployment, then verify cookies and callbacks. The current API uses Vercel serverless, not Render. The `.github/workflows/health-ping.yml` GitHub Actions job checks `/api/health` every 15 minutes and can be run manually. GitHub schedules can be delayed or disabled; the check does not guarantee uptime or eliminate Vercel cold starts. Configure independent alerting if uptime matters.

## Dependencies and demo account

Runtime packages include Express, MongoDB driver, Better Auth, Zod, CORS, Helmet, express-rate-limit, JOSE, dotenv and the Stripe Node SDK. TypeScript, tsx, Nock, Supertest and mongodb-memory-server are development/test tools; see `package.json` for versions. Seed-admin credentials are in the ignored environment variables `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`; never publish passwords in this README. Seed packages have menu items and explicitly labeled illustrative photos; sample bookings and reviews are not generated. Image/video credits for the client are documented in the client README.

For a local client proxy listening at `http://localhost:3204`, use `CLIENT_ORIGIN=http://localhost:3204`, `BETTER_AUTH_URL=http://localhost:3204`, and `AUTH_JWKS_URL=http://localhost:3204/api/auth/jwks` in the local server environment; use the port actually running the client. Register `http://localhost:3204/api/auth/callback/google` as an authorized redirect URI for that development OAuth client. The redirect is generated correctly with this configuration, but a complete Google sign-in still requires Google Console authorization and a user to authenticate.

### Illustrative seed package photos

`npx tsx src/scripts/seed-package-images.ts` fills an empty image array on existing, non-deleted seed packages only; it never replaces an existing photo. The client labels these as illustrative. When a manager edits the package image, the illustrative flag is cleared. The image source and license are listed in the client README.

### Stripe test configuration

Set `STRIPE_SECRET_KEY` (restricted test key), `STRIPE_PUBLISHABLE_KEY`, optional `STRIPE_WEBHOOK_SECRET`, and the exact `CLIENT_ORIGIN` in the server environment. Never commit values. `CLIENT_ORIGIN` determines the Stripe Checkout return URLs. The restricted key needs Checkout Sessions write and PaymentIntents read. Stripe test mode, no real money: no test transaction is revenue.

The server stores the booking amount in BDT and charges a fixed test conversion of **BDT 120 = USD 1**, rounded to the nearest US cent. Minimum checkout is USD 0.50. This is a deterministic test-only rate, not a real exchange quote. The original BDT amount remains visible. Use card `4242 4242 4242 4242` for success or `4000 0000 0000 0002` for a decline, with any future expiry and CVC.

The server retrieves the session from Stripe and verifies test mode, paid status, USD amount, booking and transaction metadata before marking Paid. Returning twice is idempotent. An open session is expired before a cancellation releases the booking. If the outcome is uncertain it stays locked for reconciliation, not a blind retry. Old records remain labelled legacy. Configure `STRIPE_WEBHOOK_SECRET` and a Stripe test webhook for `/api/payments/stripe/webhook` with `checkout.session.completed`; until configured, browser-return verification works but an absent return requires reconciliation.

## Project, repositories and role-based API

- Client: https://caternest-client.vercel.app
- API health: https://caternest-server.vercel.app/api/health
- Client repository: https://github.com/dev-marufbillah/caternest-client
- Server repository: https://github.com/dev-marufbillah/caternest-server
- GitHub visibility is controlled by the repository owner; the URLs may require access.

Public endpoints serve the catalog, reviews and contact/assistant requests. Protected endpoints verify a Bearer JWT against the configured JWKS and retrieve the current user role from MongoDB. Customers can request their own bookings and pay eligible bookings; managers can administer their own packages and bookings; admins can manage users, categories and bookings. Payment list/detail endpoints scope customers and managers to their own records, and permit admins to see all. Payment and booking state changes are validated server-side. Automated tests exercise access control, validation, booking state transitions, provider verification, idempotency, payment filters and pagination.

## Environment variable names

Set the following server-side only. `.env.example` documents names and empty examples; never commit credentials:

- `PORT`, `CLIENT_ORIGIN`, `MONGODB_URI`, `MONGODB_DATABASE`
- `BETTER_AUTH_URL`, `AUTH_JWKS_URL`, `BETTER_AUTH_SECRET`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`
- `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_MANAGER_ONE_EMAIL`, `SEED_MANAGER_ONE_PASSWORD`, `SEED_MANAGER_TWO_EMAIL`, `SEED_MANAGER_TWO_PASSWORD`
- `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`

`SEED_*` values are used by the explicit `npm run seed` command and do not reset an existing user’s password. Add the Google OAuth redirect URI and permitted origins in Google Cloud separately. The Gemini key is sent to Gemini only by the backend. The client proxy should use the exact origin configured for `CLIENT_ORIGIN`.

## Local payment demo fixtures

`npm run seed:payments:local` can create labelled Paid, Unpaid, Failed and Cancelled **simulated sandbox** examples for local UI testing. It requires `ALLOW_DEMO_PAYMENT_SEED=1`, `NODE_ENV` other than production, a localhost MongoDB URI, and `DEMO_CUSTOMER_ID`, `DEMO_MANAGER_ID` and `DEMO_PACKAGE_ID` corresponding to existing local test records; the package must belong to that manager. The script refuses remote MongoDB. Demo records are not provider-verified and must not be used as real financial records. Normal production seed does not inject fake payments.

## Verification and limitations

Run `npm run typecheck`, `npm run build` and `npm test`; the integration suite uses an ephemeral MongoDB instance. For a browser test, register a disposable customer, request a real test package, confirm as its manager, complete a sandbox checkout, advance through allowed statuses, then review. Remove only the precisely identified test booking, transaction, review, notifications, sessions and customer afterward; do not remove genuine accounts or seed catalog records. Interactive Google login and Stripe webhook delivery require external authorization/configuration and must be tested separately. The in-memory limiter is per serverless instance; a shared limiter is required for dependable production rate limiting.

Client media source URLs and licence information are maintained in the client README. No project credential belongs in either repository or its history; rotate any previously exposed value.

## Code and dependency licences

The package metadata declares ISC for this project, but this repository does not currently contain a project licence file; the repository owner should confirm the intended licence and supply the appropriate text. The Stripe Node SDK and Nock are MIT-licensed according to their package metadata. Dependencies retain their own licences, and use of Stripe services is also subject to Stripe’s terms. Media and font credits are documented in the client repository.
