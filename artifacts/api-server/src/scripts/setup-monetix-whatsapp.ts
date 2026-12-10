// Owner-run setup, AFTER publishing the independent callback. Never run on app
// startup or deployment. Does not modify any other app or unsubscribe any WABA.
import { randomUUID } from "node:crypto";
import { monetixWhatsAppAssets, readMonetixWhatsAppProvider } from "../lib/monetix-whatsapp-cloud";
import { monetixWebhookVerifyToken } from "../lib/monetix-whatsapp-verify-token";

async function setup() {
  const origin = new URL(process.argv[2] ?? "");
  if (origin.protocol !== "https:" || origin.username || origin.password
    || origin.pathname !== "/" || origin.search || origin.hash || origin.hostname.endsWith(".replit.dev")) {
    throw new Error("Supply the verified public production origin, not a development URL.");
  }
  const assets = monetixWhatsAppAssets();
  const appId = process.env.MONETIX_WHATSAPP_APP_ID?.trim();
  const appSecret = process.env.MONETIX_WHATSAPP_APP_SECRET?.trim();
  const token = process.env.MONETIX_WHATSAPP_ACCESS_TOKEN?.trim();
  const verifyToken = monetixWebhookVerifyToken();
  if (!appId || !/^\d{5,40}$/.test(appId) || !appSecret || !token || verifyToken.length < 32) {
    throw new Error("Dedicated Monetix app credentials are incomplete.");
  }
  const appToken = `${appId}|${appSecret}`;
  const callbackUrl = new URL("/api/monetix/whatsapp/webhook", origin).href;
  async function graph(path: string, bearer: string, payload?: Record<string, string>) {
    const response = await fetch(`https://graph.facebook.com/v26.0/${path}`, {
      method: payload ? "POST" : "GET",
      headers: { Authorization: `Bearer ${bearer}`, ...(payload ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      ...(payload ? { body: new URLSearchParams(payload) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json() as Record<string, any>;
    if (!response.ok) {
      throw new Error(`Meta rejected a Monetix setup operation (HTTP ${response.status}, code ${Number(body.error?.code) || "unknown"}).`);
    }
    return body;
  }
  const debug = await graph(`debug_token?input_token=${encodeURIComponent(token)}`, appToken);
  if (debug.data?.is_valid !== true || debug.data?.app_id !== appId) {
    throw new Error("The saved token does not belong to the configured Monetix app. No subscription changed.");
  }
  const health = await readMonetixWhatsAppProvider(true);
  if (!health.authorizationReady || !health.senderConnected || !health.otpAvailable) {
    throw new Error("Meta did not confirm this sender and its approved Monetix authentication template. No subscription changed.");
  }
  const before = await graph(`${assets.wabaId}/subscribed_apps`, token);
  const otherApps = (data: any[]) => JSON.stringify(data
    .filter(entry => entry.whatsapp_business_api_data?.id !== appId)
    .map(entry => [entry.whatsapp_business_api_data?.id, entry.override_callback_uri ?? null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  if (!Array.isArray(before.data)) throw new Error("Meta did not return the existing WABA subscriptions. No subscription changed.");
  const protectedSubscriptions = otherApps(before.data);
  // Meta must be able to verify the PRODUCTION callback before subscriptions
  // are changed. Query strings are never printed, including on failed checks.
  const challenge = randomUUID();
  const checkUrl = new URL(callbackUrl);
  checkUrl.search = new URLSearchParams({
    "hub.mode": "subscribe", "hub.verify_token": verifyToken, "hub.challenge": challenge,
  }).toString();
  const check = await fetch(checkUrl, { signal: AbortSignal.timeout(20_000), redirect: "error" });
  if (!check.ok || (await check.text()) !== challenge) {
    throw new Error("The new production callback is not ready. Publish the current code and configuration first; no subscription changed.");
  }
  await graph(`${appId}/subscriptions`, appToken, {
    object: "whatsapp_business_account", callback_url: callbackUrl, verify_token: verifyToken,
    fields: "messages,message_template_status_update,phone_number_name_update,phone_number_quality_update",
  });
  // This subscribes ONLY the app associated with the new Monetix access token.
  await graph(`${assets.wabaId}/subscribed_apps`, token, {
    override_callback_uri: callbackUrl, verify_token: verifyToken,
  });
  const subscriptions = await graph(`${appId}/subscriptions`, appToken);
  const confirmed = subscriptions.data?.some((entry: any) => entry.object === "whatsapp_business_account"
    && entry.callback_url === callbackUrl && entry.active === true
    && Array.isArray(entry.fields) && entry.fields.some((field: any) => field.name === "messages"));
  if (!confirmed) throw new Error("Meta accepted setup, but the active messages subscription could not be confirmed. Recheck before sending a test.");
  const after = await graph(`${assets.wabaId}/subscribed_apps`, token);
  if (!Array.isArray(after.data) || otherApps(after.data) !== protectedSubscriptions
    || !after.data.some((entry: any) => entry.whatsapp_business_api_data?.id === appId && entry.override_callback_uri === callbackUrl)) {
    throw new Error("Meta subscription reconciliation needs review. No other app will be modified automatically.");
  }
  console.info("Monetix-only WhatsApp webhook subscription confirmed. No other app was changed.");
}

void setup().catch(error => {
  // Network exceptions can contain request URLs. Print only our own safe
  // operational errors; never serialize provider requests or raw exceptions.
  const safe = error instanceof Error && (
    error.message.startsWith("Supply ") || error.message.startsWith("Dedicated ")
    || error.message.startsWith("Meta ") || error.message.startsWith("The saved ")
    || error.message.startsWith("The new ")
  ) ? error.message : "Monetix setup could not finish. No credential details were logged.";
  console.error(safe);
  process.exitCode = 1;
});
