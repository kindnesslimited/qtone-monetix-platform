import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Request } from "express";
import { and, eq } from "drizzle-orm";
import { db, monetixUtilityChannelMessagesTable, monetixUtilityChannelSessionsTable } from "@workspace/db";
import {
  isTerminalMotariMessage,
  motariUssdAuthorized,
  motariUssdResponse,
  monetixUtilityChannelReadiness,
  monetixUtilitySessionBilling,
  normalizeMonetixChannelPhone,
  monetixWhatsAppReceiptRecipient,
  parseMonetixWhatsAppMessages,
  parseMotariUssdInput,
  advanceMonetixUtilityConversation,
  enqueueMonetixWhatsAppMessages,
  findMonetixWhatsAppPhoneForOrder,
  monetixWhatsAppBrandCopy,
  monetixWhatsAppReceiptCaption,
  cashbackCustomerLine,
  receiptReferenceFromLink,
  processMonetixUtilityChannelMessage,
  type MonetixUtilityConversationState,
} from "./monetix-utility-channel-service";
import {
  makeMonetixUtilityChannelHeaders,
  verifyMonetixUtilityChannelRequest,
} from "./monetix-utility-channel-security";
import { buildCompactQtoneReceiptLink } from "./qtone-utility-receipt-link";

const testSecret = "synthetic-only-monetix-utility-channel-signing-secret";

test("WhatsApp RRA confirms the table reward and split, not a generic utility percentage", async () => {
  const state: MonetixUtilityConversationState & { savingsReceiver: string } = {
    step: "reward", locale: "en", amount: 1001, totalAmount: 1301, serviceCharge: 300,
    policyVersion: 0, paymentProvider: "besoft", payerPhone: "250780000004",
    paymentOptions: { playpawa: false, besoft: true, stripeCard: false },
    selectedService: { verticalId: "tax", name: "RRA Taxes" },
    quote: { quoteId: "6c9d1cb3-91b2-4c32-9d11-102ca658f823",
      serviceName: "RRA Taxes", productName: "RRA", pricingType: "flexible",
      minAmount: 1, maxAmount: 100000, amountOptions: [], maskedServiceAccount: "****1234" },
    cashbackBps: 200, cashbackPolicyVersion: 999, detailsConfirmed: true,
    rraDistribution: { sharedAmount: 150, customerCashback: 75, besoftShare: 37,
      adminShare: 38, collectionRemainder: 1151 },
    savingsReceiver: "250794230137", savingsSettingsVersion: 0,
  };
  let submitted: Record<string, unknown> | undefined;
  const api = async (_channel: string, path: string, method?: string, body?: unknown) => {
    assert.ok(path.endsWith("/orders") && method === "POST");
    submitted = body as Record<string, unknown>;
    return { id: "ba8e612a-95a1-4f27-8ea5-6b2447cfad10", status: "payment_pending" } as never;
  };
  const confirmed = await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "250780000004", state, text: "1",
  }, api);
  assert.match(confirmed.text, /75 RWF/);
  assert.match(confirmed.text, /BESOFT: 37 RWF; Admin: 38 RWF/);
  assert.match(confirmed.text, /1,301/);
  assert.match(confirmed.text, /Service charge: 300 RWF/);
  assert.doesNotMatch(confirmed.text, /250794230137/);
  await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "250780000004", state: confirmed.state, text: "*OK*",
  }, api);
  assert.equal(submitted?.policyVersion, 0);
  assert.equal(submitted?.payerPhone, "250780000004");
  assert.equal(submitted?.amount, 1001);
  assert.equal(submitted?.cashbackPolicyVersion, undefined);
  const savings = await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "250780000004", state, text: "2",
  }, api);
  assert.match(savings.text, /Savings in Ejoheza/);
  assert.doesNotMatch(savings.text, /250794230137/);
  const card = await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "250780000004", state: { ...state, step: "payment_method",
      paymentOptions: { playpawa: true, besoft: true, stripeCard: true } }, text: "card",
  }, api);
  assert.equal(card.state.step, "payment_method");
  assert.notEqual(card.state.paymentProvider, "stripe");
});

test("legacy supplier-detail checkpoint advances without another confirmation prompt", async () => {
  const state: MonetixUtilityConversationState = {
    step: "details",
    locale: "en",
    selectedService: { verticalId: "airtime", name: "Airtime" },
    serviceAccountNumber: "250788123456",
    quote: {
      quoteId: "6c9d1cb3-91b2-4c32-9d11-102ca658f823",
      serviceName: "Airtime",
      productName: "100 RWF airtime",
      pricingType: "flexible",
      minAmount: 50,
      maxAmount: 1000,
      amountOptions: [{ amount: 100, label: "100 RWF" }],
      recipientName: "Test Recipient",
      mtnRecipientVerified: true,
    },
  };
  const result = await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "250780000004", state, text: "OK",
  }, async () => ({}) as never);
  assert.equal(result.state.step, "amount");
  assert.match(result.text, /Choose an amount to pay by replying with its number/);
  assert.doesNotMatch(result.text, /Reply OK if correct/);
});

