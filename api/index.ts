import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../src/app.js';
import { connectDatabase } from '../src/db.js';

// Preserve the exact request bytes for Stripe signature validation.
export const config = { api: { bodyParser: false } };

// Reuse a single connection/initialization promise across warm invocations.
let ready: Promise<void> | undefined;
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  ready ??= connectDatabase().catch(error => { ready = undefined; throw error; });
  try {
    await ready;
    app(req, res);
  } catch (error) {
    console.error('CaterNest database initialization failed', error instanceof Error ? error.name : 'unknown');
    if (!res.headersSent) res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.' } }));
  }
}
