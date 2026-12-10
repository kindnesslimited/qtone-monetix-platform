import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, gt, ilike, inArray, lt, ne, or, sql } from "drizzle-orm";
import {
  db, companyFinanceAuditTable as audit, companyPaymentProposalsTable as proposals,
  companyPaymentSettingsTable as settings, companySettlementsTable as settlements,
  qtoneUtilityOrdersTable as orders,
} from "@workspace/db";
import { sendQtoneAdminAnnouncement } from "./email-notifications";
import {
  FinanceAuditSetupError, RRA_POLICY_SCOPE, financeAuditProtectionReady,
  financeHash, openFinance, rraPolicyView, sealFinance, utilityPaymentCreditsFromSnapshot,
  type RraOrderSnapshot,
} from "./company-policy-service";
import { rraSettlementIdempotencyKey, validateRraPolicy, type RraMarket, type RraPolicy } from "./rra-policy-model";
import { decryptUtilityData } from "./qtone-utility-crypto";

type RraAuditInput = { actorId: string; ip: string; action: string; details: unknown };
async function appendRraAudit(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], market: RraMarket, entry: RraAuditInput) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('company-finance-audit-guard'))`);
  if (!await financeAuditProtectionReady(tx)) throw new FinanceAuditSetupError();
  await tx.insert(audit).values({
    scope: RRA_POLICY_SCOPE[market], actorId: entry.actorId,
    action: entry.action, ip: entry.ip, detailsCipher: sealFinance(entry.details),
  });
}

export async function getRraAdminSettings(market: RraMarket) {
  const [row] = await db.select().from(settings).where(eq(settings.id, RRA_POLICY_SCOPE[market]));
  const config = (await rraPolicyView(market)).config;
  const history = await db.select().from(audit).where(eq(audit.scope, RRA_POLICY_SCOPE[market]))
    .orderBy(desc(audit.createdAt)).limit(100);
  return {
    market, version: row?.version ?? 0, active: row?.active ?? true, config,
    approvedAt: row?.approvedAt?.toISOString() ?? null,
    auditProtectionReady: await financeAuditProtectionReady(db),
    history: history.map(item => ({
      id: item.id, actorId: item.actorId, action: item.action,
      details: openFinance<unknown>(item.detailsCipher), createdAt: item.createdAt.toISOString(),
    })),
  };
}

export async function proposeRraPolicy(
  market: RraMarket,
  input: { version: number; config: RraPolicy },
  actorId: string,
  email: string,
) {
  validateRraPolicy(input.config);
  const scope = RRA_POLICY_SCOPE[market], id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rra-policy:${scope}:${actorId}`}))`);
    if (!await financeAuditProtectionReady(tx)) throw new FinanceAuditSetupError();
    const recent = await tx.select().from(proposals).where(and(
      eq(proposals.scope, scope), eq(proposals.actorId, actorId),
      gt(proposals.createdAt, new Date(Date.now() - 60 * 60_000)),
    )).orderBy(desc(proposals.createdAt)).limit(5);
    if (recent.length >= 5 || (recent[0] && Date.now() - recent[0].createdAt.getTime() < 60_000)) {
      throw new Error("Wait one minute between approval codes; at most five can be requested per hour.");
    }
    const [current] = await tx.select().from(settings).where(eq(settings.id, scope)).for("share");
    if ((current?.version ?? 0) !== input.version) throw new Error("RRA settings changed. Refresh before requesting a code.");
    await tx.update(proposals).set({ status: "superseded" }).where(and(
      eq(proposals.scope, scope), eq(proposals.actorId, actorId),
      inArray(proposals.status, ["pending", "sending"]),
    ));
    await tx.insert(proposals).values({
      id, scope, actorId, emailHash: financeHash(email.toLowerCase()),
      baseVersion: input.version, configCipher: sealFinance(input.config),
      codeHash: financeHash(`rra:${scope}:${id}:${actorId}:${input.version}:${code}`),
      status: "sending", expiresAt, ip: "approval-request",
    });
    await appendRraAudit(tx, market, {
      actorId, ip: "approval-request", action: "rra_policy_otp_requested",
      details: { proposalId: id, baseVersion: input.version },
    });
  });
  const brand = market === "qtone" ? "qtone" : "monetix";
  try {
    await sendQtoneAdminAnnouncement(email, `Approve ${brand.toUpperCase()} RRA settings`,
      `Your one-time code is ${code}. It expires in 10 minutes and approves only proposal ${id}.\n` +
      `RRA settings version ${input.version}; this does not start a payment or transfer.`, brand);
    const [sent] = await db.update(proposals).set({ status: "pending" })
      .where(and(eq(proposals.id, id), eq(proposals.status, "sending"))).returning({ id: proposals.id });
    if (!sent) throw new Error("A newer approval request superseded this code. Use the latest email.");
  } catch (error) {
    await db.update(proposals).set({ status: "email_failed" }).where(eq(proposals.id, id));
    throw new Error(error instanceof Error ? error.message : "Approval email failed. No RRA setting changed.");
  }
  const [local, domain] = email.split("@");
  return { proposalId: id, expiresAt: expiresAt.toISOString(), maskedEmail: `${local.slice(0, 2)}***@${domain}` };
}

export async function confirmRraPolicy(
  market: RraMarket,
  input: { proposalId: string; code: string },
  actorId: string,
  email: string,
  ip: string,
) {
  const scope = RRA_POLICY_SCOPE[market];
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rra-policy:${scope}`}))`);
    if (!await financeAuditProtectionReady(tx)) throw new FinanceAuditSetupError();
    const [proposal] = await tx.select().from(proposals).where(and(
      eq(proposals.id, input.proposalId), eq(proposals.scope, scope), eq(proposals.actorId, actorId),
    )).for("update");
    if (!proposal || proposal.status !== "pending" || proposal.expiresAt <= new Date() || proposal.attempts >= 5 ||
      proposal.emailHash !== financeHash(email.toLowerCase())) {
      return { error: "This code is invalid, expired or already used." };
    }
    const expected = Buffer.from(proposal.codeHash);
    const supplied = Buffer.from(financeHash(`rra:${scope}:${proposal.id}:${actorId}:${proposal.baseVersion}:${input.code}`));
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      const attempts = proposal.attempts + 1;
      await tx.update(proposals).set({ attempts, status: attempts >= 5 ? "locked" : "pending" })
        .where(eq(proposals.id, proposal.id));
      await appendRraAudit(tx, market, {
        actorId, ip, action: "rra_policy_otp_rejected",
        details: { proposalId: proposal.id, attempts },
      });
      return { error: "Incorrect code. Five failed attempts lock this approval." };
    }
    const [current] = await tx.select().from(settings).where(eq(settings.id, scope)).for("update");
    if ((current?.version ?? 0) !== proposal.baseVersion) {
      await tx.update(proposals).set({ status: "stale" }).where(eq(proposals.id, proposal.id));
      return { error: "RRA settings changed. Refresh and request a new approval code." };
    }
    const config = openFinance<RraPolicy>(proposal.configCipher);
    validateRraPolicy(config);
    const approvedAt = new Date(), version = proposal.baseVersion + 1;
    const before = current?.active ? openFinance<RraPolicy>(current.configCipher) : null;
    await tx.insert(settings).values({
      id: scope, version, active: true, configCipher: proposal.configCipher,
      approvedBy: actorId, approvedAt,
    }).onConflictDoUpdate({
      target: settings.id,
      set: { version, active: true, configCipher: proposal.configCipher, approvedBy: actorId, approvedAt },
    });
    await tx.update(proposals).set({ status: "approved", attempts: proposal.attempts + 1 })
      .where(eq(proposals.id, proposal.id));
    await appendRraAudit(tx, market, {
      actorId, ip, action: "rra_policy_approved",
      details: { proposalId: proposal.id, version, before, after: config, changed: Object.keys(config) },
    });
    return { version };
  });
  if ("error" in result) throw new Error(result.error);
  try {
    await sendQtoneAdminAnnouncement(email, `${market.toUpperCase()} RRA settings updated`,
      `RRA payment settings version ${result.version} is active for new orders.\n` +
      `Administrator ${actorId}; ${new Date().toISOString()}. Existing orders keep their saved settings.`,
      market);
  } catch {
    // The immutable approval audit is the source of truth; notification failure
    // must not roll back or duplicate the approved version.
  }
  return getRraAdminSettings(market);
}

export type RraReportFilters = { from?: Date; to?: Date; payerPhone?: string; status?: string; offset?: number; orderId?: string };
export async function rraReport(market: RraMarket, filters: RraReportFilters = {}) {
  const candidateTerms = [
    eq(orders.market, market), ne(orders.status, "quoted"),
    or(eq(orders.verticalId, "rra"), eq(orders.verticalId, "tax"), eq(orders.verticalId, "taxes"),
      ilike(orders.serviceName, "%RRA%"), ilike(orders.productName, "%RRA%")),
    filters.from ? gte(orders.createdAt, filters.from) : undefined,
    filters.to ? lt(orders.createdAt, filters.to) : undefined,
    filters.orderId ? eq(orders.id, filters.orderId) : undefined,
  ].filter(Boolean);
  const rows = await db.select().from(orders).where(and(...candidateTerms))
    .orderBy(desc(orders.createdAt), desc(orders.id));
  const mapped = rows.flatMap(row => {
    if (!row.companyPolicyCipher || !row.amount) return [];
    let snapshot: RraOrderSnapshot;
    try { snapshot = openFinance<RraOrderSnapshot>(row.companyPolicyCipher); } catch { return []; }
    if (snapshot.category !== "rra" || !snapshot.rra) return [];
    const payerPhone = row.payerPhoneCipher ? decryptUtilityData(row.payerPhoneCipher) : "";
    if (filters.payerPhone && payerPhone !== filters.payerPhone) return [];
    const creditRecipients = utilityPaymentCreditsFromSnapshot(
      row.companyPolicyCipher, row.amount, payerPhone, row.id,
    ) ?? [];
    const recipientByBeneficiary = new Map(creditRecipients.map(credit => [credit.beneficiary, credit.phone]));
    return [{
      orderId: row.id, market, policyVersion: snapshot.policyVersion,
      serviceName: row.serviceName, payerPhone,
      serviceAmount: snapshot.rra.amounts.serviceAmount,
      serviceCharge: snapshot.rra.amounts.serviceCharge,
      totalAmount: snapshot.rra.amounts.totalAmount,
      customerCashback: snapshot.rra.amounts.customerCashback,
      besoftShare: snapshot.rra.amounts.besoft,
      adminShare: snapshot.rra.amounts.admin,
      collectionRemainder: snapshot.rra.amounts.main,
      paymentStatus: row.paymentStatus, deliveryStatus: row.deliveryStatus,
      collectionReference: row.providerPaymentTransactionId,
      createdAt: row.createdAt.toISOString(),
      paymentConfirmedAt: row.paymentConfirmedAt?.toISOString() ?? null,
      recipientByBeneficiary: Object.fromEntries(recipientByBeneficiary),
    }];
  });
  const keys = mapped.map(row => rraSettlementIdempotencyKey(market, row.orderId));
  const records = keys.length ? await db.select().from(settlements)
    .where(inArray(settlements.idempotencyKey, keys)) : [];
  const byKey = new Map(records.map(record => [record.idempotencyKey, record]));
  const reconciled = mapped.map(row => {
    const { recipientByBeneficiary, ...reportRow } = row;
    const record = byKey.get(rraSettlementIdempotencyKey(market, row.orderId));
    const amounts = record?.amounts ?? {};
    const evidence = record?.evidence ?? {};
    const transfers = (["cashback", "besoft", "admin", "main"] as const)
      .map(beneficiary => {
        const amount = amounts[beneficiary] ?? row[
          beneficiary === "cashback" ? "customerCashback"
            : beneficiary === "besoft" ? "besoftShare"
              : beneficiary === "admin" ? "adminShare" : "collectionRemainder"
        ];
        const creditEvidence = evidence[beneficiary];
        const walletConfirmationMissing = market === "monetix" && beneficiary === "cashback" &&
          amount > 0 && (creditEvidence?.state === "paid" || creditEvidence?.state === "succeeded" ||
            !!creditEvidence?.reference) &&
          creditEvidence?.recipientWalletConfirmed !== true;
        return {
        beneficiary,
        recipientPhone: recipientByBeneficiary[beneficiary] ?? "",
        amount,
        status: amount === 0 ? "not_applicable" : row.paymentStatus === "failed" ? "not_due"
          : walletConfirmationMissing ? "review" : creditEvidence?.state ?? "pending",
        reference: walletConfirmationMissing ? null : creditEvidence?.reference ?? null,
        providerReference: walletConfirmationMissing ? creditEvidence?.reference ?? null : null,
        recordedAt: creditEvidence?.recordedAt ?? row.createdAt,
        confirmedAt: walletConfirmationMissing ? null : creditEvidence?.confirmedAt ?? null,
      }; });
    const cashbackProviderReported = market === "monetix" &&
      transfers.some(transfer => transfer.beneficiary === "cashback" && transfer.status === "review");
    const disbursementStatus = row.paymentStatus === "failed" ? "not_due"
      : cashbackProviderReported ? "review" : record?.status ?? "not_recorded";
    const alert = row.paymentStatus !== "succeeded" ? "Payment not confirmed"
      : cashbackProviderReported
        ? "Provider reports a cashback transfer, but recipient-side wallet confirmation is missing."
        : disbursementStatus !== "paid" ? `Disbursement ${disbursementStatus}` : null;
    return {
      ...reportRow,
      disbursementStatus,
      settlementReference: record?.providerReference ?? null,
      transfers,
      alert,
    };
  });
  const filtered = reconciled.filter(row => {
    if (!filters.status || filters.status === "all") return true;
    if (filters.status === "alerts") return row.paymentStatus !== "succeeded" || row.disbursementStatus !== "paid";
    if (filters.status === "paid") return row.paymentStatus === "succeeded" && row.disbursementStatus === "paid";
    if (filters.status === "failed") return row.paymentStatus === "failed" || row.disbursementStatus === "failed";
    if (filters.status === "review") return row.paymentStatus === "review" || row.disbursementStatus === "review";
    return row.paymentStatus !== "failed" && row.disbursementStatus !== "paid" &&
      row.disbursementStatus !== "review";
  });
  const offset = filters.offset ?? 0, items = filtered.slice(offset, offset + 50);
  return { market, offset, totalCount: filtered.length, hasMore: offset + items.length < filtered.length, items };
}
