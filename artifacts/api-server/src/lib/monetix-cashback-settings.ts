import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db, monetixCashbackPoliciesTable as policies, monetixCashbackApprovalsTable as approvals } from "@workspace/db";
import { financeHash } from "./company-policy-service";
import { sendQtoneAdminAnnouncement } from "./email-notifications";

export const CASHBACK_UTILITIES = ["airtime", "ers", "paytv", "rra", "cashinout", "electricity"] as const;
export const DEFAULT_CASHBACK_BPS = 200;
export function validateCashbackRates(rates: Record<string, number>) {
  if (!rates || typeof rates !== "object" || Array.isArray(rates) ||
    Object.keys(rates).length !== CASHBACK_UTILITIES.length ||
    CASHBACK_UTILITIES.some(key => !Number.isInteger(rates[key]) || rates[key] < 0 || rates[key] > 10000) ||
    Object.keys(rates).some(key => !CASHBACK_UTILITIES.includes(key as typeof CASHBACK_UTILITIES[number]))) {
    throw new Error("Set every utility's cashback between 0% and 100%, with at most two decimal places.");
  }
}
export function cashbackUtilityKey(vertical: string) {
  if (["tax", "taxes", "rra"].includes(vertical)) return "rra";
  if (["cash", "cash-in-out", "cashinout", "cash_in_out"].includes(vertical)) return "cashinout";
  return vertical;
}
export async function currentCashbackPolicy() {
  const [row] = await db.select().from(policies).orderBy(desc(policies.version)).limit(1);
  return { version: row?.version ?? 0,
    rates: row?.rates ?? Object.fromEntries(CASHBACK_UTILITIES.map(key => [key, DEFAULT_CASHBACK_BPS])),
    defaultBps: DEFAULT_CASHBACK_BPS,
    mobileMoneyOnly: true as const };
}
export async function cashbackRate(vertical: string) {
  const policy = await currentCashbackPolicy();
  return { bps: policy.rates[cashbackUtilityKey(vertical)] ?? DEFAULT_CASHBACK_BPS, version: policy.version };
}
export async function cashbackSettings() {
  return { ...await currentCashbackPolicy(), history: await db.select().from(policies).orderBy(desc(policies.version)).limit(100) };
}
export async function proposeCashbackRates(input: { rates: Record<string, number>; version: number }, actorId: string, email: string,
  notify = sendQtoneAdminAnnouncement) {
  validateCashbackRates(input.rates);
  const id = randomUUID(), code = String(randomInt(0, 1000000)).padStart(6, "0");
  const expiresAt = new Date(Date.now() + 600000);
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"monetix-cashback-otp:" + actorId}))`);
    const recent = await tx.select().from(approvals).where(and(eq(approvals.actorId, actorId), gt(approvals.createdAt, new Date(Date.now() - 3600000)))).orderBy(desc(approvals.createdAt)).limit(5);
    if (recent.length >= 5 || recent[0] && Date.now() - recent[0].createdAt.getTime() < 60000) throw new Error("Wait one minute between codes; at most five per hour.");
    const [latest] = await tx.select().from(policies).orderBy(desc(policies.version)).limit(1);
    if ((latest?.version ?? 0) !== input.version) throw new Error("Settings changed. Refresh before requesting a code.");
    await tx.update(approvals).set({ status: "superseded" }).where(and(eq(approvals.actorId, actorId), eq(approvals.status, "pending")));
    await tx.insert(approvals).values({
      id, actorId, emailHash: financeHash(email.toLowerCase()), baseVersion: input.version, rates: input.rates,
      codeHash: financeHash(`cashback:${id}:${actorId}:${code}`), status: "sending", expiresAt,
    });
  });
  try {
    await notify(email, "Approve Monetise utility cashback percentages",
      `Your code is ${code}. It expires in 10 minutes and approves only proposal ${id}.\n${JSON.stringify(input.rates)}\nValues are basis points (200 = 2%). Only new Mobile Money orders will use these rates. This does not authorise a payment.`, "monetix");
    await db.update(approvals).set({ status: "pending" }).where(eq(approvals.id, id));
  } catch {
    await db.update(approvals).set({ status: "email_failed" }).where(eq(approvals.id, id));
    throw new Error("Approval email could not be sent. No percentage changed.");
  }
  const [local, domain] = email.split("@");
  return { proposalId: id, expiresAt: expiresAt.toISOString(), maskedEmail: `${local.slice(0, 2)}***@${domain}` };
}
export async function confirmCashbackRates(id: string, code: string, actorId: string, email: string,
  notify = sendQtoneAdminAnnouncement) {
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('monetix-cashback-policy'))`);
    const [proposal] = await tx.select().from(approvals).where(eq(approvals.id, id)).for("update");
    if (!proposal || proposal.actorId !== actorId || proposal.emailHash !== financeHash(email.toLowerCase()) ||
      proposal.status !== "pending" || proposal.attempts >= 5 || proposal.expiresAt <= new Date()) return { error: "Approval is invalid, expired or already used." };
    const supplied = Buffer.from(financeHash(`cashback:${id}:${actorId}:${code}`));
    if (!timingSafeEqual(supplied, Buffer.from(proposal.codeHash))) {
      await tx.update(approvals).set({ attempts: proposal.attempts + 1, ...(proposal.attempts >= 4 ? { status: "locked" } : {}) }).where(eq(approvals.id, id));
      return { error: "Incorrect code. Five attempts lock this approval." };
    }
    const [latest] = await tx.select().from(policies).orderBy(desc(policies.version)).limit(1);
    if ((latest?.version ?? 0) !== proposal.baseVersion) {
      await tx.update(approvals).set({ status: "stale" }).where(eq(approvals.id, id));
      return { error: "Another administrator changed these settings. Request a fresh code." };
    }
    validateCashbackRates(proposal.rates);
    const [saved] = await tx.insert(policies).values({ actorId, rates: proposal.rates }).returning();
    await tx.update(approvals).set({ status: "approved", attempts: proposal.attempts + 1 }).where(eq(approvals.id, id));
    return { version: saved.version };
  });
  if (result.error) throw new Error(result.error);
  try {
    await notify(email, "Monetise cashback settings changed",
      `Your verified changes are active for new orders. Version ${result.version}. Administrator ${actorId}. Time ${new Date().toISOString()}. Review the cashback settings history.`, "monetix");
    await db.update(policies).set({ notificationStatus: "sent" }).where(eq(policies.version, result.version!));
  } catch {
    await db.update(policies).set({ notificationStatus: "failed" }).where(eq(policies.version, result.version!));
  }
  return currentCashbackPolicy();
}
