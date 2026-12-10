import { beSoftCollectionAvailable, beSoftRejectedBeforeCharge, readBeSoftCollection, submitBeSoftCollection } from "./besoft-collections";
import { customerMobileMoneyProviders } from "./company-policy-service";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { db, monetixCardPassesTable, monetixMobilePassesTable, qtoneEligibleSalesTable, qtoneRewardRulesTable, type MonetixMobilePass } from "@workspace/db";
import { findTransactionId } from "./paid-radio";
import { monetixCountryPhone, monetixCountryPrice, monetixCollectionPayee } from "./monetix-mobile-policy";
import {
  classifyPlayPawaStatus, classifyPlayPawaTransfer, getPlayPawaCollectionStatus, getPlayPawaTransferStatus,
  normalizePlayPawaMtnPhone, playPawaCollectionPayer, playPawaConfigured, playPawaRejectedBeforeCollection,
  requestPlayPawaCollectionTransfer, type PlayPawaCombinedEvidence,
} from "./qtone-playpawa";

// Separate from Stripe initialization: mobile money never depends on card credentials.
let initialization: Promise<void> | undefined;
export function initMonetixMobilePasses() {
  return initialization ??= db.execute(sql`
    CREATE TABLE IF NOT EXISTS monetix_mobile_passes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text NOT NULL,
      country_code text NOT NULL, amount integer NOT NULL, currency text NOT NULL,
      phone_cipher text NOT NULL, collection_provider text NOT NULL DEFAULT 'besoft',
      status text NOT NULL DEFAULT 'pending',
      provider_transaction_id text, playpawa_evidence_cipher text,
      attempted_at timestamptz, checked_at timestamptz,
      paid_at timestamptz, access_expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE monetix_mobile_passes ADD COLUMN IF NOT EXISTS collection_provider text NOT NULL DEFAULT 'besoft';
    ALTER TABLE monetix_mobile_passes ADD COLUMN IF NOT EXISTS playpawa_evidence_cipher text;
    CREATE UNIQUE INDEX IF NOT EXISTS monetix_mobile_transaction_unique ON monetix_mobile_passes(provider_transaction_id);
    CREATE INDEX IF NOT EXISTS monetix_mobile_user_status_idx ON monetix_mobile_passes(user_id, status);
  `).then(() => undefined).catch(error => { initialization = undefined; throw error; });
}

