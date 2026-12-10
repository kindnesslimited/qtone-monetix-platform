import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import {
  db, companyPaymentSettingsTable as settings, companyFinanceAuditTable as audit,
  companyFinanceOutboxTable as outbox, companyUtilityLedgerTable as ledger,
  qtoneUtilityOrdersTable, companySettlementsTable as settlements, besoftCollectionsTable,
} from "@workspace/db";
import { sendQtoneAdminAnnouncement } from "./email-notifications";
import { utilityPaymentCredits as buildUtilityPaymentCredits, wholeRwfUtilityAllocations, summarizeUtilitySettlement, classifyUtility, companyAmounts, defaultCompanyPolicy, moneyRwf, rraCharge, MONEY_SCALE, type CompanyPaymentPolicy } from "./company-policy-model";
import { monetixCollectionPayee } from "./monetix-mobile-policy";
import { monetixUtilityCredits, type MonetixUtilitySnapshot } from "./monetix-utility-policy";
import { qtoneCompanyLedgerScope, qtoneCompanySettlementScope } from "./company-settlement-scope";
import {
  defaultRraPolicy, rraChargeQuote, rraPaymentCredits, validateRraPolicy,
  rraSettlementIdempotencyKey,
  type RraMarket, type RraPolicy, type RraAmounts,
} from "./rra-policy-model";

