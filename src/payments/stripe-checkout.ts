import Stripe from 'stripe';

/** Fixed test-only conversion: BDT 120 = USD 1; round to nearest US cent. */
export function bdtToUsdCents(bdt: number): number {
  if (!Number.isSafeInteger(bdt) || bdt <= 0) throw new Error('Invalid booking amount');
  const cents = Math.round(bdt * 100 / 120);
  if (!Number.isSafeInteger(cents) || cents < 50) throw new Error('Amount is below Stripe’s USD minimum');
  return cents;
}

export function stripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !/^(sk|rk)_test_/.test(key)) throw new Error('Stripe test key is not configured');
  return new Stripe(key, { timeout: 15000, maxNetworkRetries: 1 });
}

export async function createStripeCheckout(input: {
  bookingId: string; transactionId: string; customerId: string; amountBDT: number;
  clientOrigin: string; customerEmail: string;
}): Promise<Stripe.Checkout.Session> {
  const origin = new URL(input.clientOrigin);
  if (!['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid client origin');
  if (origin.protocol !== 'https:' && origin.hostname !== 'localhost') throw new Error('HTTPS required');
  const stripe = stripeClient();
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    allowed_payment_method_types: ['card'],
    customer_email: input.customerEmail,
    client_reference_id: input.bookingId,
    metadata: { bookingId: input.bookingId, transactionId: input.transactionId, customerId: input.customerId, amountBDT: String(input.amountBDT) },
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: bdtToUsdCents(input.amountBDT), product_data: { name: `CaterNest booking ${input.bookingId}` } } }],
    success_url: `${origin.origin}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin.origin}/payment/cancelled?transaction=${encodeURIComponent(input.transactionId)}`,
  }, { idempotencyKey: input.transactionId });
  if (session.livemode || !session.url || new URL(session.url).origin !== 'https://checkout.stripe.com') throw new Error('Unexpected Stripe checkout session');
  return session;
}

export function verifyStripeCheckout(session: Stripe.Checkout.Session, expected: {
  sessionId: string; bookingId: string; transactionId: string; customerId: string; amountBDT: number;
}): boolean {
  return !session.livemode && session.id === expected.sessionId && session.mode === 'payment' &&
    session.payment_status === 'paid' && session.currency === 'usd' &&
    session.amount_total === bdtToUsdCents(expected.amountBDT) &&
    session.client_reference_id === expected.bookingId && session.metadata?.bookingId === expected.bookingId &&
    session.metadata?.transactionId === expected.transactionId && session.metadata?.customerId === expected.customerId &&
    session.metadata?.amountBDT === String(expected.amountBDT);
}