function phoneKey() {
  if (!process.env.SESSION_SECRET) throw new Error("Session security unavailable.");
  return createHash("sha256").update(process.env.SESSION_SECRET).digest();
}
function encryptPhone(phone: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", phoneKey(), iv);
  const bytes = Buffer.concat([cipher.update(phone, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), bytes].map(value => value.toString("base64url")).join(".");
}
function decryptPhone(value: string) {
  const [iv, tag, bytes] = value.split(".").map(part => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", phoneKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(bytes), decipher.final()]).toString("utf8");
}

export async function mobilePassConfig(country: "RW" | "TZ" = "TZ") {
  const amount = monetixCountryPrice(country);
  let mopayAvailable = false, besoftAvailable = false;
  try {
    const enabled = await customerMobileMoneyProviders();
    mopayAvailable = country === "RW" && enabled.mopay && playPawaConfigured() &&
      /^2507\d{8}$/.test(monetixCollectionPayee("RW").replace(/^\+/, ""));
    besoftAvailable = enabled.besoft &&
      await beSoftCollectionAvailable(country, monetixCollectionPayee(country).replace(/^\+/, ""));
  } catch { /* Explicit unavailable config. */ }
  const providerAvailable = mopayAvailable || besoftAvailable;
  return { available: amount !== null && providerAvailable, providerAvailable, mopayAvailable, besoftAvailable,
    amount, currency: country === "RW" ? "RWF" as const : "TZS" as const,
    countryCode: country, accessDays: 30 };
}

export async function activeMonetixMobilePass(userId: string) {
  await initMonetixMobilePasses();
  const [row] = await db.select().from(monetixMobilePassesTable).where(and(
    eq(monetixMobilePassesTable.userId, userId), eq(monetixMobilePassesTable.status, "paid"),
    gt(monetixMobilePassesTable.accessExpiresAt, new Date()),
  )).orderBy(desc(monetixMobilePassesTable.accessExpiresAt)).limit(1);
  return row ?? null;
}

export async function latestMonetixMobilePass(userId: string) {
  await initMonetixMobilePasses();
  const [row] = await db.select().from(monetixMobilePassesTable).where(eq(monetixMobilePassesTable.userId, userId))
    .orderBy(desc(monetixMobilePassesTable.createdAt)).limit(1);
  return row ?? null;
}

export function mobilePassResponse(row: MonetixMobilePass) {
  return { id: row.id, status: row.status, amount: row.amount, currency: row.currency as "RWF" | "TZS",
    provider: row.collectionProvider,
    accessExpiresAt: row.accessExpiresAt?.toISOString() ?? null,
    message: row.status === "paid" ? "Your 30-day access is active." : row.status === "failed"
      ? "The provider confirmed this payment failed. You can try again."
      : row.providerTransactionId ? "Approve the mobile-money prompt, then check payment. Do not pay twice."
      : "Payment confirmation is pending. Do not start another payment; contact support if this persists." };
}

export function monetixMobileMoneyPassCollection(input: { payer: string; payee: string; amount: number; passId: string }) {
  const message = `MONETIX PASS ${input.passId.slice(0, 8).toUpperCase()}`;
  return {
    phoneNumber: input.payer,
    amount: input.amount,
    message,
    transfers: [{ phoneNumber: input.payee, typeId: 1 as const, amount: input.amount, message }],
  };
}

export function monetixMobileMoneyPassCollectionConfirmed(
  body: unknown, expectedId: string, expectedAmount: number, expectedPayer: string,
): boolean {
  const result = classifyPlayPawaStatus(body, expectedId);
  return result.state === "succeeded" && result.collectedAmount === expectedAmount &&
    playPawaCollectionPayer(body) === expectedPayer;
}

export async function startMonetixMobilePass(userId: string, inputPhone: string, country: "RW" | "TZ" = "TZ",
  requestedProvider?: "playpawa" | "besoft") {
  const phone = monetixCountryPhone(inputPhone, country);
  if (!phone) throw new Error("Enter a valid mobile-money number for your country.");
  if (requestedProvider === "playpawa" && country === "RW" && !normalizePlayPawaMtnPhone(phone)) {
    throw new Error("Enter a valid MTN or Airtel Rwanda Mobile Money number.");
  }
  const config = await mobilePassConfig(country);
  const payee = monetixCollectionPayee(country);
  const collectionProvider = requestedProvider ?? (country === "RW" && config.mopayAvailable ? "playpawa" : "besoft");
  if (!config.available || config.amount === null ||
      (collectionProvider === "playpawa" ? !config.mopayAvailable : !config.besoftAvailable)) {
    throw new Error("Mobile-money checkout is not available yet.");
  }
  await initMonetixMobilePasses();
  const attempt = await db.transaction(async tx => {
    // Same lock as card/PayPal: prevent cross-method and double-click purchases.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`monetix-card:${userId}`}))`);
    const [existing] = await tx.select().from(monetixMobilePassesTable).where(and(
      eq(monetixMobilePassesTable.userId, userId),
      or(eq(monetixMobilePassesTable.status, "pending"), and(eq(monetixMobilePassesTable.status, "paid"),
        gt(monetixMobilePassesTable.accessExpiresAt, new Date()))),
    )).orderBy(desc(monetixMobilePassesTable.createdAt)).limit(1);
    if (existing) return { row: existing, submit: false };
    const [card] = await tx.select().from(monetixCardPassesTable).where(and(
      eq(monetixCardPassesTable.userId, userId), or(eq(monetixCardPassesTable.status, "pending"),
        and(eq(monetixCardPassesTable.status, "paid"), gt(monetixCardPassesTable.accessExpiresAt, new Date()))),
    )).limit(1);
    if (card) throw new Error("You already have access or a card/PayPal checkout. Finish or check that payment first.");
    const [row] = await tx.insert(monetixMobilePassesTable).values({
      userId, countryCode: country, currency: config.currency, amount: config.amount!, phoneCipher: encryptPhone(phone),
      collectionProvider,
      attemptedAt: new Date(),
    }).returning();
    return { row, submit: true };
  });
  if (!attempt.submit) return attempt.row;
  // Commit before debit. An ambiguous response is never retried as a new charge.
  try {
    if (attempt.row.collectionProvider === "playpawa") {
      const response = await requestPlayPawaCollectionTransfer({
        ...monetixMobileMoneyPassCollection({
          payer: decryptPhone(attempt.row.phoneCipher), payee,
          amount: attempt.row.amount, passId: attempt.row.id,
        }),
      });
      const evidence: PlayPawaCombinedEvidence = {
        collectionReference: response.collectionReference,
        expectedTransfers: [{ phone: payee, amount: attempt.row.amount, typeId: 1, beneficiary: "monetix" }],
        transfers: response.transfers,
      };
      const [row] = await db.update(monetixMobilePassesTable).set({
        providerTransactionId: response.transactionId,
        playpawaEvidenceCipher: encryptPhone(JSON.stringify(evidence)),
      }).where(eq(monetixMobilePassesTable.id, attempt.row.id)).returning();
      return row;
    }
    const response = await submitBeSoftCollection({
      amount: attempt.row.amount, currency: config.currency, country, collectionPayee: payee,
      payer: decryptPhone(attempt.row.phoneCipher), key: `monetix-pass-${attempt.row.id}`,
    });
    const id = findTransactionId(response);
    const [row] = await db.update(monetixMobilePassesTable).set({ providerTransactionId: id })
      .where(eq(monetixMobilePassesTable.id, attempt.row.id)).returning();
    return row;
  } catch (error) {
    if ((attempt.row.collectionProvider === "playpawa" && playPawaRejectedBeforeCollection(error)) ||
        (attempt.row.collectionProvider === "besoft" && beSoftRejectedBeforeCharge(error))) {
      const [failed] = await db.update(monetixMobilePassesTable).set({ status: "failed" })
        .where(eq(monetixMobilePassesTable.id, attempt.row.id)).returning();
      return failed;
    }
    return attempt.row;
  }
}

export async function refreshMonetixMobilePass(row: MonetixMobilePass) {
  if (row.status !== "pending" || !row.providerTransactionId) return row;
  const [claimed] = await db.update(monetixMobilePassesTable).set({ checkedAt: new Date() }).where(and(
    eq(monetixMobilePassesTable.id, row.id), eq(monetixMobilePassesTable.status, "pending"),
    or(isNull(monetixMobilePassesTable.checkedAt), lt(monetixMobilePassesTable.checkedAt, new Date(Date.now() - 10_000))),
  )).returning();
  if (!claimed) return row;
  try {
    let status: "succeeded" | "failed" | "pending" = "pending";
    if (row.collectionProvider === "playpawa") {
      const body = await getPlayPawaCollectionStatus(row.providerTransactionId);
      const collection = classifyPlayPawaStatus(body, row.providerTransactionId);
      if (collection.state === "failed") status = "failed";
      else if (monetixMobileMoneyPassCollectionConfirmed(body, row.providerTransactionId, row.amount, decryptPhone(row.phoneCipher))) {
        const evidenceText = row.playpawaEvidenceCipher ? decryptPhone(row.playpawaEvidenceCipher) : null;
        if (!evidenceText) return claimed;
        const evidence = JSON.parse(evidenceText) as PlayPawaCombinedEvidence;
        if (evidence.collectionReference && evidence.collectionReference !== collection.transactionId) return claimed;
        const expectedTransfers = evidence.expectedTransfers ?? [];
        const transfers = await Promise.all(evidence.transfers.map(async (transfer, index) => {
          const expected = expectedTransfers[index];
          if (!transfer.id || !expected) return { ...transfer, state: "review" as const };
          try {
            return classifyPlayPawaTransfer(await getPlayPawaTransferStatus(transfer.id), {
              id: transfer.id, transactionId: transfer.transactionId,
              phone: expected.phone, amount: expected.amount, typeId: expected.typeId,
              collectionId: row.providerTransactionId,
            });
          } catch { return { ...transfer, state: "pending" as const }; }
        }));
        const complete = expectedTransfers.length > 0 && transfers.length === expectedTransfers.length &&
          transfers.every(transfer => transfer.state === "succeeded" && transfer.providerDisbursementConfirmed === true);
        await db.update(monetixMobilePassesTable).set({
          playpawaEvidenceCipher: encryptPhone(JSON.stringify({ ...evidence, transfers })),
        }).where(eq(monetixMobilePassesTable.id, row.id));
        if (complete) status = "succeeded";
      }
    } else {
      const result = await readBeSoftCollection(row.providerTransactionId, row.amount, row.currency);
      status = result.status ?? "pending";
    }
    if (status !== "succeeded" && status !== "failed") return claimed;
    return await db.transaction(async tx => {
      const [current] = await tx.select().from(monetixMobilePassesTable)
        .where(eq(monetixMobilePassesTable.id, row.id)).for("update");
      if (current.status !== "pending") return current;
      const now = new Date();
      const [saved] = await tx.update(monetixMobilePassesTable).set({
        status: status === "succeeded" ? "paid" : "failed", paidAt: status === "succeeded" ? now : null,
        accessExpiresAt: status === "succeeded" ? new Date(now.getTime() + 30 * 86400_000) : null,
      }).where(eq(monetixMobilePassesTable.id, row.id)).returning();
      if (status === "succeeded" && row.countryCode !== "RW") {
        await tx.insert(qtoneRewardRulesTable).values({
          countryCode: row.countryCode, currencyCode: row.currency, currencyExponent: row.currency === "RWF" ? 0 : 2, supplierCode: row.collectionProvider,
          productCode: "monetix_mobile_30d", productLabel: "Monetix 30-day mobile-money access",
          allocationBasis: "eligible_sales", creatorPoolBps: 5000, qtoneRevenueBps: 5000,
          customerCashbackBps: 0, supplierCommissionBps: 0, enabled: true,
          createdBy: "system:monetix-mobile", updatedBy: "system:monetix-mobile",
        }).onConflictDoNothing();
        await tx.insert(qtoneEligibleSalesTable).values({
          countryCode: row.countryCode, currencyCode: row.currency, supplierCode: row.collectionProvider, productCode: "monetix_mobile_30d",
          providerTransactionId: row.providerTransactionId!, saleAmountMinor: row.amount * (row.currency === "RWF" ? 1 : 100),
          saleStatus: "eligible", occurredAt: now, sourceReference: row.id,
          createdBy: "system:monetix-mobile", updatedBy: "system:monetix-mobile",
        }).onConflictDoNothing();
      }
      return saved;
    });
  } catch { return claimed; }
}