test("Ejoheza WhatsApp choices, statuses and captions never expose or retain the receiving phone", async () => {
  const receiver = "250790000003";
  for (const locale of ["rw", "en", "sw", "fr"] as const) {
    const state: MonetixUtilityConversationState & { savingsReceiver: string } = {
      step: "reward", locale, amount: 1000, totalAmount: 1000,
      paymentProvider: "mobile_money", payerPhone: "250780000001", detailsConfirmed: true,
      savingsReceiver: receiver, savingsSettingsVersion: 0, cashbackBps: 200,
      quote: { quoteId: randomUUID(), serviceName: "Airtime", productName: "Synthetic airtime",
        pricingType: "flexible", minAmount: 50, maxAmount: 10000, amountOptions: [] },
    };
    const confirmed = await advanceMonetixUtilityConversation({
      channel: "whatsapp", phone: "250780000001", state, text: "2",
    }, async () => { throw new Error("Choosing a reward destination must not start a payment"); });
    assert.equal(confirmed.state.rewardDestination, "ejoheza");
    assert.ok(!Object.hasOwn(confirmed.state, "savingsReceiver"));
    assert.doesNotMatch(confirmed.text, /250790000003|0790000003/);
    for (const status of ["pending", "paid", "review"] as const) {
      const cashback = { amount: 20, state: status, reference: "SYNTHETIC-MOBILE-ID", rewardDestination: "ejoheza" as const };
      assert.doesNotMatch(cashbackCustomerLine(cashback, locale), /250790000003|0790000003/);
      assert.doesNotMatch(monetixWhatsAppReceiptCaption({
        locale, reference: "SYNTHETIC-ORDER", cashback,
      }), /250790000003|0790000003/);
    }
  }
});

test("customer copy labels separate provider success without claiming wallet receipt", () => {
  const text = cashbackCustomerLine({
    amount: 2,
    state: "review",
    providerDisbursementConfirmed: true,
    providerReference: "PROVIDER-REF",
    rewardDestination: "cashback",
  }, "en");
  assert.match(text, /provider confirms the 2 RWF cashback transfer/);
  assert.match(text, /wallet receipt is not independently verified/);
  assert.doesNotMatch(text, /returned|received in Mobile Money/i);
});

test("normalizes only supported Rwanda Mobile Money numbers", () => {
  assert.equal(normalizeMonetixChannelPhone("0788 123 456"), "250788123456");
  assert.equal(normalizeMonetixChannelPhone("+250 789 123 456"), "250789123456");
  assert.equal(normalizeMonetixChannelPhone("255 712 345 678"), null);
  assert.equal(normalizeMonetixChannelPhone("25078812345"), null);
});

test("validates the Motari field names and rejects foreign or malformed sessions", () => {
  const valid = {
    Country: "Rwanda", input: "", language: "rw", msisdn: "0788123456",
    networkCode: "MTN", newRequest: "true", sessionId: "session-1234",
  };
  assert.deepEqual(parseMotariUssdInput(valid), {
    ...valid, msisdn: valid.msisdn,
  });
  assert.equal(parseMotariUssdInput({ ...valid, Country: "Tanzania" }), null);
  assert.equal(parseMotariUssdInput({ ...valid, sessionId: "?" }), null);
  assert.equal(motariUssdAuthorized("Bearer abc", { MOTARI_USSD_SHARED_SECRET: testSecret }), false);
  assert.equal(motariUssdAuthorized(`Bearer ${testSecret}`, { MOTARI_USSD_SHARED_SECRET: testSecret }), true);
  assert.equal(motariUssdAuthorized(`Bearer ${testSecret}`, {}), false);
});

test("uses FC to continue Motari sessions and FB to end them", () => {
  assert.deepEqual(motariUssdResponse("Choose a service"), { action: "FC", message: "Choose a service" });
  assert.deepEqual(motariUssdResponse("Done", true, { MOTARI_USSD_END_ACTION: "FB" }), { action: "FB", message: "Done" });
});

test("ends Motari sessions for both cancellation replies", () => {
  assert.equal(isTerminalMotariMessage("Cancelled. No new payment was started."), true);
  assert.equal(isTerminalMotariMessage("Purchase cancelled. No new payment was requested."), true);
  assert.equal(isTerminalMotariMessage("Choose a service number."), false);
  assert.deepEqual(motariUssdResponse(
    "Cancelled. No new payment was started.",
    isTerminalMotariMessage("Cancelled. No new payment was started."),
    { MOTARI_USSD_END_ACTION: "FB" },
  ), { action: "FB", message: "Cancelled. No new payment was started." });
});

test("readiness reports configuration presence without exposing any credentials", () => {
  const ready = monetixUtilityChannelReadiness({
    MOTARI_USSD_SHARED_SECRET: testSecret,
    MOTARI_USSD_END_ACTION: "FB",
    MONETIX_WHATSAPP_APP_SECRET: testSecret,
    MONETIX_WHATSAPP_ACCESS_TOKEN: "synthetic-token",
    MONETIX_WHATSAPP_WABA_ID: "123456789",
    MONETIX_WHATSAPP_PHONE_NUMBER_ID: "987654321",
  });
  assert.deepEqual(ready, {
    motariAuthConfigured: true,
    motariEndActionConfigured: true,
    whatsappWebhookConfigured: true,
    whatsappSenderConfigured: true,
    assistantMode: "scripted",
  });
  assert.equal(JSON.stringify(ready).includes("synthetic-token"), false);
  assert.equal(monetixUtilityChannelReadiness({}).motariAuthConfigured, false);
});

test("queues only valid inbound Monetix text and accepts real Meta wamid punctuation", () => {
  const body = Buffer.from(JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{
      id: "123456789",
      changes: [{
        field: "messages",
        value: {
          metadata: { phone_number_id: "987654321" },
          messages: [{ id: "wamid.HBgM1234567890==", from: "250788123456", type: "text", text: { body: "MENU" } }],
        },
      }],
    }],
  }));
  assert.deepEqual(parseMonetixWhatsAppMessages(body, "123456789", "987654321"), {
    messages: [
    { id: "wamid.HBgM1234567890==", phone: "250788123456", text: "MENU" },
    ],
    observedMessages: 1,
    ignoredSenderMessages: 0,
    unsupportedTypes: 0,
    invalidRecipientMessages: 0,
  });
  assert.equal(parseMonetixWhatsAppMessages(body, "other-account", "987654321"), null);
  assert.equal(parseMonetixWhatsAppMessages(Buffer.from("{"), "123456789", "987654321"), null);
});

