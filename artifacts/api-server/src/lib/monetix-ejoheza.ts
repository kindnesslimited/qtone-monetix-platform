import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import {
  db, monetixEjohezaLedgerTable as ledger, monetixEjohezaSettingsTable as settings,
  monetixEjohezaReportAccessTable as access, qtoneUtilityOrdersTable,
} from "@workspace/db";
import { sealFinance, openFinance } from "./company-policy-service";
import { decryptUtilityData } from "./qtone-utility-crypto";
import type { PlayPawaCombinedEvidence } from "./qtone-playpawa";
import { sendMonetixWhatsAppText } from "./monetix-whatsapp-cloud";
import { defaultChannelLocale } from "./monetix-utility-channel-i18n";

const INITIAL_RECEIVER = "250794230137";
export function savingsPhone(value: string): string | null {
  const digits = value.replace(/[+\s().-]/g, "");
  const normalized = /^07[89]\d{7}$/.test(digits) ? `250${digits.slice(1)}` : digits;
  return /^2507[89]\d{7}$/.test(normalized) ? normalized : null;
}
export function savingsHash(value: string): string {
  if (!process.env.SESSION_SECRET) throw new Error("Savings report protection is unavailable.");
  return createHmac("sha256", process.env.SESSION_SECRET).update(`monetix-ejoheza:${value}`).digest("hex");
}
export async function ejohezaOptions() {
  const [row] = await db.select().from(settings).orderBy(desc(settings.version)).limit(1);
  return { receiverPhone: row ? openFinance<string>(row.receiverCipher) : INITIAL_RECEIVER,
    version: row?.version ?? 0, cashbackBps: 200 as const };
}
export async function ejohezaSettingsHistory() {
  const rows = await db.select().from(settings).orderBy(desc(settings.version)).limit(100);
  return rows.map(row => ({ version: row.version, receiverPhone: openFinance<string>(row.receiverCipher),
    actorId: row.actorId, createdAt: row.createdAt.toISOString() }));
}
export async function changeEjohezaReceiver(receiverPhone: string, version: number, actorId: string) {
  const phone = savingsPhone(receiverPhone);
  if (!phone) throw new Error("Enter a valid Rwanda Mobile Money receiving number.");
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('monetix-ejoheza-settings'))`);
    const [latest] = await tx.select().from(settings).orderBy(desc(settings.version)).limit(1);
    if ((latest?.version ?? 0) !== version) throw new Error("The receiver changed. Refresh and confirm the new details.");
    const [saved] = await tx.insert(settings).values({ receiverCipher: sealFinance(phone), actorId }).returning();
    return { receiverPhone: phone, version: saved.version, cashbackBps: 200 as const };
  });
}

export async function recordSavingsElection(input: {
  orderId: string; payer: string; customerName: string | null; receiver: string; settingsVersion: number; amount: number;
}) {
  await db.insert(ledger).values({
    orderId: input.orderId, payerHash: savingsHash(input.payer), payerCipher: sealFinance(input.payer),
    customerNameCipher: input.customerName ? sealFinance(input.customerName) : null,
    receiverCipher: sealFinance(input.receiver), settingsVersion: input.settingsVersion, amount: input.amount,
  }).onConflictDoNothing({ target: ledger.orderId });
}
export async function syncSavingsProof(order: Pick<typeof qtoneUtilityOrdersTable.$inferSelect, "id" | "cashbackEvidence" | "paymentStatus">) {
  const evidence = order.cashbackEvidence;
  const reference = evidence?.mobileMoneyTransactionId?.trim();
  await db.update(ledger).set({
    status: reference ? "collected" : order.paymentStatus === "failed" ? "failed"
      : evidence?.state === "review" ? "review" : "pending",
    mobileMoneyReference: reference ?? null,
    confirmedAt: reference ? new Date(evidence?.confirmedAt ?? new Date()) : null,
    updatedAt: new Date(),
  }).where(and(eq(ledger.orderId, order.id), isNull(ledger.mobileMoneyReference)));
}

/** Summaries include the whole ledger; paging never changes accumulated balances. */
export async function ejohezaReport(payerHash?: string, offset = 0) {
  const where = payerHash ? eq(ledger.payerHash, payerHash) : undefined;
  const total = await db.select({
    collectedAmount: sql<number>`coalesce(sum(case when ${ledger.status}='collected' then ${ledger.amount} else 0 end),0)::integer`,
    pendingAmount: sql<number>`coalesce(sum(case when ${ledger.status} in ('pending','review') then ${ledger.amount} else 0 end),0)::integer`,
    transactionCount: sql<number>`count(*)::integer`,
  }).from(ledger).where(where);
  const rows = await db.select().from(ledger).where(where).orderBy(desc(ledger.createdAt), desc(ledger.id)).limit(51).offset(offset);
  const orderIds = rows.slice(0, 50).map(row => row.orderId);
  const orders = orderIds.length
    ? await db.select().from(qtoneUtilityOrdersTable).where(inArray(qtoneUtilityOrdersTable.id, orderIds))
    : [];
  const ordersById = new Map(orders.map(order => [order.id, order]));
  const grouped = await db.select({
    payerHash: ledger.payerHash,
    payerCipher: sql<string>`min(${ledger.payerCipher})`,
    collectedAmount: sql<number>`coalesce(sum(case when ${ledger.status}='collected' then ${ledger.amount} else 0 end),0)::integer`,
    pendingAmount: sql<number>`coalesce(sum(case when ${ledger.status} in ('pending','review') then ${ledger.amount} else 0 end),0)::integer`,
    transactionCount: sql<number>`count(*)::integer`,
  }).from(ledger).where(where).groupBy(ledger.payerHash).orderBy(ledger.payerHash).limit(51).offset(payerHash ? 0 : offset);
  return {
    ...total[0], officialEjohezaCreditConfirmed: false as const, offset, hasMore: rows.length > 50 || grouped.length > 50,
    items: rows.slice(0, 50).map(row => {
      const order = ordersById.get(row.orderId);
      let evidence: PlayPawaCombinedEvidence | null = null;
      if (order?.playpawaEvidenceCipher) {
        try { evidence = JSON.parse(decryptUtilityData(order.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence; }
        catch { evidence = null; }
      }
      const expected = evidence?.expectedTransfers ?? [];
      const transfers = expected.length ? expected.map((leg, index) => {
        const proof = evidence?.transfers.find(transfer =>
          transfer.expectedBeneficiary === leg.beneficiary &&
          transfer.expectedPhone === leg.phone && transfer.expectedAmount === leg.amount) ??
          evidence?.transfers[index];
        return {
          beneficiary: leg.beneficiary ?? "credit",
          recipient: leg.phone,
          amount: leg.amount,
          state: proof?.state === "succeeded" && !proof.mobileMoneyTransactionId
            ? "awaiting_wallet_reference" : proof?.state ?? "pending",
          transferId: proof?.id ?? null,
          reference: proof?.transactionId ?? null,
          networkReference: proof?.state === "succeeded" ? proof.mobileMoneyTransactionId ?? null : null,
        };
      }) : (evidence?.transfers ?? []).map(transfer => ({
        beneficiary: transfer.expectedBeneficiary ?? "credit",
        recipient: transfer.expectedPhone ?? "",
        amount: transfer.expectedAmount ?? 0,
        state: transfer.state === "succeeded" && !transfer.mobileMoneyTransactionId
          ? "awaiting_wallet_reference" : transfer.state,
        transferId: transfer.id,
        reference: transfer.transactionId,
        networkReference: transfer.state === "succeeded" ? transfer.mobileMoneyTransactionId ?? null : null,
      }));
      return {
        orderId: row.orderId, payerPhone: openFinance<string>(row.payerCipher),
        customerName: row.customerNameCipher ? openFinance<string>(row.customerNameCipher) : null,
        receiverPhone: openFinance<string>(row.receiverCipher), amount: row.amount, status: row.status,
        mobileMoneyReference: row.mobileMoneyReference,
        collectionId: order?.providerPaymentTransactionId ?? null,
        collectionReference: evidence?.collectionReference ?? null,
        transfers, createdAt: row.createdAt.toISOString(),
        confirmedAt: row.confirmedAt?.toISOString() ?? null,
      };
    }),
    customers: grouped.slice(0, 50).map(row => ({
      payerPhone: openFinance<string>(row.payerCipher), collectedAmount: row.collectedAmount,
      pendingAmount: row.pendingAmount, transactionCount: row.transactionCount,
    })),
  };
}

export function ejohezaCustomerReport(report: Awaited<ReturnType<typeof ejohezaReport>>) {
  return { ...report, items: report.items.map(item => ({
    ...item, receiverPhone: "", transfers: item.transfers.map(transfer => ({ ...transfer, recipient: "" })),
  })) };
}

export async function requestSavingsReportCode(payerPhone: string, ip: string) {
  const phone = savingsPhone(payerPhone);
  if (!phone) throw new Error("Enter the Rwanda Mobile Money number that paid.");
  const payerHash = savingsHash(phone), ipHash = savingsHash(`ip:${ip}`);
  const id = randomUUID(), code = String(randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${payerHash}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${ipHash}))`);
    const recent = await tx.select({ id: access.id }).from(access).where(and(
      or(eq(access.payerHash, payerHash), eq(access.ipHash, ipHash)),
      gt(access.createdAt, new Date(Date.now() - 15 * 60_000)),
    )).limit(6);
    if (recent.length >= 5) throw new Error("Too many code requests. Try again in 15 minutes.");
    await tx.insert(access).values({ id, payerHash, ipHash, codeHash: savingsHash(`${id}:${code}`), expiresAt });
  });
  const text = defaultChannelLocale(phone) === "rw"
    ? `Kode yo kureba raporo yawe y'amafaranga yegeranyijwe yo kwizigamira muri EjoHeza: ${code}. Iramara iminota 10. Ntuyihe undi muntu.`
    : `Your Monetise Ejoheza savings collection report code: ${code}. Expires in 10 minutes. Do not share it.`;
  const result = await sendMonetixWhatsAppText(phone, text);
  if (!result.accepted) {
    await db.update(access).set({ expiresAt: new Date() }).where(eq(access.id, id));
    throw new Error("Could not send the code. Open the Monetise WhatsApp chat, send EJOHEZA, then request a new code.");
  }
  return { challengeId: id, expiresAt: expiresAt.toISOString() };
}
export async function verifySavingsReportCode(challengeId: string, code: string) {
  const token = randomBytes(32).toString("base64url");
  const result = await db.transaction(async tx => {
    const [row] = await tx.select().from(access).where(eq(access.id, challengeId)).for("update");
    if (!row || row.verifiedAt || row.expiresAt.getTime() <= Date.now() || row.attempts >= 5) return null;
    await tx.update(access).set({ attempts: row.attempts + 1 }).where(eq(access.id, challengeId));
    if (savingsHash(`${challengeId}:${code}`) !== row.codeHash) return null;
    await tx.update(access).set({
      verifiedAt: new Date(), tokenHash: savingsHash(token), expiresAt: new Date(Date.now() + 15 * 60_000),
    }).where(eq(access.id, challengeId));
    return row.payerHash;
  });
  if (!result) throw new Error("Invalid or expired verification code.");
  return { token, payerHash: result };
}
export async function savingsReportPayer(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const [row] = await db.select({ payerHash: access.payerHash }).from(access).where(and(
    eq(access.tokenHash, savingsHash(token)), gt(access.expiresAt, new Date()),
  )).limit(1);
  return row?.payerHash ?? null;
}
