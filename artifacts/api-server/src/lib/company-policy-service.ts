import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { desc, eq, isNull, sql } from "drizzle-orm";
import {
  db, companyPaymentSettingsTable as settings, companyFinanceAuditTable as audit,
  companyFinanceOutboxTable as outbox, companyUtilityLedgerTable as ledger,
  qtoneUtilityOrdersTable, companySettlementsTable as settlements, besoftCollectionsTable,
} from "@workspace/db";
import { sendQtoneAdminAnnouncement } from "./email-notifications";
import { utilityPaymentCredits as buildUtilityPaymentCredits, wholeRwfUtilityAllocations, summarizeUtilitySettlement, classifyUtility, companyAmounts, defaultCompanyPolicy, moneyRwf, rraCharge, MONEY_SCALE, type CompanyPaymentPolicy } from "./company-policy-model";

export type FinanceTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const POLICY_SCOPE = "qtone-rwanda";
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
function normalizeCompanyPolicy(policy: CompanyPaymentPolicy): CompanyPaymentPolicy {
  const defaults = defaultCompanyPolicy();
  return {
    ...policy,
    membershipPaymentMethods: {
      ...defaults.membershipPaymentMethods!,
      ...(policy.membershipPaymentMethods ?? {}),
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
export async function creatorFundingNumber() {
  return (await activeCompanyPolicy())?.config.accounts.creator ?? process.env.QTONE_CASHOUT_PAYER_MSISDN ?? "";
}
export async function mainCollectionNumber() {
  return (await activeCompanyPolicy())?.config.accounts.main ?? process.env.QTONE_UTILITY_SETTLEMENT_PAYEE_MSISDN ?? "";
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
  order: { productId: string; productName: string; verticalId: string },
  amount: number,
  paymentMethod: "mobile_money" | "paypal" = "mobile_money",
) {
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
export type OrderPolicySnapshot = { policyVersion: number; config: CompanyPaymentPolicy; category: Parameters<typeof companyAmounts>[1] };
export function utilityPaymentCreditsFromSnapshot(snapshotCipher: string | null, amount: number, payer: string, roundingSeed = "") {
  if (!snapshotCipher) return null;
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
export type UtilityCompanyTransferProof = { beneficiary: string; reference: string | null; state: string };
export async function recordCompanyUtilitySale(
  tx: FinanceTx,
  order: typeof qtoneUtilityOrdersTable.$inferSelect,
  playPawaProof: UtilityCompanyTransferProof[] = [],
) {
  if (!order.companyPolicyCipher || !order.amount || !order.collectionConfirmed || order.paymentStatus !== "succeeded" ||
      !order.providerPaymentTransactionId ||
      order.collectedAmount !== (order.customerChargeAmount ?? order.amount)) return null;
  const snapshot = openFinance<OrderPolicySnapshot>(order.companyPolicyCipher);
  const hasDirectUtilitySplit = (snapshot.category === "electricity" || snapshot.category === "startimes") &&
    !!snapshot.config.utilityDirectAllocationBps?.[snapshot.category];
  const instantUtilitySplit = (["airtime", "voiceDataBundle"].includes(snapshot.category) || hasDirectUtilitySplit) &&
    order.collectionProvider !== "paypal";
  if (!instantUtilitySplit && order.deliveryStatus !== "succeeded") return null;
  const amounts = companyAmounts(snapshot.config, snapshot.category, order.amount);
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
    orderId: order.id, policyVersion: snapshot.policyVersion, category: snapshot.category,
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
                  }]
                : []);
          } else {
            proof = [{ beneficiary: "main", reference: collection.creditReference,
              state: collection.creditStatus ?? "pending" }];
          }
        } catch {
          proof = [{ beneficiary: "main", reference: collection.creditReference,
            state: collection.creditStatus ?? "pending" }];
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
    const splitKind = snapshot.category === "airtime" ? "airtime"
      : snapshot.category === "voiceDataBundle" ? "bundle" : snapshot.category;
    const idempotencyKey = `qtone-${splitKind}-${order.id}`;
    await tx.insert(settlements).values({
      id: randomUUID(), idempotencyKey, policyVersion: snapshot.policyVersion,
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
export async function companyBalances(tx: FinanceTx) {
  const available: Record<string, bigint> = {}, paid: Record<string, bigint> = {};
  for (const name of COMPANY_BENEFICIARIES) {
    const [allocated] = await tx.select({ value: sql<string>`coalesce(sum(coalesce((${ledger.amounts}->>${name})::numeric,0)),0)::text` }).from(ledger);
    const [reserved] = await tx.select({
      value: sql<string>`coalesce(sum(case when ${settlements.status} <> 'failed' then coalesce((${settlements.amounts}->>${name})::numeric,0) else 0 end),0)::text`,
      paid: sql<string>`coalesce(sum(case when ${settlements.evidence}->${name}->>'state' = 'paid' then coalesce((${settlements.amounts}->>${name})::numeric,0) else 0 end),0)::text`,
    }).from(settlements);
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
export async function companyFinanceReport() {
  const rows = await db.select().from(ledger).orderBy(desc(ledger.createdAt)).limit(200);
  const totals: Record<string, bigint> = {};
  for (const key of ["service", "total", "commission", "serviceCharge", "agent", "tax", "supplierCost", "siga", "besoft", "creator", "cashback", "main"]) {
    const [result] = await db.select({ value: sql<string>`coalesce(sum(coalesce((${ledger.amounts}->>${key})::numeric,0)),0)::text` }).from(ledger);
    totals[key] = BigInt(result.value);
  }
  const [coverage] = await db.select({
    amount: sql<string>`coalesce(sum(${ledger.collectedAmount}),0)::text`,
    unknown: sql<number>`count(*) filter (where ${ledger.status} = 'awaiting_supplier_cost')::int`,
  }).from(ledger);
  const balances = await db.transaction(tx => companyBalances(tx));
  const [collections] = await db.select({
    amount: sql<string>`coalesce(sum(${qtoneUtilityOrdersTable.collectedAmount}),0)::text`,
  }).from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.collectionConfirmed, true));
  const log = await db.select().from(audit).where(eq(audit.scope, POLICY_SCOPE)).orderBy(desc(audit.createdAt)).limit(100);
  const policy = await activeCompanyPolicy();
  return {
    currencyCode: "RWF" as const, totalCollectionsRwf: collections.amount,
    policyCoveredCollectionsRwf: coverage.amount,
    unknownCostCount: coverage.unknown,
    totalsRwf: Object.fromEntries(Object.entries(totals).map(([key, n]) => [key, moneyRwf(n)])),
    actualCreatorFundsReceivedRwf: moneyRwf(balances.paid.creator),
    actualCompanyPaidRwf: Object.fromEntries(COMPANY_BENEFICIARIES.map(name => [name, moneyRwf(balances.paid[name])])),
    availableRwf: Object.fromEntries(COMPANY_BENEFICIARIES.map(name => [name, moneyRwf(balances.available[name])])),
    settlements: (await db.select().from(settlements).orderBy(desc(settlements.createdAt)).limit(100)).map(publicCompanySettlement),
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
