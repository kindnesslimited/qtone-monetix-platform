// Read-only delivery diagnostics. Does not send messages or change Meta settings.
import { monetixWhatsAppAssets } from "../lib/monetix-whatsapp-cloud";

const assets = monetixWhatsAppAssets();
const appId = process.env.MONETIX_WHATSAPP_APP_ID?.trim() ?? "";
const appSecret = process.env.MONETIX_WHATSAPP_APP_SECRET?.trim() ?? "";
const token = process.env.MONETIX_WHATSAPP_ACCESS_TOKEN?.trim() ?? "";
const configured = /^\d{5,40}$/.test(appId) && /^\d{5,40}$/.test(assets.wabaId)
  && Boolean(appSecret && token);

async function read(path: string, bearer: string) {
  try {
    const response = await fetch(`https://graph.facebook.com/v26.0/${path}`, {
      headers: { Authorization: `Bearer ${bearer}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json() as Record<string, any>;
    return { ok: response.ok, status: response.status, errorCode: Number(body.error?.code) || null, body };
  } catch {
    return { ok: false, status: 0, errorCode: null, body: {} as Record<string, any> };
  }
}

async function main() {
  if (!configured) {
    console.log(JSON.stringify({ configured: false, reason: "dedicated Monetix app credentials or IDs are missing" }));
    return;
  }
  const appToken = `${appId}|${appSecret}`;
  const [app, waba] = await Promise.all([
    read(`${appId}/subscriptions`, appToken),
    read(`${assets.wabaId}/subscribed_apps`, token),
  ]);
  const subscriptions: any[] = Array.isArray(app.body.data) ? app.body.data : [];
  const messageSubscription = subscriptions.find((entry: any) => entry.object === "whatsapp_business_account"
    && entry.active === true && Array.isArray(entry.fields)
    && entry.fields.some((field: any) => field.name === "messages"));
  const appMessagesActive = !!messageSubscription;
  const callbackPathMatches = (value: unknown) => {
    if (typeof value !== "string") return false;
    try { return new URL(value).pathname === "/api/monetix/whatsapp/webhook"; }
    catch { return false; }
  };
  const appCallbackPathMatches = callbackPathMatches(messageSubscription?.callback_url);
  const wabaSubscription = Array.isArray(waba.body.data)
    ? waba.body.data.find((entry: any) => entry.whatsapp_business_api_data?.id === appId)
    : undefined;
  const wabaCallbackPathMatches = callbackPathMatches(wabaSubscription?.override_callback_uri);
  // Never print callback URLs, app credentials, recipient identifiers, or provider response bodies.
  console.log(JSON.stringify({
    configured: true,
    appSubscriptionRequest: { ok: app.ok, httpStatus: app.status, errorCode: app.errorCode },
    wabaSubscriptionRequest: { ok: waba.ok, httpStatus: waba.status, errorCode: waba.errorCode },
    appMessagesActive,
    appCallbackPathMatches,
    wabaSubscribedToApp: !!wabaSubscription,
    wabaCallbackPathMatches,
  }));
}

void main();
