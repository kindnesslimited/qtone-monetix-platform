// One-time repair for a development endpoint created before environment-specific
// callback URLs were enabled. Only Monetix's own recorded endpoint is touched.
import { db, monetixStripeWebhooksTable, monetixCardPassesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getUncachableStripeClient } from "../stripeClient";

async function relocate() {
  if (process.env.NODE_ENV !== "development" || !process.env.REPLIT_DEV_DOMAIN) {
    throw new Error("Run this only in the development workspace.");
  }
  const oldUrl = `${process.env.MONETIX_PUBLIC_ORIGIN}/api/monetix/card/webhook`;
  const newUrl = `https://${process.env.REPLIT_DEV_DOMAIN}/api/monetix/card/webhook`;
  const [existing] = await db.select().from(monetixStripeWebhooksTable)
    .where(eq(monetixStripeWebhooksTable.url, oldUrl)).limit(1);
  if (!existing) { console.log("No development callback relocation required."); return; }
  const [purchase] = await db.select({ id: monetixCardPassesTable.id }).from(monetixCardPassesTable).limit(1);
  if (purchase) throw new Error("Purchases exist; do not relocate this endpoint automatically.");
  const stripe = await getUncachableStripeClient();
  const endpoint = await stripe.webhookEndpoints.retrieve(existing.endpointId);
  if (endpoint.metadata?.product !== "monetix_card_access"
    || ![oldUrl, newUrl].includes(endpoint.url)
    || existing.stripeAccountId !== process.env.MONETIX_STRIPE_ACCOUNT_ID) {
    throw new Error("Recorded endpoint ownership does not match Monetix.");
  }
  await stripe.webhookEndpoints.update(existing.endpointId, { url: newUrl });
  await db.update(monetixStripeWebhooksTable).set({ url: newUrl })
    .where(eq(monetixStripeWebhooksTable.endpointId, existing.endpointId));
  console.log("Monetix development callback is isolated from the published site.");
}
relocate().then(() => process.exit(0)).catch(() => {
  console.error("Callback relocation could not be completed safely.");
  process.exit(1);
});