export type FinanceTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const POLICY_SCOPE = "qtone-rwanda";
export const RRA_POLICY_SCOPE: Record<RraMarket, string> = {
  qtone: "rra-qtone-rwanda",
  monetix: "rra-monetix-rwanda",
};
export function policySecret() {
  if (!process.env.SESSION_SECRET) throw new Error("Financial encryption is not configured.");
  return createHash("sha256").update(process.env.SESSION_SECRET).digest();
}
export function sealFinance(value: unknown): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", policySecret(), iv);
  const bytes = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return [iv, cipher.getAuthTag(), bytes].map(item => item.toString("base64url")).join(".");
}
export function openFinance<T>(value: string): T {
  const [iv, tag, bytes] = value.split(".").map(item => Buffer.from(item, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", policySecret(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(bytes), decipher.final()]).toString());
}
export function financeHash(value: string) {
  return createHmac("sha256", policySecret()).update(value).digest("hex");
}
let providerLaunch: Promise<void> | undefined;
/** One approved release transition, not an override of subsequent admin choices. */
export function ensureRwandaProviderLaunch(): Promise<void> {
  providerLaunch ??= db.transaction(async tx => {
    const release = "rwanda-mobile-money-approved-mopay-launch";
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${release}))`);
    const [applied] = await tx.select({ id: settings.id }).from(settings).where(eq(settings.id, release));
    if (applied) return;
    const [current] = await tx.select().from(settings).where(eq(settings.id, POLICY_SCOPE)).for("update");
    if (current) {
      const config = openFinance<CompanyPaymentPolicy>(current.configCipher);
      const before = config.customerMobileMoneyProviders ?? { mopay: false, besoft: true };
      config.customerMobileMoneyProviders = { mopay: true, besoft: true };
      await tx.update(settings).set({
        configCipher: sealFinance(config), version: current.version + 1,
      }).where(eq(settings.id, POLICY_SCOPE));
      await tx.insert(audit).values({
        scope: POLICY_SCOPE, actorId: "user-approved-payment-release",
        action: "rwanda_mobile_money_launch", ip: "release",
        detailsCipher: sealFinance({
          before, after: config.customerMobileMoneyProviders,
          note: "User approved both tested routes, MoPay default, BeSoft alternative. No allocations or pending orders changed.",
        }),
      });
    }
    await tx.insert(settings).values({
      id: release, active: false, version: 1,
      configCipher: sealFinance({ applied: true }),
      approvedBy: "user-approved-payment-release", approvedAt: new Date(),
    });
  }).catch(error => { providerLaunch = undefined; throw error; });
  return providerLaunch;
}
function normalizeCompanyPolicy(policy: CompanyPaymentPolicy): CompanyPaymentPolicy {
  const defaults = defaultCompanyPolicy();
  return {
    ...policy,
    membershipPaymentMethods: {
      ...defaults.membershipPaymentMethods!,
      ...(policy.membershipPaymentMethods ?? {}),
    },
    customerMobileMoneyProviders: {
      ...defaults.customerMobileMoneyProviders!,
      ...(policy.customerMobileMoneyProviders ?? {}),
    },
    // Do not silently change active legacy policies. Old rows predate the
    // Creator Fund air/bundle share and retain the historical zero until an
    // administrator approves the new values through the OTP flow.
    airtimeAllocationBps: {
      customerCashback: policy.airtimeAllocationBps?.customerCashback ?? 100,
      siga: policy.airtimeAllocationBps?.siga ?? 100,
      besoft: policy.airtimeAllocationBps?.besoft ?? 100,
      creator: policy.airtimeAllocationBps?.creator ?? 0,
    },
    utilityDirectAllocationBps: {
      electricity: {
        ...defaults.utilityDirectAllocationBps!.electricity,
        ...(policy.utilityDirectAllocationBps?.electricity ?? {}),
      },
      startimes: {
        ...defaults.utilityDirectAllocationBps!.startimes,
        ...(policy.utilityDirectAllocationBps?.startimes ?? {}),
      },
    },
  };
}
export async function companyPolicyView() {
  await ensureRwandaProviderLaunch();
  const [row] = await db.select().from(settings).where(eq(settings.id, POLICY_SCOPE));
  const config = row ? normalizeCompanyPolicy(openFinance<CompanyPaymentPolicy>(row.configCipher)) : defaultCompanyPolicy();
  return {
    active: row?.active ?? false, version: row?.version ?? 0,
    auditProtectionReady: await financeAuditProtectionReady(db),
    config: row ? {
      ...config,
      // Inactive drafts are proposals, not earned entitlements. Active versions
      // and frozen order policies are never silently rewritten.
      ...(!row.active ? { sigaShareBps: 3000, besoftShareBps: 3000, creatorShareBps: 4000, creatorContributionBps: 0 } : {}),
    } : config,
    approvedAt: row?.approvedAt?.toISOString() ?? null,
  };
}
export async function activeCompanyPolicy() {
  const view = await companyPolicyView();
  return view.active ? view : null;
}
export async function customerMobileMoneyProviders() {
  const policy = await activeCompanyPolicy();
  return policy?.config.customerMobileMoneyProviders ??
    defaultCompanyPolicy().customerMobileMoneyProviders!;
}
export async function creatorFundingNumber() {
  return (await activeCompanyPolicy())?.config.accounts.creator ?? process.env.QTONE_CASHOUT_PAYER_MSISDN ?? "";
}
export async function mainCollectionNumber() {
  return (await activeCompanyPolicy())?.config.accounts.main ?? process.env.QTONE_UTILITY_SETTLEMENT_PAYEE_MSISDN ?? "";
}
async function defaultRraRecipients(market: RraMarket) {
  if (market === "monetix") {
    const main = monetixCollectionPayee("RW");
    const besoft = process.env.BESOFT_MONETIX_PAYOUT_MSISDN?.replace(/[\s()+.-]/g, "") || main;
    return { besoft, admin: main, main };
  }
  const company = await activeCompanyPolicy();
  const main = (company?.config.accounts.main ?? process.env.QTONE_UTILITY_SETTLEMENT_PAYEE_MSISDN ?? "").replace(/[\s()+.-]/g, "");
  const besoft = (company?.config.accounts.besoft ?? process.env.QTONE_CASHOUT_PAYER_MSISDN ?? main).replace(/[\s()+.-]/g, "");
  return { besoft, admin: main, main };
}
export async function rraPolicyView(market: RraMarket) {
  const [row] = await db.select().from(settings).where(eq(settings.id, RRA_POLICY_SCOPE[market]));
  const defaults = defaultRraPolicy(await defaultRraRecipients(market));
  const config = row?.active ? openFinance<RraPolicy>(row.configCipher) : defaults;
  validateRraPolicy(config);
  return {
    market, version: row?.version ?? 0, active: row?.active ?? true, config,
    approvedAt: row?.approvedAt?.toISOString() ?? null,
  };
}

export function isRraUtilityOrder(order: { verticalId?: string | null; serviceName?: string | null; productName?: string | null }) {
  return /^(?:rra|tax|taxes)$/i.test(order.verticalId ?? "") ||
    /\bRRA\b/i.test(`${order.serviceName ?? ""} ${order.productName ?? ""}`);
}

export type RraOrderSnapshot = {
  market: RraMarket;
  category: "rra";
  policyVersion: number;
  config: CompanyPaymentPolicy;
  rra: {
    policy: RraPolicy;
    amounts: RraAmounts;
    rewardDestination?: "cashback" | "ejoheza";
    rewardReceiver?: string;
    savingsSettingsVersion?: number;
  };
};

export function rraQuotePreview(amounts: RraAmounts) {
  return {
    sharedAmount: amounts.sharedAmount,
    customerCashback: amounts.customerCashback,
    besoftShare: amounts.besoft,
    adminShare: amounts.admin,
    collectionRemainder: amounts.main,
  };
}
export class FinanceAuditSetupError extends Error {
  constructor() { super("Financial audit protection needs one-time database administrator setup. No settings changed and no transfer started. Open the production database SQL console and install the audit protection described in docs/company-finance-activation.md, then request a new approval code."); }
}
export async function financeAuditProtectionReady(tx: Pick<FinanceTx, "execute">) {
  const guard = await tx.execute(sql`
    select 1 from pg_trigger t join pg_proc p on p.oid=t.tgfoid
    where t.tgrelid=to_regclass('company_finance_audit')
      and t.tgname='company_finance_audit_immutable' and t.tgtype=58
      and t.tgenabled in ('O','A') and not t.tgisinternal
      and p.proname='reject_company_finance_audit_mutation' and t.tgqual is null`);
  return guard.rows.length > 0;
}
export async function appendFinanceAudit(tx: FinanceTx, entry: { actorId: string; action: string; ip: string; details: unknown }) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('company-finance-audit-guard'))`);
  // Provision database objects through database administration, never request/startup DDL.
  if (!await financeAuditProtectionReady(tx)) throw new FinanceAuditSetupError();
  await tx.insert(audit).values({
    scope: POLICY_SCOPE, actorId: entry.actorId, action: entry.action, ip: entry.ip,
    detailsCipher: sealFinance(entry.details),
  });
}
export async function utilityCompanyCharge(
  order: { productId: string; productName: string; verticalId: string; market?: "qtone" | "monetix" },
  amount: number,
  paymentMethod: "mobile_money" | "paypal" | "card" = "mobile_money",
) {
  const market = order.market ?? "qtone";
  if (isRraUtilityOrder(order)) {
    const view = await rraPolicyView(market);
    const amounts = rraChargeQuote(view.config, amount);
    if (!amounts) throw new Error("No RRA charge bracket covers this amount. No payment was started.");
    const snapshot: RraOrderSnapshot = {
      market, category: "rra", policyVersion: view.version,
      config: defaultCompanyPolicy(),
      rra: { policy: view.config, amounts },
    };
    return {
      quote: {
        policyVersion: view.version, category: "rra" as const,
        serviceAmount: amounts.serviceAmount, serviceCharge: amounts.serviceCharge,
        totalAmount: amounts.totalAmount, agentEarning: amounts.sharedAmount,
        rraDistribution: rraQuotePreview(amounts),
      },
      snapshotCipher: sealFinance(snapshot),
    };
  }
  if (order.market === "monetix") {
    if (paymentMethod === "card") {
      return {
        quote: { policyVersion: 0, category: "other" as const, serviceAmount: amount, serviceCharge: 0, totalAmount: amount, agentEarning: 0 },
        snapshotCipher: null,
      };
    }
    if (paymentMethod !== "mobile_money") throw new Error("Monetix utility cashback requires Mobile Money.");
    const collection = monetixCollectionPayee("RW");
    const { cashbackRate } = await import("./monetix-cashback-settings");
    const rate = await cashbackRate(order.verticalId);
    monetixUtilityCredits(amount, collection, collection, rate.bps);
    const snapshot: MonetixUtilitySnapshot = {
      market: "monetix", country: "RW", cashbackBps: rate.bps, cashbackPolicyVersion: rate.version, collection,
    };
    return {
      quote: { policyVersion: 0, category: "other" as const, serviceAmount: amount, serviceCharge: 0, totalAmount: amount, agentEarning: 0 },
      snapshotCipher: sealFinance(snapshot),
    };
  }
  const view = await activeCompanyPolicy();
  const category = view ? classifyUtility(view.config, order, paymentMethod === "mobile_money") : "other";
  const band = view && category === "rra" ? rraCharge(view.config, amount) : null;
  const totalAmount = amount + (band?.serviceCharge ?? 0);
  if (!Number.isSafeInteger(totalAmount) || totalAmount > 2_147_483_647) throw new Error("The total exceeds the supported RWF payment limit.");
  return {
    quote: { policyVersion: view?.version ?? 0, category, serviceAmount: amount, serviceCharge: band?.serviceCharge ?? 0, totalAmount, agentEarning: band?.agentEarning ?? 0 },
    snapshotCipher: view ? sealFinance({ policyVersion: view.version, config: view.config, category }) : null,
  };
}
export type OrderPolicySnapshot = {
  policyVersion: number;
  config: CompanyPaymentPolicy;
  category: Parameters<typeof companyAmounts>[1];
  market?: RraMarket;
  rra?: RraOrderSnapshot["rra"];
};
export function utilityPaymentCreditsFromSnapshot(snapshotCipher: string | null, amount: number, payer: string, roundingSeed = "") {
  if (!snapshotCipher) return null;
  const rawSnapshot = openFinance<Partial<RraOrderSnapshot>>(snapshotCipher);
  if (rawSnapshot.rra && (rawSnapshot.market === "qtone" || rawSnapshot.market === "monetix")) {
    const { policy, amounts, rewardDestination, rewardReceiver } = rawSnapshot.rra;
    return rraPaymentCredits(
      policy,
      amounts,
      payer,
      rewardDestination === "ejoheza" && rewardReceiver
        ? { kind: "configured", phone: rewardReceiver }
        : { kind: "payer" },
      rawSnapshot.market.toUpperCase() as "QTONE" | "MONETIX",
    );
  }
  const marketSnapshot = openFinance<Partial<MonetixUtilitySnapshot>>(snapshotCipher);
  if (marketSnapshot.market === "monetix") {
    if (marketSnapshot.country !== "RW" || !Number.isInteger(marketSnapshot.cashbackBps) ||
        marketSnapshot.cashbackBps! < 0 || marketSnapshot.cashbackBps! > 10000 || !marketSnapshot.collection) {
      throw new Error("Invalid Monetix utility payment snapshot.");
    }
    const credits = monetixUtilityCredits(amount,
      marketSnapshot.rewardDestination === "ejoheza" ? marketSnapshot.rewardReceiver ?? "" : payer,
      marketSnapshot.collection, marketSnapshot.cashbackBps);
    if (marketSnapshot.rewardDestination === "ejoheza") {
      credits[0] = { ...credits[0], typeId: 1, message: "MONETISE Ejoheza savings collection" };
    }
    return credits;
  }
  const snapshot = openFinance<OrderPolicySnapshot>(snapshotCipher);
  const category = snapshot.category;
  if (category !== "airtime" && category !== "voiceDataBundle" &&
      category !== "electricity" && category !== "startimes") return null;
  if ((category === "electricity" || category === "startimes") &&
      !snapshot.config.utilityDirectAllocationBps?.[category]) return null;
  const config = {
    ...snapshot.config,
    airtimeAllocationBps: {
      customerCashback: snapshot.config.airtimeAllocationBps?.customerCashback ?? 100,
      siga: snapshot.config.airtimeAllocationBps?.siga ?? 100,
      besoft: snapshot.config.airtimeAllocationBps?.besoft ?? 100,
      // A missing field means this is a frozen historical policy, not a new
      // order that should inherit the current Creator Fund rate.
      creator: snapshot.config.airtimeAllocationBps?.creator ?? 0,
    },
  };
  return buildUtilityPaymentCredits(config, amount, payer, category, roundingSeed);
}
export type UtilityCompanyTransferProof = {
  beneficiary: string; reference: string | null; state: string;
  recordedAt?: string | null; confirmedAt?: string | null;
  mobileMoneyTransactionId?: string | null;
};
export async function recordRraUtilitySettlement(
  tx: FinanceTx,
  order: typeof qtoneUtilityOrdersTable.$inferSelect,
  providerProof: UtilityCompanyTransferProof[] = [],
) {
  if (!order.companyPolicyCipher || !order.amount || !order.collectionConfirmed ||
    order.paymentStatus !== "succeeded" || !order.providerPaymentTransactionId) return null;
  const snapshot = openFinance<RraOrderSnapshot>(order.companyPolicyCipher);
  if (!snapshot.rra || snapshot.category !== "rra") return null;
  const amounts = snapshot.rra.amounts;
  const allocations = {
    cashback: amounts.customerCashback,
    besoft: amounts.besoft,
    admin: amounts.admin,
    main: amounts.main,
  };
  const expected = Object.entries(allocations).map(([beneficiary, amount]) => ({ beneficiary, amount }));
  if (order.collectionProvider === "besoft") {
    const [collection] = await tx.select().from(besoftCollectionsTable)
      .where(eq(besoftCollectionsTable.requestKey, `qtone-utility-${order.id}`)).limit(1);
    let credits: unknown;
    try { credits = JSON.parse(collection?.creditReference ?? "null"); } catch { credits = null; }
    providerProof = Array.isArray(credits) ? credits.flatMap((credit: unknown) => {
      if (!credit || typeof credit !== "object") return [];
      const item = credit as Record<string, unknown>;
      if (typeof item.beneficiary !== "string") return [];
      return [{
        beneficiary: item.beneficiary,
        state: typeof item.status === "string" ? item.status : "pending",
        reference: typeof item.reference === "string" ? item.reference : null,
        recordedAt: order.paymentStartedAt?.toISOString() ?? null,
        confirmedAt: item.status === "succeeded" ? collection?.checkedAt?.toISOString() ?? null : null,
      }];
    }) : [];
  }
  const verifiedProof = providerProof.map(proof =>
    proof.beneficiary === "cashback" && order.cashbackLastError?.includes("identity conflicted")
      ? { ...proof, state: "review" }
      : proof.state === "succeeded" && (!proof.reference ||
      order.collectionProvider === "playpawa" && !proof.mobileMoneyTransactionId)
      ? { ...proof, state: "pending" }
      : proof);
  const summary = summarizeUtilitySettlement(expected, verifiedProof);
  const total = amounts.totalAmount;
  const mismatch = order.collectedAmount !== total || order.customerChargeAmount !== total ||
    summary.amount !== total;
  const evidence: Record<string, { state: string; reference: string | null; recordedAt?: string | null; confirmedAt?: string | null }> = mismatch
    ? Object.fromEntries(Object.entries(summary.evidence).map(([beneficiary, entry]) =>
        [beneficiary, { ...entry, state: "review" }]))
    : summary.evidence;
  const proofByBeneficiary = new Map(verifiedProof.map(item => [item.beneficiary, item]));
  for (const [beneficiary, entry] of Object.entries(evidence)) {
    const proof = proofByBeneficiary.get(beneficiary);
    evidence[beneficiary] = {
      ...entry,
      recordedAt: proof?.recordedAt ?? order.paymentStartedAt?.toISOString() ?? null,
      confirmedAt: proof?.confirmedAt ?? (entry.state === "paid" ? order.paymentConfirmedAt?.toISOString() ?? null : null),
    };
  }
  let status = mismatch ? "review" : summary.status;
  const idempotencyKey = rraSettlementIdempotencyKey(snapshot.market, order.id);
  const values = {
    policyVersion: snapshot.policyVersion,
    approvedBy: `system:${snapshot.market}-rra-payment`,
    amount: total,
    amounts: allocations,
    payerLast4: (order.maskedPaymentPhone ?? "").replace(/\D/g, "").slice(-4).padStart(4, "0"),
    snapshotCipher: order.companyPolicyCipher,
    evidence,
    status,
    providerReference: order.providerPaymentTransactionId,
    failureCode: mismatch ? "rra_collection_allocation_mismatch"
      : status === "review" ? "rra_credit_needs_review"
        : status === "processing" ? "rra_credit_pending" : null,
    updatedAt: new Date(),
  };
  await tx.insert(settlements).values({
    id: randomUUID(), idempotencyKey, ...values,
  }).onConflictDoNothing();
  // Lock before consulting old evidence. A stale worker must wait for a
  // concurrent confirmation and must never overwrite a proven credit.
  const [existing] = await tx.select().from(settlements)
    .where(eq(settlements.idempotencyKey, idempotencyKey)).for("update");
  if (existing && existing.status !== "paid") {
    for (const [beneficiary, entry] of Object.entries(existing.evidence)) {
      if (entry.state === "paid") evidence[beneficiary] = entry;
    }
    const entries = expected.filter(item => item.amount > 0).map(item => evidence[item.beneficiary]);
    status = mismatch ? "review"
      : entries.length > 0 && entries.every(entry => entry?.state === "paid") ? "paid"
        : entries.some(entry => entry?.state === "failed" || entry?.state === "review") ? "review" : "processing";
    await tx.update(settlements).set({
      ...values, evidence, status,
      failureCode: mismatch ? "rra_collection_allocation_mismatch"
        : status === "review" ? "rra_credit_needs_review"
          : status === "processing" ? "rra_credit_pending" : null,
    }).where(and(eq(settlements.idempotencyKey, idempotencyKey), sql`${settlements.status} <> 'paid'`));
  } else if (existing) {
    status = "paid";
  }
  if (snapshot.market === "qtone") {
    const ledgerAmounts = {
      service: (BigInt(amounts.serviceAmount) * MONEY_SCALE).toString(),
      total: (BigInt(amounts.totalAmount) * MONEY_SCALE).toString(),
      serviceCharge: (BigInt(amounts.serviceCharge) * MONEY_SCALE).toString(),
      agent: (BigInt(amounts.sharedAmount) * MONEY_SCALE).toString(),
      cashback: (BigInt(amounts.customerCashback) * MONEY_SCALE).toString(),
      besoft: (BigInt(amounts.besoft) * MONEY_SCALE).toString(),
      admin: (BigInt(amounts.admin) * MONEY_SCALE).toString(),
      main: (BigInt(amounts.main) * MONEY_SCALE).toString(),
    };
    await tx.insert(ledger).values({
      orderId: order.id, policyVersion: snapshot.policyVersion, category: "rra",
      serviceAmount: amounts.serviceAmount, collectedAmount: total, amounts: ledgerAmounts,
      status, collectionReference: order.providerPaymentTransactionId,
      deliveryReference: order.efasheTransactionId ?? "", policyCipher: order.companyPolicyCipher,
    }).onConflictDoNothing();
    await tx.update(ledger).set({
      amounts: ledgerAmounts, status, collectionReference: order.providerPaymentTransactionId,
      deliveryReference: order.efasheTransactionId ?? "",
    }).where(and(eq(ledger.orderId, order.id), sql`${ledger.status} <> 'paid'`));
  }
  return snapshot;
}
export async function recordCompanyUtilitySale(
  tx: FinanceTx,
  order: typeof qtoneUtilityOrdersTable.$inferSelect,
  playPawaProof: UtilityCompanyTransferProof[] = [],
) {
  if (order.market === "monetix") {
    if (!order.companyPolicyCipher || !order.amount) return null;
    const snapshot = openFinance<Partial<RraOrderSnapshot>>(order.companyPolicyCipher);
    return snapshot.rra && snapshot.category === "rra"
      ? recordRraUtilitySettlement(tx, order, playPawaProof)
      : null;
  }
  if (!order.companyPolicyCipher || !order.amount) return null;
  const snapshot = openFinance<OrderPolicySnapshot | RraOrderSnapshot>(order.companyPolicyCipher);
  if ("rra" in snapshot && snapshot.category === "rra" && snapshot.rra) {
    return recordRraUtilitySettlement(tx, order, playPawaProof);
  }
  const orderSnapshot = snapshot as OrderPolicySnapshot;
  if (!order.collectionConfirmed || order.paymentStatus !== "succeeded" ||
      !order.providerPaymentTransactionId ||
      order.collectedAmount !== (order.customerChargeAmount ?? order.amount)) return null;
  const hasDirectUtilitySplit = (orderSnapshot.category === "electricity" || orderSnapshot.category === "startimes") &&
    !!orderSnapshot.config.utilityDirectAllocationBps?.[orderSnapshot.category];
  const instantUtilitySplit = (["airtime", "voiceDataBundle"].includes(orderSnapshot.category) || hasDirectUtilitySplit) &&
    order.collectionProvider !== "paypal";
  if (!instantUtilitySplit && order.deliveryStatus !== "succeeded") return null;
  const amounts = companyAmounts(orderSnapshot.config, orderSnapshot.category, order.amount);
  const paymentAmounts = instantUtilitySplit && amounts
    ? wholeRwfUtilityAllocations(amounts, order.amount, order.id)
    : null;
  const ledgerAmounts = amounts && paymentAmounts ? {
    ...amounts,
    cashback: (BigInt(paymentAmounts.cashback) * MONEY_SCALE).toString(),
    siga: (BigInt(paymentAmounts.siga) * MONEY_SCALE).toString(),
    besoft: (BigInt(paymentAmounts.besoft) * MONEY_SCALE).toString(),
    creator: (BigInt(paymentAmounts.creator) * MONEY_SCALE).toString(),
    main: (BigInt(paymentAmounts.main) * MONEY_SCALE).toString(),
    commission: (BigInt(paymentAmounts.siga + paymentAmounts.besoft + paymentAmounts.creator) * MONEY_SCALE).toString(),
  } : amounts;
  await tx.insert(ledger).values({
    orderId: order.id, policyVersion: orderSnapshot.policyVersion, category: orderSnapshot.category,
    serviceAmount: order.amount, collectedAmount: order.collectedAmount,
    amounts: ledgerAmounts ?? {}, status: amounts ? "allocated" : "awaiting_supplier_cost",
    collectionReference: order.providerPaymentTransactionId, deliveryReference: order.efasheTransactionId,
    policyCipher: order.companyPolicyCipher,
  }).onConflictDoNothing();
  if (instantUtilitySplit && amounts && paymentAmounts) {
    let proof = playPawaProof;
    if (order.collectionProvider === "besoft") {
      const [collection] = await tx.select({
        creditReference: besoftCollectionsTable.creditReference,
        creditStatus: besoftCollectionsTable.creditStatus,
        checkedAt: besoftCollectionsTable.checkedAt,
      }).from(besoftCollectionsTable)
        .where(eq(besoftCollectionsTable.requestKey, `qtone-utility-${order.id}`)).limit(1);
      if (collection?.creditReference) {
        try {
          const parsed: unknown = JSON.parse(collection.creditReference);
          if (Array.isArray(parsed)) {
            proof = parsed.flatMap((item): UtilityCompanyTransferProof[] =>
              item && typeof item === "object" &&
              typeof (item as Record<string, unknown>).beneficiary === "string"
                ? [{
                    beneficiary: (item as Record<string, unknown>).beneficiary as string,
                    reference: typeof (item as Record<string, unknown>).reference === "string"
                      ? (item as Record<string, unknown>).reference as string : null,
                    state: typeof (item as Record<string, unknown>).status === "string"
                      ? (item as Record<string, unknown>).status as string : "pending",
                    recordedAt: order.paymentStartedAt?.toISOString() ?? null,
                    confirmedAt: (item as Record<string, unknown>).status === "succeeded"
                      ? collection.checkedAt?.toISOString() ?? null : null,
                  }]
                : []);
          } else {
            proof = [{ beneficiary: "main", reference: collection.creditReference,
              state: collection.creditStatus ?? "pending",
              recordedAt: order.paymentStartedAt?.toISOString() ?? null,
              confirmedAt: collection.creditStatus === "succeeded" ? collection.checkedAt?.toISOString() ?? null : null }];
          }
        } catch {
          proof = [{ beneficiary: "main", reference: collection.creditReference,
            state: collection.creditStatus ?? "pending",
            recordedAt: order.paymentStartedAt?.toISOString() ?? null,
            confirmedAt: collection.creditStatus === "succeeded" ? collection.checkedAt?.toISOString() ?? null : null }];
        }
      }
    }
    const expected = Object.entries(paymentAmounts).map(([beneficiary, amount]) => ({ beneficiary, amount }));
    const summary = summarizeUtilitySettlement(expected, proof);
    const collected = order.collectedAmount ?? order.amount;
    const accountingMismatch = summary.amount !== collected;
    const evidence = accountingMismatch
      ? Object.fromEntries(Object.entries(summary.evidence).map(([beneficiary, entry]) =>
          [beneficiary, { ...entry, state: "review" }]))
      : summary.evidence;
    const status = accountingMismatch ? "review" : summary.status;
  const splitKind = orderSnapshot.category === "airtime" ? "airtime"
    : orderSnapshot.category === "voiceDataBundle" ? "bundle" : orderSnapshot.category;
    const idempotencyKey = `qtone-${splitKind}-${order.id}`;
    await tx.insert(settlements).values({
    id: randomUUID(), idempotencyKey, policyVersion: orderSnapshot.policyVersion,
      approvedBy: `system:qtone-${splitKind}-mobile-money`, amount: summary.amount,
      amounts: paymentAmounts,
      payerLast4: (order.maskedPaymentPhone ?? "").replace(/\D/g, "").slice(-4).padStart(4, "0"),
      snapshotCipher: order.companyPolicyCipher,
      evidence, status, providerReference: order.providerPaymentTransactionId,
      failureCode: accountingMismatch ? `${splitKind}_allocation_mismatch`
        : status === "review" ? `${splitKind}_credit_failed_review`
          : status === "processing" ? `${splitKind}_credit_pending` : null,
    }).onConflictDoNothing();
    const [existing] = await tx.select().from(settlements)
      .where(eq(settlements.idempotencyKey, idempotencyKey)).limit(1);
    if (existing && existing.status !== "paid") {
      await tx.update(settlements).set({
        amount: summary.amount, amounts: paymentAmounts, evidence, status,
        providerReference: order.providerPaymentTransactionId,
        failureCode: accountingMismatch ? `${splitKind}_allocation_mismatch`
          : status === "review" ? `${splitKind}_credit_failed_review`
            : status === "processing" ? `${splitKind}_credit_pending` : null,
        updatedAt: new Date(),
      }).where(eq(settlements.idempotencyKey, idempotencyKey));
    }
  }
  return snapshot;
}
export const COMPANY_BENEFICIARIES = ["siga", "besoft", "main", "creator"] as const;
export async function companyBalances(tx: FinanceTx | typeof db) {
  const available: Record<string, bigint> = {}, paid: Record<string, bigint> = {};
  for (const name of COMPANY_BENEFICIARIES) {
    const [allocated] = await tx.select({ value: sql<string>`coalesce(sum(coalesce((${ledger.amounts}->>${name})::numeric,0)),0)::text` })
      .from(ledger).where(qtoneCompanyLedgerScope);
    const [reserved] = await tx.select({
      value: sql<string>`coalesce(sum(case when ${settlements.status} <> 'failed' then coalesce((${settlements.amounts}->>${name})::numeric,0) else 0 end),0)::text`,
      paid: sql<string>`coalesce(sum(case when ${settlements.evidence}->${name}->>'state' = 'paid' then coalesce((${settlements.amounts}->>${name})::numeric,0) else 0 end),0)::text`,
    }).from(settlements).where(qtoneCompanySettlementScope);
    available[name] = BigInt(allocated.value) - BigInt(reserved.value) * MONEY_SCALE;
    paid[name] = BigInt(reserved.paid) * MONEY_SCALE;
    if (available[name] < 0n) throw new Error("Company reservations exceed allocated entitlements; finance review is required.");
  }
  return { available, paid };
}
export function publicCompanySettlement(row: typeof settlements.$inferSelect) {
  return {
    id: row.id, status: row.status, amount: row.amount, payerLast4: row.payerLast4,
    amounts: row.amounts, providerReference: row.providerReference, credits: row.evidence,
    failureCode: row.failureCode, createdAt: row.createdAt.toISOString(),
  };
}
export async function companyFinanceReport(reader: FinanceTx | typeof db = db) {
  const rows = await reader.select().from(ledger).where(qtoneCompanyLedgerScope).orderBy(desc(ledger.createdAt)).limit(200);
  const totals: Record<string, bigint> = {};
  for (const key of ["service", "total", "commission", "serviceCharge", "agent", "tax", "supplierCost", "siga", "besoft", "creator", "cashback", "main"]) {
    const [result] = await reader.select({ value: sql<string>`coalesce(sum(coalesce((${ledger.amounts}->>${key})::numeric,0)),0)::text` })
      .from(ledger).where(qtoneCompanyLedgerScope);
    totals[key] = BigInt(result.value);
  }
  const [coverage] = await reader.select({
    amount: sql<string>`coalesce(sum(${ledger.collectedAmount}),0)::text`,
    unknown: sql<number>`count(*) filter (where ${ledger.status} = 'awaiting_supplier_cost')::int`,
  }).from(ledger).where(qtoneCompanyLedgerScope);
  const balances = await companyBalances(reader);
  const [collections] = await reader.select({
    amount: sql<string>`coalesce(sum(${qtoneUtilityOrdersTable.collectedAmount}),0)::text`,
  }).from(qtoneUtilityOrdersTable).where(and(eq(qtoneUtilityOrdersTable.market, "qtone"),
    eq(qtoneUtilityOrdersTable.collectionConfirmed, true),
    sql`${qtoneUtilityOrdersTable.verticalId} not in ('rra', 'tax', 'taxes')`));
  const log = await reader.select().from(audit).where(eq(audit.scope, POLICY_SCOPE)).orderBy(desc(audit.createdAt)).limit(100);
  const policy = await activeCompanyPolicy();
  return {
    currencyCode: "RWF" as const, totalCollectionsRwf: collections.amount,
    policyCoveredCollectionsRwf: coverage.amount,
    unknownCostCount: coverage.unknown,
    totalsRwf: Object.fromEntries(Object.entries(totals).map(([key, n]) => [key, moneyRwf(n)])),
    actualCreatorFundsReceivedRwf: moneyRwf(balances.paid.creator),
    actualCompanyPaidRwf: Object.fromEntries(COMPANY_BENEFICIARIES.map(name => [name, moneyRwf(balances.paid[name])])),
    availableRwf: Object.fromEntries(COMPANY_BENEFICIARIES.map(name => [name, moneyRwf(balances.available[name])])),
    settlements: (await reader.select().from(settlements).where(qtoneCompanySettlementScope)
      .orderBy(desc(settlements.createdAt)).limit(100)).map(publicCompanySettlement),
    settlementCapability: policy?.config.companyFundingMethod === "payer_funded"
      ? "Phone-funded company transfers require a separate reviewed approval; allocation is not proof of payment."
      : "Merchant-balance withdrawal is not documented by BeSoft. No company transfer has been initiated or marked paid.",
    rows: rows.slice(0, 200).map(({ policyCipher, amounts, ...row }) => ({
      ...row, createdAt: row.createdAt.toISOString(),
      amountsRwf: Object.fromEntries(Object.entries(amounts).map(([key, units]) => [key, moneyRwf(units)])),
    })),
    audit: log.map(({ detailsCipher, ...row }) => ({
      ...row, createdAt: row.createdAt.toISOString(), details: openFinance<Record<string, unknown>>(detailsCipher),
    })),
  };
}
export async function drainFinanceNotifications() {
  await db.transaction(async tx => {
    const rows = await tx.select().from(outbox).where(isNull(outbox.sentAt)).orderBy(outbox.createdAt).limit(10).for("update", { skipLocked: true });
    for (const row of rows) {
      const delay = Math.min(3600, 2 ** Math.min(row.attempts, 12)) * 1000;
      if (row.lastAttemptAt && Date.now() - row.lastAttemptAt.getTime() < delay) continue;
      const message = openFinance<{ recipient: string; subject: string; body: string }>(row.messageCipher);
      try {
        await sendQtoneAdminAnnouncement(message.recipient, message.subject, message.body, "qtone");
        await tx.update(outbox).set({ sentAt: new Date(), attempts: row.attempts + 1, lastAttemptAt: new Date() }).where(eq(outbox.id, row.id));
      } catch {
        await tx.update(outbox).set({ attempts: row.attempts + 1, lastAttemptAt: new Date() }).where(eq(outbox.id, row.id));
      }
    }
  });
}
