import assert from "node:assert/strict";
import { test } from "node:test";
import { GetQtoneCreatorDashboardResponse } from "@workspace/api-zod";
import {
  UTILITY_UNAVAILABLE_MESSAGE, utilitySupplierBalanceAvailable, utilityAmountAllowed,
  utilityCollectionStatus, utilityRecipientNameChanged, utilitySelectedBundle,
  isStarTimesService, isStarTimesBouquetOption, normalizeStarTimesDuration, starTimesBouquetDuration,
  isSafeUtilityExtraInfoKey,
  utilityRequiresBundleSelection,
} from "./qtone-utility-rules";
test("supplier float must cover the exact requested service before any debit", () => {
  assert.equal(utilitySupplierBalanceAvailable(999.99, 1000), false);
  assert.equal(utilitySupplierBalanceAvailable(1000, 1000), true);
  assert.equal(utilitySupplierBalanceAvailable(1000.01, 1000), true);
  assert.equal(utilitySupplierBalanceAvailable(0, 1000), false);
  assert.equal(utilitySupplierBalanceAvailable(-100, 1000), false);
  for (const invalid of [NaN, Infinity, -Infinity]) {
    assert.equal(utilitySupplierBalanceAvailable(invalid, 1000), false);
  }
  for (const invalid of [0, -1, 0.5, NaN, Infinity]) {
    assert.equal(utilitySupplierBalanceAvailable(1000, invalid), false);
  }
  // Only supplier service value is compared; RRA service charges are separate.
  assert.equal(utilitySupplierBalanceAvailable(1000, 1000), true);
  assert.equal(UTILITY_UNAVAILABLE_MESSAGE, "This service is temporarily unavailable. We'll be back soon.");
});
test("owner name is optional; only a changed returned name requires review", () => {
  assert.equal(utilityRecipientNameChanged(null, null), false);
  assert.equal(utilityRecipientNameChanged("", "   "), false);
  assert.equal(utilityRecipientNameChanged(null, "Example Owner"), false);
  assert.equal(utilityRecipientNameChanged("Example Owner", null), false);
  assert.equal(utilityRecipientNameChanged("Example Owner", " Example Owner "), false);
  assert.equal(utilityRecipientNameChanged("Example Owner", "Different Owner"), true);
});
import { efasheVendPayload, parseEfasheValidation, validateEfashePollEndpoint } from "./qtone-utilities-provider";

