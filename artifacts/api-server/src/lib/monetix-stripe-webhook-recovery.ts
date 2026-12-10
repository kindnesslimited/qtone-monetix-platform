import { createHash } from 'node:crypto';
import type Stripe from 'stripe';

const requiredEvents: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'checkout.session.expired', 'checkout.session.async_payment_failed', 'charge.refunded', 'invoice.paid',
];
type SavedEndpoint = { stripeAccountId: string; endpointId: string };
type Endpoints = Pick<Stripe['webhookEndpoints'], 'retrieve' | 'create' | 'update'>;
type AuthorizedLegacyEndpoint = { endpointId: string; url: string };

/** Repair a missing endpoint or a copied development mapping on the approved
 * account. Never change or reactivate a disabled endpoint.
 */
export async function recoverMonetixWebhook(
  endpoints: Endpoints, saved: SavedEndpoint | undefined, accountId: string, url: string,
  workspaceId?: string, authorizedLegacyEndpoint?: AuthorizedLegacyEndpoint,
): Promise<{ endpointId: string; secret: string } | null> {
  let copiedDevelopmentEndpoint = false;
  if (saved) {
    if (saved.stripeAccountId !== accountId) throw new Error('Saved Monetix webhook belongs to a different Stripe account.');
    let endpoint: Stripe.WebhookEndpoint | undefined;
    try { endpoint = await endpoints.retrieve(saved.endpointId); }
    catch (error) {
      const failure = error as { code?: unknown; statusCode?: unknown };
      if (failure?.code !== 'resource_missing' || failure.statusCode !== 404) throw error;
    }
    if (endpoint) {
      if (endpoint.url !== url) {
        const previous = new URL(endpoint.url), target = new URL(url);
        // A historical publish copied a dev endpoint ID into the production
        // row. Allow either a same-workspace match or this exact, user-approved
        // legacy endpoint; never migrate an arbitrary replit.dev webhook.
        const sameWorkspace = Boolean(workspaceId && /^[a-zA-Z0-9-]+$/.test(workspaceId)
          && previous.hostname.startsWith(`${workspaceId}-`));
        const exactApprovedLegacy = authorizedLegacyEndpoint?.endpointId === endpoint.id
          && authorizedLegacyEndpoint.url === endpoint.url;
        copiedDevelopmentEndpoint = Boolean((sameWorkspace || exactApprovedLegacy)
          && previous.protocol === 'https:' && previous.hostname.endsWith('.replit.dev')
          && !previous.search && !previous.hash
          && target.origin === 'https://monetix.it' && target.pathname === '/api/monetix/card/webhook'
          && previous.pathname === target.pathname && endpoint.metadata?.product === 'monetix_card_access');
        if (!copiedDevelopmentEndpoint) throw new Error('Saved Monetix webhook points to a different address.');
      } else {
        if (endpoint.status !== 'enabled') throw new Error('Monetix webhook was disabled; explicit approval is required to reactivate it.');
        if (!endpoint.enabled_events.includes('*') && requiredEvents.some(event => !endpoint!.enabled_events.includes(event))) {
          await endpoints.update(endpoint.id, {
            enabled_events: [...new Set([...endpoint.enabled_events, ...requiredEvents])] as Stripe.WebhookEndpointUpdateParams.EnabledEvent[],
          });
        }
        return null;
      }
    }
  }
  // A replacement needs a fresh key: reusing the original creation key can replay the deleted endpoint.
  const generation = saved ? `${copiedDevelopmentEndpoint ? 'migrate-dev' : 'replace'}:${saved.endpointId}` : 'initial';
  const endpoint = await endpoints.create({
    url, enabled_events: requiredEvents,
    description: 'Monetix 30-day card access', metadata: { product: 'monetix_card_access' },
  }, { idempotencyKey: `monetix-webhook:${createHash('sha256').update(`${url}:${generation}`).digest('hex')}` });
  if (!endpoint.secret) throw new Error('Stripe did not return the replacement webhook signing secret.');
  return { endpointId: endpoint.id, secret: endpoint.secret };
}
