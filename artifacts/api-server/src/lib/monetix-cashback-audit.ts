import { createDecipheriv, createHash } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  db, qtoneUtilityOrdersTable as orders, monetixCashbackEventsTable as events,
  monetixCashbackCreditsTable as credits,
} from "@workspace/db";
import { financeHash, openFinance, sealFinance, utilityPaymentCreditsFromSnapshot, type RraOrderSnapshot } from "./company-policy-service";
import { monetixUtilityCredits, type MonetixUtilitySnapshot } from "./monetix-utility-policy";
import type { PlayPawaCombinedEvidence } from "./qtone-playpawa";
import { savingsPhone } from "./monetix-ejoheza";
import { cashbackUtilityKey } from "./monetix-cashback-settings";

export type CashbackOrder = typeof orders.$inferSelect;
/** Read the existing utility-order cipher without changing its historic key derivation. */
export function readUtilityPrivate(value: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Utility security is unavailable.");
  const [iv, tag, bytes] = value.split(".").map(p => Buffer.from(p, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", createHash("sha256").update(`qtone-utility:${secret}`).digest(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(bytes), cipher.final()]).toString("utf8");
}
export function cashbackCheckDelay(attempts: number) {
  return Math.min(15 * 60_000, 30_000 * 2 ** Math.min(5, Math.max(0, attempts - 1)));
}
export function describeCashbackOrder(row: CashbackOrder) {
  const snapshot = row.companyPolicyCipher
    ? openFinance<Partial<MonetixUtilitySnapshot> & { rra?: RraOrderSnapshot["rra"]; policyVersion?: number }>(row.companyPolicyCipher) : null;
  const payer = row.payerPhoneCipher ? readUtilityPrivate(row.payerPhoneCipher) : "";
  const recipient = snapshot?.rra?.rewardDestination === "ejoheza" ? snapshot.rra.rewardReceiver ?? ""
    : snapshot?.rewardDestination === "ejoheza" ? snapshot.rewardReceiver ?? "" : payer;
  const expected = snapshot?.rra && row.amount && payer
    ? utilityPaymentCreditsFromSnapshot(row.companyPolicyCipher, row.amount, payer, row.id) ?? []
    : snapshot?.market === "monetix" && row.amount && snapshot.collection
    ? monetixUtilityCredits(row.amount, recipient, snapshot.collection, snapshot.cashbackBps ?? 200) : [];
  const reward = expected.find(c => c.beneficiary === "cashback")?.amount ?? row.cashbackEvidence?.amount ?? 0;
  const reference = row.cashbackEvidence?.mobileMoneyTransactionId?.trim() || null;
  const providerReference = row.cashbackEvidence?.providerTransferReference?.trim() || null;
  const state = row.cashbackEvidence?.providerTransferState;
  const recipientWalletConfirmed = row.cashbackEvidence?.recipientWalletConfirmed === true;
  const providerDisbursementConfirmed = row.cashbackEvidence?.providerDisbursementConfirmed === true;
  const disbursementStatus = row.paymentStatus === "failed" ? "not_due"
    : reward === 0 ? "not_applicable"
    : row.paymentStatus !== "succeeded" ? "pending"
    : reference && state === "succeeded" && recipientWalletConfirmed ? "paid"
    : state === "failed" ? "failed"
    : state === "succeeded" || state === "review" || row.cashbackEvidence?.state === "paid" && !reference ||
      row.cashbackEvidence?.state === "review" || row.cashbackLastError ? "review" : "pending";
  const age = Date.now() - (row.paymentConfirmedAt ?? row.paymentStartedAt ?? row.createdAt).getTime();
  let alert = row.paymentStatus === "failed" ? "Payment failed; no cashback is due."
    : disbursementStatus === "review" && providerDisbursementConfirmed && providerReference && !recipientWalletConfirmed
      ? "A separate provider lookup confirms the cashback transfer. Customer wallet receipt is not independently confirmed; do not report it as received."
    : disbursementStatus === "review" && state === "succeeded" && providerReference && !providerDisbursementConfirmed
      ? "A response reports success, but a separate provider lookup has not confirmed the transfer. Do not report cashback as paid."
    : disbursementStatus === "failed" ? "Provider credit failed. Resolve the original transfer; do not recharge the customer."
    : disbursementStatus === "review" ? "Cashback needs reconciliation; a wallet credit has not been proven."
    : row.cashbackLastError ? "An original-payment lookup or credit identity needs review. Do not charge again."
    : disbursementStatus === "pending" && age > 600000 ? "Payment or cashback confirmation is overdue."
    : null;
  const evidence: PlayPawaCombinedEvidence | null = row.playpawaEvidenceCipher
    ? JSON.parse(readUtilityPrivate(row.playpawaEvidenceCipher)) : null;
  const transfers = (evidence?.expectedTransfers ?? []).map((leg, index) => {
    const proof = evidence?.transfers.find(transfer => transfer.expectedBeneficiary === leg.beneficiary &&
      transfer.expectedPhone === leg.phone && transfer.expectedAmount === leg.amount) ?? evidence?.transfers[index];
    return { beneficiary: leg.beneficiary ?? "main", recipient: leg.phone, amount: leg.amount,
      state: proof?.providerDisbursementConfirmed === true ? "provider_confirmed"
        : proof?.state === "failed" ? "failed"
        : proof?.state === "succeeded" || proof?.state === "review" ? "review" : proof?.state ?? "pending",
      transferId: proof?.id ?? null,
      reference: proof?.transactionId ?? null,
      networkReference: leg.beneficiary === "cashback" && !recipientWalletConfirmed
        ? null : proof?.mobileMoneyTransactionId ?? null,
      providerReference: proof?.providerTransferReference ?? proof?.transactionId ?? null,
      providerDisbursementConfirmed: proof?.providerDisbursementConfirmed === true };
  });
  if (!alert && row.paymentStatus === "succeeded" && transfers.some(leg =>
    leg.amount > 0 && (["failed", "review"].includes(leg.state) || leg.state !== "succeeded" && age > 600000))) {
    alert = "A collection-split credit is failed, overdue or ambiguous. Check every original transfer; do not charge again.";
  }
  return {
    orderId: row.id, utility: cashbackUtilityKey(row.verticalId), serviceName: row.serviceName,
    paymentStatus: row.paymentStatus, deliveryStatus: row.status, disbursementStatus,
    amount: row.customerChargeAmount ?? row.amount ?? 0,
    cashbackAmount: reward,
    collectionAmount: expected.length
      ? expected.filter(c => c.beneficiary !== "cashback").reduce((sum, c) => sum + c.amount, 0)
      : row.cashbackEvidence?.collectionAmount ?? 0,
    rateBps: snapshot?.rra?.policy.allocationBps.customerCashback ?? snapshot?.cashbackBps ?? 200,
    policyVersion: snapshot?.rra ? snapshot.policyVersion ?? 0 : snapshot?.cashbackPolicyVersion ?? 0,
    payerPhone: payer, recipientPhone: recipient, collectionPhone: snapshot?.rra?.policy.recipients.main ?? snapshot?.collection ?? "",
    collectionId: row.providerPaymentTransactionId, collectionReference: evidence?.collectionReference ?? null,
    providerStatus: row.collectionProviderStatus, networkReference: recipientWalletConfirmed ? reference : null,
    providerDisbursementConfirmed,
    providerReference,
    destination: snapshot?.rra?.rewardDestination ?? snapshot?.rewardDestination ?? row.cashbackEvidence?.rewardDestination ?? "cashback",
    fundingMode: "customer_collection_split",
    createdAt: row.createdAt.toISOString(), paymentConfirmedAt: row.paymentConfirmedAt?.toISOString() ?? null,
    confirmedAt: row.cashbackEvidence?.confirmedAt ?? null,
    lastCheckedAt: row.lastProviderCheckAt?.toISOString() ?? null,
    nextCheckAt: row.cashbackNextCheckAt?.toISOString() ?? null,
    checkAttempts: row.cashbackCheckAttempts, alert, transfers,
  };
}
export async function registerCashbackCredit(input: {
  orderId: string; transferId: string; networkReference: string; amount: number; recipient: string;
}) {
  await db.insert(credits).values({ orderId: input.orderId, transferId: input.transferId,
    networkReference: input.networkReference, amount: input.amount, recipientCipher: sealFinance(input.recipient),
  }).onConflictDoNothing();
  const [saved] = await db.select().from(credits).where(eq(credits.orderId, input.orderId));
  if (!saved || saved.transferId !== input.transferId || saved.networkReference !== input.networkReference ||
    saved.amount !== input.amount || openFinance<string>(saved.recipientCipher) !== input.recipient) {
    throw new Error("Cashback credit identity conflicts with another recorded payment. Manual reconciliation required.");
  }
}
export async function observeCashbackOrder(row: CashbackOrder) {
  if (row.market !== "monetix" || !row.paymentStartedAt ||
    !["playpawa", "besoft"].includes(row.collectionProvider)) return;
  const transaction = describeCashbackOrder(row);
  // Stable financial observations, not timer ticks: repeated callbacks cannot duplicate an event.
  const { lastCheckedAt: _, nextCheckAt: __, checkAttempts: ___, ...financial } = transaction;
  const detail = JSON.stringify(financial);
  await db.insert(events).values({ orderId: row.id, fingerprint: financeHash(detail),
    paymentStatus: transaction.paymentStatus, disbursementStatus: transaction.disbursementStatus,
    detailCipher: sealFinance(financial),
  }).onConflictDoNothing({ target: [events.orderId, events.fingerprint] });
}
export type CashbackFilters = { utility?: string; status?: string; from?: string; to?: string; payerPhone?: string };
export function cashbackFilters(input: CashbackFilters) {
  const clauses = [eq(orders.market, "monetix"), inArray(orders.collectionProvider, ["playpawa", "besoft"]),
    sql`${orders.paymentStartedAt} is not null`];
  if (input.utility) {
    const aliases: Record<string, string[]> = { rra: ["rra", "tax", "taxes"], cashinout: ["cash", "cashinout", "cash-in-out", "cash_in_out"] };
    clauses.push(inArray(orders.verticalId, aliases[input.utility] ?? [input.utility]));
  }
  for (const [key, value] of [["from", input.from], ["to", input.to]] as const) {
    if (value) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new Error("Use dates in YYYY-MM-DD format.");
      // Dates are Rwanda calendar days, not the server's timezone.
      clauses.push(key === "from"
        ? sql`${orders.createdAt} >= (${value}::date::timestamp at time zone 'Africa/Kigali')`
        : sql`${orders.createdAt} < ((${value}::date + 1)::timestamp at time zone 'Africa/Kigali')`);
    }
  }
  return and(...clauses);
}
function matches(transaction: ReturnType<typeof describeCashbackOrder>, filters: CashbackFilters) {
  if (filters.payerPhone) {
    const payer = savingsPhone(filters.payerPhone);
    if (!payer) throw new Error("Enter a valid Rwanda paying phone.");
    if (transaction.payerPhone !== payer) return false;
  }
  return !filters.status || filters.status === "all" ||
    filters.status === "alerts" && !!transaction.alert ||
    filters.status === "paid" && transaction.disbursementStatus === "paid" ||
    filters.status === "pending" && ["pending", "review"].includes(transaction.disbursementStatus) ||
    filters.status === "failed" && (transaction.paymentStatus === "failed" || transaction.disbursementStatus === "failed");
}
/** Keyset paging limits memory; totals and CSV cover the entire filter, not only the displayed page. */
export async function* cashbackTransactions(filters: CashbackFilters) {
  if (filters.payerPhone && !savingsPhone(filters.payerPhone)) throw new Error("Enter a valid Rwanda paying phone.");
  let cursor: CashbackOrder | undefined;
  while (true) {
    const rows: CashbackOrder[] = await db.select().from(orders).where(and(cashbackFilters(filters),
      cursor ? sql`(${orders.createdAt}, ${orders.id}) < (${cursor.createdAt}, ${cursor.id}::uuid)` : undefined,
    )).orderBy(desc(orders.createdAt), desc(orders.id)).limit(500);
    for (const row of rows) {
      const transaction = describeCashbackOrder(row);
      if (matches(transaction, filters)) yield transaction;
    }
    if (rows.length < 500) break;
    cursor = rows[rows.length - 1];
  }
}
export async function cashbackReport(filters: CashbackFilters, offset = 0) {
  const result = { items: [] as ReturnType<typeof describeCashbackOrder>[], totalCount: 0, offset,
    hasMore: false, chargedAmount: 0, cashbackDue: 0, cashbackPaid: 0, cashbackOutstanding: 0, alertCount: 0 };
  for await (const transaction of cashbackTransactions(filters)) {
    if (result.totalCount >= offset && result.items.length < 50) result.items.push(transaction);
    result.totalCount++;
    if (transaction.paymentStatus === "succeeded") {
      result.chargedAmount += transaction.amount;
      result.cashbackDue += transaction.cashbackAmount;
      if (transaction.disbursementStatus === "paid") result.cashbackPaid += transaction.cashbackAmount;
      else result.cashbackOutstanding += transaction.cashbackAmount;
    }
    if (transaction.alert) result.alertCount++;
  }
  result.hasMore = result.totalCount > offset + result.items.length;
  return result;
}
export async function cashbackDetail(id: string) {
  const [row] = await db.select().from(orders).where(and(eq(orders.id, id), eq(orders.market, "monetix")));
  if (!row || !row.paymentStartedAt || !["playpawa", "besoft"].includes(row.collectionProvider)) return null;
  const history = await db.select({ id: events.id, paymentStatus: events.paymentStatus,
    disbursementStatus: events.disbursementStatus, createdAt: events.createdAt,
  }).from(events).where(eq(events.orderId, id)).orderBy(desc(events.createdAt));
  return { transaction: describeCashbackOrder(row),
    events: history.map(event => ({ ...event, createdAt: event.createdAt.toISOString() })) };
}
export function cashbackCsvCell(value: unknown) {
  // Prevent spreadsheet formula injection, including phone numbers beginning with '+'.
  const text = String(value ?? "").replace(/^[=+\-@\t\r]/, "'$&");
  return `"${text.replaceAll('"', '""')}"`;
}