const fixed = { pricingType: "fixed" as const, minAmount: 0, maxAmount: 0, amountOptions: [{ amount: 1000 }, { amount: 5000 }] };
const flexible = { pricingType: "flexible" as const, minAmount: 500, maxAmount: 10000, amountOptions: [] };
test("fixed prices accept only supplier options", () => {
  assert.equal(utilityAmountAllowed(fixed, 1000), true);
  assert.equal(utilityAmountAllowed(fixed, 2000), false);
});
test("flexible prices enforce both inclusive boundaries", () => {
  for (const amount of [500, 10000]) assert.equal(utilityAmountAllowed(flexible, amount), true);
  for (const amount of [499, 10001]) assert.equal(utilityAmountAllowed(flexible, amount), false);
});
test("a bundle checkout can be limited to supplier-listed options", () => {
  const listed = { ...flexible, amountOptions: [{ amount: 500 }, { amount: 1000 }] };
  assert.equal(utilityAmountAllowed(listed, 500, true), true);
  assert.equal(utilityAmountAllowed(listed, 750, true), false);
  assert.equal(utilityAmountAllowed(flexible, 750, true), true);
});
test("eFashe stock SKU names are retained for the bundle picker", () => {
  const parsed = parseEfasheValidation({
    data: {
      pdtId: "bundle-product",
      pdtName: "Voice and Data Bundles",
      svcProviderName: "MTN",
      verticalId: "ers",
      customerAccountNumber: "250788000000",
      vendUnitId: "fixed",
      vendMin: 100,
      vendMax: 1000,
      selectAmount: [{ amount: 500, currency: "RWF" }, { amount: 1000, currency: "RWF" }],
      stock: [
        { skuId: "sku-500", skuName: "1 GB · 7 days", worth: 500 },
        { skuId: "sku-1000", skuName: "3 GB · 30 days", worth: 1000 },
      ],
      localStockMgt: true,
      stockedPdts: 2,
      trxResult: "direct_topup",
      trxId: "trx-bundles",
      availTrxBalance: 10000,
      deliveryMethods: [{ id: "direct_topup", name: "Direct top-up" }],
    },
  });
  assert.deepEqual(parsed.selectAmount, [
    { amount: 500, currency: "RWF", name: "1 GB · 7 days" },
    { amount: 1000, currency: "RWF", name: "3 GB · 30 days" },
  ]);
  assert.equal(parsed.customerAccountName, "");
});
test("eFashe validation returns the registered recipient name only when supplied", () => {
  const base = {
    pdtId: "airtime-product",
    pdtName: "Airtime",
    svcProviderName: "MTN",
    verticalId: "airtime",
    customerAccountNumber: "250788000000",
    vendUnitId: "flexible",
    vendMin: 100,
    vendMax: 250000,
    selectAmount: [],
    localStockMgt: false,
    stockedPdts: 0,
    trxResult: "direct_topup",
    trxId: "trx-airtime",
    availTrxBalance: 10000,
    deliveryMethods: [{ id: "direct_topup", name: "Direct top-up" }],
  };
  const verified = parseEfasheValidation({ data: { ...base, customerAccountName: "Sample Recipient" } });
  assert.equal(verified.customerAccountName, "Sample Recipient");
  const unavailable = parseEfasheValidation({ data: base });
  assert.equal(unavailable.customerAccountName, "");
});
const nestedCatalog = {
  pdtId: "bundle-product", pdtName: "Airtel Rwanda Bundles", svcProviderName: "Airtel Rwanda",
  verticalId: "ers", vendUnitId: "flexible", vendMin: 100, vendMax: 250000,
  selectAmount: null, stockExtraInfoKey: "bundle_id", stockStale: false,
  stock: [{ kind: "ers_bundle_group", label: "data", levelName: "package", items: [
    { kind: "ers_bundle_group", label: "daily", levelName: "duration", items: [
      { kind: "ers_bundle", id: "day-1", label: "Internet_500", price: 500, currency: "RWF", description: "Valid 1 day(s)" },
    ] },
    { kind: "ers_bundle_group", label: "weekly", levelName: "duration", items: [
      { kind: "ers_bundle", id: "week-1", label: "Weekly_500", price: 500, currency: "RWF", description: "Valid 7 day(s)" },
    ] },
    { kind: "ers_bundle_group", label: "monthly", levelName: "duration", items: [
      { kind: "ers_bundle", id: "month-1", label: "Monthly_5000", price: 5000, currency: "RWF", description: "Valid 30 day(s)" },
    ] },
  ] }],
  availTrxBalance: 100000, trxId: "nested-catalog", trxResult: "direct_topup",
  deliveryMethods: [{ id: "direct_topup", name: "Direct top-up" }],
};
test("nested daily, weekly and monthly bundles retain identities, groups and equal-price choices", () => {
  const options = parseEfasheValidation({ data: nestedCatalog }).selectAmount;
  assert.equal(options.length, 3);
  assert.deepEqual(options.map(o => [o.bundleId, o.duration, o.category, o.extraInfoKey]),
    [["day-1", "daily", "data", "bundle_id"], ["week-1", "weekly", "data", "bundle_id"], ["month-1", "monthly", "data", "bundle_id"]]);
  assert.equal(utilitySelectedBundle(options, "week-1", 500)?.name, "Weekly_500");
  assert.equal(utilitySelectedBundle(options, "day-1", 500)?.name, "Internet_500");
  assert.equal(utilitySelectedBundle(options, "week-1", 100), null);
  assert.equal(utilitySelectedBundle(options, "unknown", 500), null);
  assert.equal(utilitySelectedBundle(options, undefined, 500), null);
});
test("unknown bundle-selection metadata cannot become purchasable options", () => {
  assert.equal(parseEfasheValidation({ data: { ...nestedCatalog, stockExtraInfoKey: "__proto__" } }).selectAmount.length, 0);
  assert.equal(parseEfasheValidation({ data: { ...nestedCatalog, stockStale: true } }).stockStale, true);
});
test("StarTimes keeps named supplier bouquets with other validity periods selectable", () => {
  assert.equal(isStarTimesService("startimes", ""), true);
  assert.equal(isStarTimesService("television", "Star Times Rwanda"), true);
  assert.equal(utilityRequiresBundleSelection("tv", "StarTimes"), true);
  assert.equal(utilityRequiresBundleSelection("ers", "Voice and Data"), true);
  assert.equal(normalizeStarTimesDuration("Daily"), "daily");
  assert.equal(normalizeStarTimesDuration("weekly"), "weekly");
  assert.equal(normalizeStarTimesDuration("30 days"), "monthly");
  assert.equal(normalizeStarTimesDuration("7 day(s)"), "weekly");
  assert.equal(normalizeStarTimesDuration("14 days"), null);
  assert.equal(isStarTimesBouquetOption({ bundleId: "bouquet-1", label: "Family", duration: "monthly", extraInfoKey: "bundle_id" }), true);
  assert.equal(isStarTimesBouquetOption({ bundleId: "bouquet-1", label: "Family", duration: "monthly", extraInfoKey: "sku_id" }), true);
  assert.equal(isStarTimesBouquetOption({ bundleId: "bouquet-1", label: "Family", duration: "other", extraInfoKey: "bundle_id" }), true);
  assert.equal(isStarTimesBouquetOption({ bundleId: "bouquet-1", label: "Family", duration: "monthly", extraInfoKey: "__proto__" }), false);
  assert.equal(isStarTimesBouquetOption({ bundleId: "bouquet-1", duration: "monthly", extraInfoKey: "bundle_id" }), false);
  assert.equal(isSafeUtilityExtraInfoKey("sku_id"), true);
  assert.equal(isSafeUtilityExtraInfoKey("__proto__"), false);
  assert.equal(isSafeUtilityExtraInfoKey("bad-key"), false);
  assert.equal(starTimesBouquetDuration({ duration: "quarterly", label: "Family" }), "other");
  assert.equal(starTimesBouquetDuration({ description: "Valid 30 days", label: "Family" }), "monthly");
  assert.equal(starTimesBouquetDuration({ label: "Family" }), "other");
});
test("supplier bouquet ids and provider extra-info metadata are preserved", () => {
  const parsed = parseEfasheValidation({
    data: {
      pdtId: "startimes", pdtName: "StarTimes", svcProviderName: "StarTimes", verticalId: "startimes",
      customerAccountNumber: "decoder-1", vendUnitId: "fixed", vendMin: 500, vendMax: 3000,
      selectAmount: [
        { amount: 500, currency: "RWF", name: "Daily", bundleId: "day-500", duration: "daily" },
        { amount: 1200, currency: "RWF", name: "Weekly", bundleId: "week-1200", duration: "weekly" },
        { amount: 3000, currency: "RWF", name: "Monthly", bundleId: "month-3000", duration: "monthly" },
      ],
      stockExtraInfoKey: "bundle_id", localStockMgt: false, stockedPdts: 0,
      trxResult: "direct_topup", trxId: "startimes-catalog", availTrxBalance: 10000,
      deliveryMethods: [{ id: "direct_topup", name: "Direct top-up" }],
    },
  });
  assert.deepEqual(parsed.selectAmount.map(o => [o.bundleId, o.duration, o.extraInfoKey]),
    [["day-500", "daily", "bundle_id"], ["week-1200", "weekly", "bundle_id"], ["month-3000", "monthly", "bundle_id"]]);
});
test("equal-priced StarTimes packages keep each supplier ID and remain individually selectable", () => {
  const parsed = parseEfasheValidation({
    data: {
      pdtId: "startimes", pdtName: "StarTimes", svcProviderName: "StarTimes", verticalId: "startimes",
      customerAccountNumber: "decoder-1", vendUnitId: "fixed", vendMin: 1000, vendMax: 1000,
      selectAmount: [
        { amount: 1000, currency: "RWF", name: "Nova", bundleId: "antenna-nova", duration: "monthly" },
        { amount: 1000, currency: "RWF", name: "Nova Dish", bundleId: "dish-nova", duration: "monthly" },
      ],
      stockExtraInfoKey: "bundle_id", localStockMgt: false, stockedPdts: 0,
      trxResult: "direct_topup", trxId: "startimes-equal-price", availTrxBalance: 10000,
      deliveryMethods: [{ id: "direct_topup", name: "Direct top-up" }],
    },
  });
  assert.equal(parsed.selectAmount.length, 2);
  assert.deepEqual(parsed.selectAmount.map(o => o.bundleId), ["antenna-nova", "dish-nova"]);
  assert.equal(utilitySelectedBundle(parsed.selectAmount, "antenna-nova", 1000)?.name, "Nova");
  assert.equal(utilitySelectedBundle(parsed.selectAmount, "dish-nova", 1000)?.name, "Nova Dish");
});
test("StarTimes stock catalog keeps every named SKU, its duration and its provider key", () => {
  const parsed = parseEfasheValidation({
    data: {
      pdtId: "startimes", pdtName: "StarTimes", svcProviderName: "StarTimes", verticalId: "startimes",
      customerAccountNumber: "decoder-1", vendUnitId: "fixed", vendMin: 1200, vendMax: 1200,
      selectAmount: null, stockExtraInfoKey: "sku_id", stockStale: false,
      stock: [
        { skuId: "nova-monthly", skuName: "Nova", worth: 1200, duration: "monthly", currency: "RWF" },
        { skuId: "unique-special", skuName: "Unique Special", worth: 1200, duration: "quarterly", currency: "RWF" },
      ],
      localStockMgt: false, stockedPdts: 2, trxResult: "direct_topup", trxId: "startimes-stock",
      availTrxBalance: 10000, deliveryMethods: [{ id: "direct_topup", name: "Direct top-up" }],
    },
  });
  assert.deepEqual(parsed.selectAmount.map(o => [o.name, o.amount, o.bundleId, o.duration, o.extraInfoKey]), [
    ["Nova", 1200, "nova-monthly", "monthly", "sku_id"],
    ["Unique Special", 1200, "unique-special", "quarterly", "sku_id"],
  ]);
  assert.ok(parsed.selectAmount.every(option => isStarTimesBouquetOption({
    bundleId: option.bundleId, label: option.name,
    duration: starTimesBouquetDuration(option), extraInfoKey: option.extraInfoKey,
  })));
});
test("creator dashboard response omits internal fund totals and allocation percentages", () => {
  const response = GetQtoneCreatorDashboardResponse.parse({
    fundSummary: { currencyCode: "RWF", receivedMinor: 1000, committedMinor: 0, unallocatedMinor: 1000,
      cashoutBackingMinor: 1000, creatorEligibleViews: 1, totalEligibleViews: 2, shareBps: 5000,
      currentShareMinor: 500, periodStart: new Date().toISOString(), periodEnd: new Date().toISOString(), sources: [] },
    creator: { id: "00000000-0000-4000-8000-000000000001", handle: "creator", displayName: "Creator", bio: "",
      countryCode: "RW", primaryCategory: "music", avatarUrl: null, socialLinks: [], status: "active",
      isVerified: false, publishedContentCount: 0, profileViews: 0, createdAt: new Date().toISOString() },
    totalContent: 0, publishedContent: 0, pendingReview: 0, totalViews: 0, qualifiedViews: 0,
    earnings: [], rewardPeriods: [{ id: "period-1", periodName: "Test", startsAt: new Date().toISOString(),
      endsAt: new Date().toISOString(), currencyCode: "RWF", currencyExponent: 0, qualifiedViews: 1,
      shareBps: 5000, amountMinor: 500, status: "available", availableMinor: 500, reservedMinor: 0, paidMinor: 0 }],
    bundlePaymentsReady: true,
  });
  assert.equal("fundSummary" in response, false);
  assert.equal("shareBps" in response.rewardPeriods[0], false);
});
test("vend payload carries the selected bundle identifier, not just its price", () => {
  const payload = efasheVendPayload({
    trxId: "quoted-transaction", verticalId: "ers", customerAccountNumber: "0788000000",
    amount: 500, deliveryMethodId: "direct_topup", deliverTo: "", extraInfo: { bundle_id: "week-1" },
  });
  assert.deepEqual(payload.extraInfo, { bundle_id: "week-1" });
  const stockSkuPayload = efasheVendPayload({
    trxId: "quoted-stock-transaction", verticalId: "startimes", customerAccountNumber: "decoder-1",
    amount: 1200, deliveryMethodId: "direct_topup", deliverTo: "", extraInfo: { sku_id: "nova-monthly" },
  });
  assert.deepEqual(stockSkuPayload.extraInfo, { sku_id: "nova-monthly" });
  assert.equal(payload.amount, 500);
});
test("zero, negative, fractional and unsafe amounts are rejected", () => {
  for (const amount of [0, -1, 1000.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(utilityAmountAllowed(fixed, amount), false);
  }
});
const transaction = { id: "payment-one", status: "completed", amount: 1000, currency: "RWF" };
test("a matching confirmed transaction is accepted", () => {
  assert.equal(utilityCollectionStatus({ message: "OK", data: transaction }, "payment-one", 1000), "succeeded");
});
test("a response envelope cannot turn a pending debit into success", () => {
  assert.equal(utilityCollectionStatus({ status: "success", data: { ...transaction, status: "pending" } }, "payment-one", 1000), "pending");
  assert.equal(utilityCollectionStatus({ status: "success" }, "payment-one", 1000), null);
});
test("mismatched currency, amount or transaction cannot unlock fulfillment", () => {
  for (const override of [{ currency: "TZS" }, { amount: 1 }, { id: "another-payment" }]) {
    assert.equal(utilityCollectionStatus({ data: { ...transaction, ...override } }, "payment-one", 1000), null);
  }
});
test("missing money evidence remains unconfirmed", () => {
  assert.equal(utilityCollectionStatus({ data: { id: "payment-one", status: "success" } }, "payment-one", 1000), null);
});
test("cancellation and pending statuses remain distinct", () => {
  assert.equal(utilityCollectionStatus({ data: { ...transaction, status: "cancelled" } }, "payment-one", 1000), "failed");
  assert.equal(utilityCollectionStatus({ data: { ...transaction, status: "processing" } }, "payment-one", 1000), "pending");
});
test("string amounts and nested debit transactions are handled", () => {
  assert.equal(utilityCollectionStatus({ data: { debit: { ...transaction, amount: "1000" } } }, "payment-one", 1000), "succeeded");
});
test("supplier polling accepts only the production vendor status path", () => {
  assert.equal(validateEfashePollEndpoint("/vend/trx-one/status"), "trx-one");
  assert.equal(validateEfashePollEndpoint("https://sb-api.efashe.com/rw/v2/vend/trx-one/status"), "trx-one");
  for (const url of ["https://evil.example/vend/trx-one/status", "http://sb-api.efashe.com/rw/v2/vend/trx-one/status", "/auth", "https://sb-api.efashe.com/rw/v2/vend/trx-one/status?secret=1"]) {
    assert.equal(validateEfashePollEndpoint(url), null);
  }
});
