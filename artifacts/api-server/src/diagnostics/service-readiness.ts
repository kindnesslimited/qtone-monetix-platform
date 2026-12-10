/**
 * Read-only checks: never creates payments, captures, transfers or utility vends.
 * Run through tsx with NODE_ENV=production; --phone=2507... is optional.
 */
import { getUncachableStripeClient } from "../stripeClient";
import { paypalRequest } from "../lib/monetix-paypal";
import { getEfasheActiveRwandaServices, validateEfasheVend } from "../lib/qtone-utilities-provider";
import { getPlayPawaAccountBasicInfo } from "../lib/qtone-playpawa";

async function check(name: string, operation: () => Promise<unknown>) {
  try { console.log(JSON.stringify({ check: name, ok: true, result: await operation() })); }
  catch (error) {
    const failure = error as { name?: string; statusCode?: number };
    console.log(JSON.stringify({ check: name, ok: false, error: failure.name ?? "Unavailable", statusCode: failure.statusCode }));
  }
}
await check("stripe", async () => {
  const stripe = await getUncachableStripeClient();
  const account = await stripe.accounts.retrieve(null);
  const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
  const savedId = process.argv.find(value => value.startsWith("--saved-webhook="))?.split("=")[1];
  let savedEndpoint: unknown;
  if (savedId && /^we_[a-zA-Z0-9]+$/.test(savedId)) {
    try {
      const endpoint = await stripe.webhookEndpoints.retrieve(savedId);
      savedEndpoint = {
        status: endpoint.status, hasSecret: Boolean(endpoint.secret), product: endpoint.metadata?.product,
        sameWorkspace: new URL(endpoint.url).hostname.startsWith(`${process.env.REPL_ID}-`),
        callbackPath: new URL(endpoint.url).pathname,
      };
    } catch (error) {
      const failure = error as { code?: string; statusCode?: number };
      savedEndpoint = { code: failure.code, statusCode: failure.statusCode };
    }
  }
  return {
    approvedAccount: account.id === process.env.MONETIX_STRIPE_ACCOUNT_ID,
    chargesEnabled: account.charges_enabled, payoutsEnabled: account.payouts_enabled,
    currentlyDue: account.requirements?.currently_due, pastDue: account.requirements?.past_due,
    disabledReason: account.requirements?.disabled_reason, savedEndpoint,
    callbacks: hooks.data.filter(h => new URL(h.url).hostname === "monetix.it")
      .map(h => ({ path: new URL(h.url).pathname, status: h.status })),
  };
});
if (!process.argv.includes("--stripe-only")) {
  await check("paypal", async () => {
    const hooks = await paypalRequest<{ webhooks: { url: string; event_types: { name: string }[] }[] }>("/v1/notifications/webhooks");
    return { authenticated: true, callbacks: hooks.webhooks
      .filter(h => ["monetix.it", "qtone.info"].includes(new URL(h.url).hostname))
      .map(h => ({ url: h.url, events: h.event_types.map(e => e.name) })) };
  });
  const phone = process.argv.find(value => value.startsWith("--phone="))?.split("=")[1];
  if (phone && /^2507\d{8}$/.test(phone)) {
    await check("mobile_money_account", async () => {
      const account = await getPlayPawaAccountBasicInfo(phone);
      return { numberMatched: account.phoneNumber === phone, nameAvailable: Boolean(account.registeredName) };
    });
    await check("efashe", async () => {
      const services = await getEfasheActiveRwandaServices();
      const airtime = services.find(s => s.id === "airtime");
      if (!airtime) return { airtimeFound: false };
      const result = await validateEfasheVend(airtime.id, phone);
      return { airtimeFound: true, balanceSufficientFor100: result.availTrxBalance >= 100 };
    });
  }
}
process.exit(0);