test("WhatsApp utility copy uses Monetise branding without changing secure receipt links", () => {
  assert.equal(
    monetixWhatsAppBrandCopy("MONETIX utilities support at https://monetix.it/qtone/r/123#token"),
    "MONETISE utilities support at https://monetix.it/qtone/r/123#token",
  );
  assert.equal(monetixWhatsAppBrandCopy("Monetix is ready."), "Monetise is ready.");
});

test("WhatsApp receipt attachment parsing accepts only secure compact Monetix receipt references", () => {
  const orderId = "ba8e612a-95a1-4f27-8ea5-6b2447cfad10";
  const token = "A".repeat(43);
  const link = buildCompactQtoneReceiptLink({
    origin: "https://monetix.it", appPath: "/qtone/utilities", orderId, token,
  });
  assert.ok(link);
  assert.deepEqual(receiptReferenceFromLink(link), { orderId, token });
  assert.equal(receiptReferenceFromLink(link.replace("monetix.it", "attacker.example")), null);
});

test("queues WhatsApp interactive choices and responds to unreadable message types", () => {
  const body = Buffer.from(JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{
      id: "123456789",
      changes: [{
        field: "messages",
        value: {
          metadata: { phone_number_id: "987654321" },
          messages: [
            { id: "wamid.button.12345", from: "250788123456", type: "interactive", interactive: { button_reply: { id: "airtime", title: "Airtime" } } },
            { id: "wamid.list.12345", from: "250788123456", type: "interactive", interactive: { list_reply: { id: "bundle-100", title: "100 RWF" } } },
            { id: "wamid.image.12345", from: "250788123456", type: "image", image: { id: "private-media-id" } },
          ],
        },
      }],
    }],
  }));
  const parsed = parseMonetixWhatsAppMessages(body, "123456789", "987654321");
  assert.deepEqual(parsed?.messages, [
    { id: "wamid.button.12345", phone: "250788123456", text: "Airtime" },
    { id: "wamid.list.12345", phone: "250788123456", text: "100 RWF" },
    { id: "wamid.image.12345", phone: "250788123456", text: "__unsupported_message__" },
  ]);
  assert.equal(parsed?.observedMessages, 3);
  assert.equal(parsed?.unsupportedTypes, 1);
});

test("queues valid international WhatsApp senders without expanding utility payment markets", () => {
  const body = Buffer.from(JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{
      id: "123456789",
      changes: [{
        field: "messages",
        value: {
          metadata: { phone_number_id: "987654321" },
          messages: [{ id: "wamid.tz.12345", from: "255679191699", type: "text", text: { body: "MENU" } }],
        },
      }],
    }],
  }));
  const parsed = parseMonetixWhatsAppMessages(body, "123456789", "987654321");
  assert.deepEqual(parsed?.messages, [
    { id: "wamid.tz.12345", phone: "255679191699", text: "MENU" },
  ]);
  assert.equal(parsed?.invalidRecipientMessages, 0);
});

test("WhatsApp users outside Rwanda can open the menu and browse utilities", async () => {
  const result = await advanceMonetixUtilityConversation({
    channel: "whatsapp",
    state: { step: "menu" },
    phone: "255679191699",
    text: "MENU",
  }, async () => ({ services: [{ verticalId: "airtime", name: "Airtime" }] }) as never);
  assert.match(result.text, /^BEPAY POCHI\nMONETISE\n(?:Welcome to BePay Pochi app|Murakaza neza kuri BePay Pochi app)\./);
  assert.match(result.text, /1\. Airtime/);
});

test("WhatsApp utility pages expose the full catalog, including electricity beyond the first page", async () => {
  const previousSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const services = Array.from({ length: 12 }, (_, index) => ({
    verticalId: index === 9 ? "electricity" : `service-${index + 1}`,
    name: index === 9 ? "Electricity" : `Service ${index + 1}`,
  }));
  try {
    const next = await advanceMonetixUtilityConversation({
      channel: "whatsapp", phone: "255679191699",
      state: { step: "menu", services, servicePage: 0 }, text: "NEXT",
    });
    assert.match(next.text, /MONETISE UTILITIES \(2\/2\)/);
    assert.match(next.text, /1\. Electricity/);
    assert.match(next.text, /Reply BACK for previous services/);
    assert.doesNotMatch(next.text, /Reply NEXT for more services/);

    const selected = await advanceMonetixUtilityConversation({
      channel: "whatsapp", phone: "255679191699", state: next.state, text: "1",
    });
    assert.equal(selected.state.selectedService?.verticalId, "electricity");
    assert.match(selected.text, /Enter the electricity meter number/);
  } finally {
    if (previousSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previousSecret;
  }
});

test("Rwanda WhatsApp customers can select every supplier utility with a Kinyarwanda welcome", async () => {
  const services = [
    { verticalId: "airtime", name: "Airtime" },
    { verticalId: "ers", name: "Voice and Data Bundles" },
    { verticalId: "paytv", name: "Pay Television" },
    { verticalId: "tax", name: "RRA Taxes" },
    { verticalId: "cash", name: "Cash In/Out" },
    { verticalId: "electricity", name: "Electricity" },
  ];
  const menu = await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "+250788123456", state: { step: "menu" }, text: "MENU",
  }, async () => ({ services }) as never);
  assert.match(menu.text, /Murakaza neza kuri BePay Pochi app/);
  assert.ok(menu.text.startsWith("BEPAY POCHI\nMONETISE\nMurakaza neza kuri BePay Pochi app.\nKwizigamira muri EjoHeza ni amahitamo meza kurusha ayandi.\nGura serivisi z'ibanze maze wizigamire amafaranga usubizwa."));
  assert.doesNotMatch(menu.text, /Welcome to/);
  for (const [index, service] of services.entries()) {
    assert.ok(menu.text.includes(`${index + 1}. ${service.name}`));
    const selected = await advanceMonetixUtilityConversation({
      channel: "whatsapp", phone: "+250788123456", state: menu.state, text: String(index + 1),
    });
    assert.equal(selected.state.step, "account");
    assert.equal(selected.state.selectedService?.verticalId, service.verticalId);
    assert.equal(selected.state.locale, "rw");
  }
});

