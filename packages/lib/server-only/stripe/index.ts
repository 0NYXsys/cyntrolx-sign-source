/// <reference types="./stripe.d.ts" />
import Stripe from 'stripe';

/**
 * Billing (the Stripe module in `packages/ee`) is never on in CyntrolX Sign. Every Stripe
 * request fails here instead of reaching api.stripe.com, whatever `NEXT_PRIVATE_STRIPE_API_KEY`
 * and the billing flag say: the admin "create Stripe customer" and "sync subscription" actions
 * are not gated by the billing flag, and the SDK sends requests even without an API key.
 */
const disabledHttpClient: Stripe.HttpClient = {
  getClientName: () => 'cyntrolx-disabled',
  makeRequest: () => Promise.reject(new Error('Stripe is disabled in CyntrolX Sign.')),
};

export const stripe = new Stripe('', {
  apiVersion: '2022-11-15',
  typescript: true,
  httpClient: disabledHttpClient,
});

export { Stripe };