test("every utility stays reachable when the WhatsApp catalog spans several pages", async () => {
  const services = Array.from({ length: 28 }, (_, index) => ({
    verticalId: `utility-${index}`, name: `Utility ${index}`,
  }));
  let state: MonetixUtilityConversationState = { step: "menu", services };
  for (let index = 0; index < services.length; index++) {
    if (index > 0 && index % 9 === 0) {
      const next = await advanceMonetixUtilityConversation({
        channel: "whatsapp", phone: "250788123456", state, text: "NEXT",
      });
      state = next.state;
    }
    const selected = await advanceMonetixUtilityConversation({
      channel: "whatsapp", phone: "250788123456", state, text: String(index % 9 + 1),
    });
    assert.equal(selected.state.selectedService?.verticalId, services[index].verticalId);
  }
});

test("receipt recipient lookup uses the WhatsApp session linked to its order", async () => {
  const previousSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const externalSessionId = `receipt-recipient-${randomUUID()}`;
  const orderId = randomUUID();
  try {
    await processMonetixUtilityChannelMessage({
      channel: "whatsapp", externalSessionId, phone: "255679191699", text: "MENU",
    }, async () => ({ services: [] }) as never);
    await db.update(monetixUtilityChannelSessionsTable).set({ utilityOrderId: orderId })
      .where(eq(monetixUtilityChannelSessionsTable.externalSessionId, externalSessionId));
    assert.equal(await findMonetixWhatsAppPhoneForOrder(orderId), "+255679191699");
  } finally {
    await db.delete(monetixUtilityChannelSessionsTable)
      .where(eq(monetixUtilityChannelSessionsTable.externalSessionId, externalSessionId));
    if (previousSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previousSecret;
  }
});

test("WhatsApp receipt goes to the chat number, not a separate Mobile Money payer", () => {
  assert.equal(
    monetixWhatsAppReceiptRecipient("255679191699", "250783675472"),
    "+255679191699",
  );
  assert.equal(monetixWhatsAppReceiptRecipient(null, "250783675472"), "+250783675472");
  assert.equal(monetixWhatsAppReceiptRecipient("not-a-phone", null), null);
});

test("a rejected electricity meter gets a clear no-payment response and can be corrected", async () => {
  const previousSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  try {
    const result = await advanceMonetixUtilityConversation({
      channel: "whatsapp",
      phone: "255679191699",
      state: {
        step: "account",
        services: [{ verticalId: "electricity", name: "Electricity" }],
        selectedService: { verticalId: "electricity", name: "Electricity" },
      },
      text: "1234567890",
    }, async () => {
      throw new Error("The supplier could not validate this electricity meter number. Check it and try again. No payment was started.");
    });
    assert.match(result.text, /electricity meter number/);
    assert.match(result.text, /No payment was started/);
    assert.equal(result.state.step, "account");
    assert.equal(result.action, "account_validation_failed");
  } finally {
    if (previousSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previousSecret;
  }
});

test("WhatsApp claims wallet receipt only when a Mobile Money transaction ID exists", async () => {
  const turn = (state: "paid" | "pending" | "review", reference: string | null = null) => advanceMonetixUtilityConversation({
    channel: "whatsapp",
    phone: "250788123456",
    state: { step: "pending", orderId: "ba8e612a-95a1-4f27-8ea5-6b2447cfad10" },
    text: "STATUS",
  }, async () => ({
    id: "ba8e612a-95a1-4f27-8ea5-6b2447cfad10",
    status: "delivered",
    cashback: { amount: 2, state, reference },
  }) as never);
  const paid = await turn("paid", "REAL-MOMO-TXN-ID");
  assert.match(paid.text, /Serivisi yatanzwe/);
  assert.match(paid.text, /2 RWF yemejwe ko yageze kuri Mobile Money yawe\. Ref REAL-MOMO-TXN-ID/);
  assert.match(paid.text, /REAL-MOMO-TXN-ID/);
  assert.doesNotMatch(paid.text, /Reply STATUS/);
  // Without a Mobile Money financial reference the customer sees a neutral in-progress line,
  // never a completed claim and never the old "not verified" wording.
  for (const pending of [await turn("paid"), await turn("pending"), await turn("review")]) {
    assert.match(pending.text, /arimo kugenzurwa|2 RWF birimo koherezwa/);
    assert.doesNotMatch(pending.text, /ntibiremezwa|not verified|yoherejwe kuri|yasubijwe/);
  }
});

test("Rwanda numbers default to Kinyarwanda, other numbers to English, and customers can switch", async () => {
  const api = async () => ({ services: [{ verticalId: "airtime", name: "Airtime" }] }) as never;
  const rwanda = await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "250788123456", state: { step: "menu" }, text: "MENU",
  }, api);
  assert.match(rwanda.text, /Murakaza neza kuri BePay Pochi app/);
  assert.equal(rwanda.state.locale, "rw");
  const foreign = await advanceMonetixUtilityConversation({
    channel: "whatsapp", phone: "255679191699", state: { step: "menu" }, text: "MENU",
  }, api);
  assert.match(foreign.text, /Welcome to BePay Pochi app/);
  assert.ok(foreign.text.startsWith("BEPAY POCHI\nMONETISE\nWelcome to BePay Pochi app.\nSavings with Ejoheza the best choice\nBuy UTILITIES and save cashback"));
  assert.equal(foreign.state.locale, "en");
  for (const [command, locale, phrase] of [
    ["SW", "sw", /Karibu kwenye BePay Pochi app/],
    ["francais", "fr", /Bienvenue sur l'application BePay Pochi/],
    ["EN", "en", /Welcome to BePay Pochi app/],
  ] as const) {
    const switched = await advanceMonetixUtilityConversation({
      channel: "whatsapp", phone: "250788123456", state: rwanda.state, text: command,
    }, api);
    assert.equal(switched.state.locale, locale);
    assert.match(switched.text, phrase);
    const next = await advanceMonetixUtilityConversation({
      channel: "whatsapp", phone: "250788123456", state: switched.state, text: "1",
    }, api);
    assert.equal(next.state.locale, locale, "choice persists across steps");
  }
});

test("WhatsApp PDF caption repeats the electricity token and only claims cashback with proof", () => {
  const caption = monetixWhatsAppReceiptCaption({
    locale: "rw", reference: "BA8E612A", voucher: "1234-5678-9012-3456-7890", units: "5.2 kWh",
    cashback: { amount: 20, state: "paid", reference: "b2616005-2087-4289-b2ab-721c48c44b7a" },
    receiptNumber: "00042",
  });
  assert.match(caption, /TOKEN y'amashanyarazi: 1234-5678-9012-3456-7890/);
  assert.match(caption, /Ingano: 5\.2 kWh/);
  assert.match(caption, /20 RWF yemejwe ko yageze kuri Mobile Money yawe/);
  assert.match(caption, /00042/);
  const pending = monetixWhatsAppReceiptCaption({
    locale: "en", reference: "BA8E612A", voucher: null,
    cashback: { amount: 20, state: "review", reference: null },
  });
  assert.doesNotMatch(pending, /TOKEN|not verified/);
  assert.match(pending, /cashback is being checked\. Do not pay again/);
});

test("internal utility requests require a fresh HMAC from loopback and bind the exact path", () => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const path = "/api/qtone/utilities/validate";
  const headers = makeMonetixUtilityChannelHeaders("whatsapp", "POST", path, {
    verticalId: "airtime", customerAccountNumber: "250788123456",
  });
  const request = (remoteAddress: string, requestPath: string) => ({
    get(name: string) { return headers[name.toLowerCase()] ?? undefined; },
    method: "POST",
    originalUrl: requestPath,
    body: { verticalId: "airtime", customerAccountNumber: "250788123456" },
    socket: { remoteAddress },
  }) as unknown as Request;
  try {
    assert.equal(verifyMonetixUtilityChannelRequest(request("::ffff:127.0.0.1", path)), "whatsapp");
    assert.equal(verifyMonetixUtilityChannelRequest(request("203.0.113.9", path)), null);
    assert.equal(verifyMonetixUtilityChannelRequest(request("::ffff:127.0.0.1", `${path}/other`)), null);
    assert.equal(verifyMonetixUtilityChannelRequest(request("::ffff:127.0.0.1", path)), "whatsapp");
  } finally {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  }
});

test("USSD responses stay within the documented screen length", () => {
  const result = motariUssdResponse("x".repeat(1000));
  assert.equal(result.action, "FC");
  assert.equal(result.message.length, 480);
});

async function exerciseMockedPurchase(
  finalOrderStatus: "delivered" | "payment_failed",
  channel: "ussd" | "whatsapp",
  rewardChoice: "1" | "2" = "1",
  selectedProvider: "playpawa" | "besoft" = "besoft",
  showBothProviders = false,
) {
  const priorSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const calls: Array<{ path: string; method: string; body: unknown }> = [];
  let methodOptionsText = "";
  const api = async (
    _channel: "ussd" | "whatsapp",
    path: string,
    method: "GET" | "POST" = "GET",
    body?: unknown,
  ) => {
    calls.push({ path, method, body });
    if (path.endsWith("/catalog")) {
      return {
        services: [{ verticalId: "airtime", name: "Airtime" }],
        playpawaAvailable: selectedProvider === "playpawa" || showBothProviders,
        besoftAvailable: true,
      } as never;
    }
    if (path.endsWith("/validate")) {
      return {
        quoteId: "6c9d1cb3-91b2-4c32-9d11-102ca658f823",
        receiptToken: "A".repeat(43),
        serviceName: "Airtime", productName: "Airtime", pricingType: "fixed",
        minAmount: 50, maxAmount: 10000,
        amountOptions: [{ amount: 100, label: "100 RWF" }],
        mtnRecipientVerified: true, recipientName: "Test Recipient",
        maskedServiceAccount: "****3456",
      } as never;
    }
    if (path.endsWith("/verify-payer")) return {
      network: "MTN", verified: true, registeredName: "Payer Sample", reason: null,
    } as never;
    if (path.includes("/charge-quote")) return { totalAmount: 100, policyVersion: 2 } as never;
    if (path.endsWith("/orders") && method === "POST") {
      return { id: "ba8e612a-95a1-4f27-8ea5-6b2447cfad10", status: "payment_pending" } as never;
    }
    if (path.includes("/receipt-link")) return {
      receiptUrl: "https://monetix.it/qtone/r/receipt#token",
    } as never;
    if (path.includes("/orders/")) return { id: "ba8e612a-95a1-4f27-8ea5-6b2447cfad10", status: finalOrderStatus } as never;
    throw new Error(`Unexpected mocked utility request: ${path}`);
  };
  try {
    let state: MonetixUtilityConversationState = { step: "menu", locale: "en" };
    const turn = async (text: string) => {
      const result = await advanceMonetixUtilityConversation({
        channel,
        state,
        phone: channel === "whatsapp" ? "255679191699" : "250788123456",
        text,
      }, api);
      state = result.state;
      return result;
    };
    const menu = await turn("menu");
    assert.match(menu.text, /^BEPAY POCHI\nMONETISE\nWelcome to BePay Pochi app\./);
    assert.match(menu.text, /1\. Airtime/);
    const account = await turn("1");
    assert.match(account.text, /Enter the recipient phone number/);
    await turn("250788123456");
    assert.equal(state.step, "amount");
    let confirm;
    if (channel === "whatsapp") {
      const methodPrompt = await turn("1");
      methodOptionsText = methodPrompt.text;
      assert.match(methodPrompt.text, selectedProvider === "playpawa" || showBothProviders
        ? /M Mobile Money.*B Mobile Money/s : /B Mobile Money/);
      const methodChoice = selectedProvider === "playpawa" ? "1" : showBothProviders ? "2" : "1";
      const payerPrompt = await turn(methodChoice);
      assert.match(payerPrompt.text, /Number to debit[\s\S]*Rwanda MTN Mobile Money number to charge/);
      assert.equal(calls.some(call => call.path.endsWith("/orders") && call.method === "POST"), false);
      const invalidPayer = await turn("255679191699");
      assert.match(invalidPayer.text, /Enter a valid Rwanda MTN Mobile Money number/);
      assert.equal(calls.some(call => call.path.endsWith("/orders") && call.method === "POST"), false);
      confirm = await turn("250783675472");
      assert.equal(state.step, "reward");
    } else {
      confirm = await turn("1");
      assert.equal(state.step, "reward");
    }
    assert.match(confirm.text, channel === "whatsapp" ? /Reply 1 or 2 to request payment now/ : /Choose 1\/2 to pay/);
    assert.doesNotMatch(confirm.text, /reply \*OK\* to request payment/);
    assert.match(confirm.text, /Total: 100 RWF/);
    assert.match(confirm.text, channel === "whatsapp" ? /Choose your 2 RWF cashback/ : /Reward: 2 RWF/);
    if (channel === "whatsapp") {
      assert.match(confirm.text, /Debit: \+250783675472 · Payer Sample/);
      assert.match(confirm.text, new RegExp(`${selectedProvider === "besoft" ? "B" : "M"} Mobile Money`));
    }
    assert.match(confirm.text, channel === "whatsapp"
      ? /Recipient: 250788123456 · Test Recipient \(MTN verified\)/
      : /Recipient: 250788123456/);
    if (channel === "ussd") assert.ok(confirm.text.length <= 480, "USSD payment choices must not be truncated");
    if (channel === "ussd") assert.match(confirm.text, /Reward: 2 RWF/);
    assert.equal(calls.some(call => call.path.endsWith("/orders") && call.method === "POST"), false);
    const payment = await turn(rewardChoice);
    assert.equal(state.step, "pending");
    assert.match(payment.text, /Approve it on your phone/);
    assert.match(payment.text, /check pending transactions in your Mobile Money app/i);
    assert.doesNotMatch(payment.text, /Reply STATUS/);
    const orderCall = calls.find(call => call.path.endsWith("/orders") && call.method === "POST");
    assert.ok(orderCall);
    assert.deepEqual(orderCall.body, {
      quoteId: "6c9d1cb3-91b2-4c32-9d11-102ca658f823",
      amount: 100,
      payerPhone: channel === "whatsapp" ? "250783675472" : "250788123456",
      paymentProvider: channel === "whatsapp" ? selectedProvider : "besoft",
      cashbackPolicyVersion: state.cashbackPolicyVersion ?? 0,
      policyVersion: 2,
      recipientConfirmed: true,
      detailsConfirmed: true,
      rewardDestination: rewardChoice === "2" ? "ejoheza" : "cashback",
      ...(rewardChoice === "2" ? { savingsSettingsVersion: state.savingsSettingsVersion } : {}),
    });
    const status = await turn("STATUS");
    assert.equal(calls.filter(call => call.path.endsWith("/orders") && call.method === "POST").length, 1);
    return { status, calls, methodOptionsText };
  } finally {
    if (priorSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = priorSecret;
  }
}

test("mocked WhatsApp purchase reaches the shared Mobile Money order and delivered status", async () => {
  const { status, calls, methodOptionsText } = await exerciseMockedPurchase("delivered", "whatsapp");
  assert.match(methodOptionsText, /B Mobile Money/);
  assert.doesNotMatch(methodOptionsText, /M Mobile Money/);
  assert.match(status.text, /Service delivered/);
  assert.match(status.text, /\[\[BEPAY_RECEIPT_PDF:https:\/\/monetix\.it\/qtone\/r\/receipt#token\]\]/);
  assert.equal(calls.some(call => call.path.includes("/orders/ba8e612a-95a1-4f27-8ea5-6b2447cfad10")), true);
  const receiptCall = calls.find(call => call.path.includes("/receipt-link"));
  assert.deepEqual(receiptCall?.body, { receiptToken: "A".repeat(43) });
  const orderCall = calls.find(call => call.path.endsWith("/orders") && call.method === "POST");
  assert.equal((orderCall?.body as Record<string, unknown>)?.paymentProvider, "besoft");
});

test("WhatsApp displays both enabled providers and submits the customer's exact choice", async () => {
  const besoft = await exerciseMockedPurchase("payment_failed", "whatsapp", "1", "besoft", true);
  assert.match(besoft.methodOptionsText, /1\. M Mobile Money \(MoPay\)/);
  assert.match(besoft.methodOptionsText, /2\. B Mobile Money \(BeSoft\)/);
  const besoftOrder = besoft.calls.find(call => call.path.endsWith("/orders") && call.method === "POST");
  assert.equal((besoftOrder?.body as Record<string, unknown>)?.paymentProvider, "besoft");

  const mopay = await exerciseMockedPurchase("payment_failed", "whatsapp", "1", "playpawa", true);
  const mopayOrder = mopay.calls.find(call => call.path.endsWith("/orders") && call.method === "POST");
  assert.equal((mopayOrder?.body as Record<string, unknown>)?.paymentProvider, "playpawa");
});

test("WhatsApp Ejoheza choice reaches payment with an explicit receiver version", async () => {
  const { calls } = await exerciseMockedPurchase("delivered", "whatsapp", "2");
  const body = calls.find(call => call.path.endsWith("/orders") && call.method === "POST")!.body as Record<string,unknown>;
  assert.equal(body.rewardDestination, "ejoheza");
  assert.equal(typeof body.savingsSettingsVersion, "number");
  assert.equal(body.payerPhone, "250783675472");
});

test("account prompts name the precise number or reference required by each utility", async () => {
  for (const [service, expected] of [
    [{ verticalId: "airtime", name: "Airtime" }, "recipient phone number"],
    [{ verticalId: "data_bundle", name: "MTN Data Bundle" }, "recipient phone number"],
    [{ verticalId: "voice", name: "Voice bundles" }, "recipient phone number"],
    [{ verticalId: "electricity", name: "Electricity" }, "meter number"],
    [{ verticalId: "startimes", name: "TV" }, "decoder or smartcard number"],
    [{ verticalId: "rra", name: "RRA" }, "RRA payment code"],
  ] as const) {
    const result = await advanceMonetixUtilityConversation({
      channel: "ussd", state: { step: "menu", services: [service], locale: "en" },
      phone: "250788123456", text: "1",
    });
    assert.match(result.text, new RegExp(expected));
  }
});

test("WhatsApp bank-card checkout skips MoMo phone and cashback, then returns a hosted link", async () => {
  const priorSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const orderId = "ba8e612a-95a1-4f27-8ea5-6b2447cfad10";
  const checkoutUrl = "https://checkout.stripe.com/c/pay/cs_test_example";
  const calls: Array<{ path: string; method: string; body: unknown }> = [];
  const api = async (
    _channel: "ussd" | "whatsapp",
    path: string,
    method: "GET" | "POST" = "GET",
    body?: unknown,
  ) => {
    calls.push({ path, method, body });
    if (path.endsWith("/catalog")) return {
      services: [{ verticalId: "airtime", name: "Airtime" }],
      playpawaAvailable: false, besoftAvailable: true, stripeCardAvailable: true,
    } as never;
    if (path.endsWith("/validate")) return {
      quoteId: "6c9d1cb3-91b2-4c32-9d11-102ca658f823",
      serviceName: "Airtime", productName: "Airtime", pricingType: "fixed",
      minAmount: 1_000, maxAmount: 10_000, amountOptions: [{ amount: 2_000, label: "2,000 RWF" }],
      maskedServiceAccount: "****3456",
    } as never;
    if (path.includes("/charge-quote")) return { totalAmount: 2_000, policyVersion: 0 } as never;
    if (path.endsWith("/orders") && method === "POST") return {
      id: orderId, status: "payment_pending", collectionProvider: "stripe", checkoutUrl,
    } as never;
    if (path.includes("/orders/")) return {
      id: orderId, status: "payment_pending", collectionProvider: "stripe", checkoutUrl,
      totalAmount: 2_000, amount: 2_000,
    } as never;
    throw new Error(`Unexpected mocked utility request: ${path}`);
  };
  try {
    let state: MonetixUtilityConversationState = { step: "menu" };
    const turn = async (text: string) => {
      const result = await advanceMonetixUtilityConversation({
        channel: "whatsapp", state, phone: "255679191699", text,
      }, api);
      state = result.state;
      return result;
    };
    await turn("MENU");
    await turn("1");
    await turn("250788123456");
    const method = await turn("1");
    assert.equal(state.step, "payment_method");
    assert.match(method.text, /2\. Bank card/);
    const confirm = await turn("2");
    assert.equal(state.step, "confirm");
    assert.match(confirm.text, /No cashback on card/);
    assert.match(confirm.text, /Debit number: Not needed for card/);
    const payment = await turn("*OK*");
    assert.match(payment.text, new RegExp(checkoutUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    const orderCall = calls.find(call => call.path.endsWith("/orders") && call.method === "POST");
    assert.ok(orderCall);
    assert.deepEqual(orderCall.body, {
      quoteId: "6c9d1cb3-91b2-4c32-9d11-102ca658f823",
      amount: 2_000,
      paymentProvider: "stripe",
      policyVersion: 0,
      detailsConfirmed: true,
    });
    const status = await turn("STATUS");
    assert.match(status.text, /Secure card checkout is ready/);
    assert.match(status.text, /No cashback/);
  } finally {
    if (priorSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = priorSecret;
  }
});

test("mocked USSD purchase reaches the shared Mobile Money order and delivered status", async () => {
  const { status, calls } = await exerciseMockedPurchase("delivered", "ussd");
  assert.match(status.text, /Service delivered/);
  assert.doesNotMatch(status.text, /SMS/);
  assert.equal(calls.some(call => call.path.endsWith("/orders") && call.method === "POST"), true);
});

test("mocked failed payment does not become a billable USSD session", async () => {
  const { status } = await exerciseMockedPurchase("payment_failed", "ussd");
  assert.match(status.text, /Payment failed/);
  assert.deepEqual(monetixUtilitySessionBilling("ussd", "failed"), {
    billingStatus: "non_billable", billingAmount: 0, billedAt: null,
  });
  assert.equal(monetixUtilitySessionBilling("ussd", "completed").billingAmount, 10);
  assert.equal(monetixUtilitySessionBilling("whatsapp", "completed").billingAmount, 0);
});

test("repeated successful USSD status callbacks create one session billing record", async () => {
  const priorSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const sessionId = `test-${randomUUID()}`;
  const orderId = randomUUID();
  const api = async (
    _channel: "ussd" | "whatsapp",
    path: string,
    method: "GET" | "POST" = "GET",
  ) => {
    if (path.endsWith("/catalog")) return {
      services: [{ verticalId: "airtime", name: "Airtime" }],
      playpawaAvailable: false, besoftAvailable: true,
    } as never;
    if (path.endsWith("/validate")) return {
      quoteId: randomUUID(), serviceName: "Airtime", productName: "Airtime", pricingType: "fixed",
      minAmount: 50, maxAmount: 1000, amountOptions: [{ amount: 100, label: "100 RWF" }],
      mtnRecipientVerified: true, maskedServiceAccount: "****0000",
    } as never;
    if (path.includes("/charge-quote")) return { totalAmount: 100, policyVersion: 2 } as never;
    if (path.endsWith("/orders") && method === "POST") return { id: orderId, status: "payment_pending" } as never;
    if (path.includes("/orders/")) return { id: orderId, status: "delivered" } as never;
    throw new Error(`Unexpected mocked request: ${path}`);
  };
  try {
    for (const text of ["menu", "1", "250788000000", "1", "1", "*OK*", "STATUS", "STATUS"]) {
      await processMonetixUtilityChannelMessage({
        channel: "ussd", externalSessionId: sessionId, phone: "250788000000",
        text, countryCode: "RW", networkCode: "TEST",
      }, api);
    }
    const rows = await db.select().from(monetixUtilityChannelSessionsTable).where(and(
      eq(monetixUtilityChannelSessionsTable.channel, "ussd"),
      eq(monetixUtilityChannelSessionsTable.externalSessionId, sessionId),
    ));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "completed");
    assert.equal(rows[0].billingStatus, "billable");
    assert.equal(rows[0].billingAmount, 10);
  } finally {
    await db.delete(monetixUtilityChannelSessionsTable)
      .where(eq(monetixUtilityChannelSessionsTable.externalSessionId, sessionId));
    if (priorSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = priorSecret;
  }
});

test("timed-out USSD sessions stay recorded and nonbillable", async () => {
  const priorSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const sessionId = `test-${randomUUID()}`;
  const api = async () => ({ services: [{ verticalId: "airtime", name: "Airtime" }] }) as never;
  try {
    await processMonetixUtilityChannelMessage({
      channel: "ussd", externalSessionId: sessionId, phone: "250788000000",
      text: "menu", countryCode: "RW",
    }, api);
    await db.update(monetixUtilityChannelSessionsTable).set({
      lastInteractionAt: new Date(Date.now() - 10 * 60_000),
    }).where(eq(monetixUtilityChannelSessionsTable.externalSessionId, sessionId));
    const response = await processMonetixUtilityChannelMessage({
      channel: "ussd", externalSessionId: sessionId, phone: "250788000000",
      text: "1", countryCode: "RW",
    }, api);
    assert.match(response, /Igihe cyarangiye/);
    assert.equal(isTerminalMotariMessage(response), true);
    const [row] = await db.select().from(monetixUtilityChannelSessionsTable)
      .where(eq(monetixUtilityChannelSessionsTable.externalSessionId, sessionId));
    assert.equal(row.status, "timed_out");
    assert.equal(row.billingAmount, 0);
    assert.equal(row.billingStatus, "non_billable");
  } finally {
    await db.delete(monetixUtilityChannelSessionsTable)
      .where(eq(monetixUtilityChannelSessionsTable.externalSessionId, sessionId));
    if (priorSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = priorSecret;
  }
});

test("duplicate WhatsApp webhook message IDs are stored once", async () => {
  const priorSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = testSecret;
  const id = `wamid.test.${randomUUID()}`;
  const message = { id, phone: "250788000000", text: "menu" };
  try {
    await enqueueMonetixWhatsAppMessages([message, message]);
    const rows = await db.select().from(monetixUtilityChannelMessagesTable)
      .where(eq(monetixUtilityChannelMessagesTable.providerMessageId, id));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "pending");
    assert.notEqual(rows[0].messageCipher, "menu");
  } finally {
    await db.delete(monetixUtilityChannelMessagesTable)
      .where(eq(monetixUtilityChannelMessagesTable.providerMessageId, id));
    if (priorSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = priorSecret;
  }
});
