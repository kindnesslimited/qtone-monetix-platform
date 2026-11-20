import { randomInt, randomUUID } from "node:crypto";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db, listenerAccessRecoveryChallengesTable } from "@workspace/db";
import {
  getListenerRecoveryCodes,
  hashListenerPayerMsisdn,
  listenerRecoveryOtpHash,
  listenerRecoveryOtpMatches,
} from "./paid-radio";

const RECOVERY_CODE_TTL_MS = 10 * 60 * 1000;
const MAX_RECOVERY_CODE_ATTEMPTS = 5;

export async function createListenerRecoveryChallenge(
  email: string,
  payerMsisdn: string,
): Promise<{ challengeId: string; otpCode: string } | null> {
  const payerHash = hashListenerPayerMsisdn(payerMsisdn);
  if (!payerHash) return null;

  const now = new Date();
  await db.delete(listenerAccessRecoveryChallengesTable)
    .where(lt(listenerAccessRecoveryChallengesTable.expiresAt, now));

  const challengeId = randomUUID();
  const otpCode = randomInt(0, 1_000_000).toString().padStart(6, "0");
  await db.insert(listenerAccessRecoveryChallengesTable).values({
    id: challengeId,
    email,
    payerHash,
    otpHash: listenerRecoveryOtpHash(challengeId, email, otpCode),
    expiresAt: new Date(now.getTime() + RECOVERY_CODE_TTL_MS),
  });
  return { challengeId, otpCode };
}

export async function verifyListenerRecoveryChallenge(
  challengeId: string,
  email: string,
  payerMsisdn: string,
  otpCode: string,
): Promise<{ codes: Awaited<ReturnType<typeof getListenerRecoveryCodes>> } | null> {
  const now = new Date();
  const normalizedEmail = email.trim().toLowerCase();
  const payerHash = hashListenerPayerMsisdn(payerMsisdn);
  if (!payerHash) return null;
  const [challenge] = await db.update(listenerAccessRecoveryChallengesTable)
    .set({ attempts: sql`${listenerAccessRecoveryChallengesTable.attempts} + 1` })
    .where(and(
      eq(listenerAccessRecoveryChallengesTable.id, challengeId),
      eq(listenerAccessRecoveryChallengesTable.email, normalizedEmail),
      eq(listenerAccessRecoveryChallengesTable.payerHash, payerHash),
      isNull(listenerAccessRecoveryChallengesTable.usedAt),
      gt(listenerAccessRecoveryChallengesTable.expiresAt, now),
      lt(listenerAccessRecoveryChallengesTable.attempts, MAX_RECOVERY_CODE_ATTEMPTS),
    ))
    .returning();
  if (!challenge) {
    await db.delete(listenerAccessRecoveryChallengesTable).where(and(
      eq(listenerAccessRecoveryChallengesTable.id, challengeId),
      lt(listenerAccessRecoveryChallengesTable.expiresAt, now),
    ));
    return null;
  }
  if (!listenerRecoveryOtpMatches(
    challenge.otpHash,
    challenge.id,
    challenge.email,
    otpCode,
  )) return null;

  const [consumed] = await db.update(listenerAccessRecoveryChallengesTable)
    .set({ usedAt: now })
    .where(and(
      eq(listenerAccessRecoveryChallengesTable.id, challenge.id),
      eq(listenerAccessRecoveryChallengesTable.email, normalizedEmail),
      eq(listenerAccessRecoveryChallengesTable.payerHash, payerHash),
      isNull(listenerAccessRecoveryChallengesTable.usedAt),
      gt(listenerAccessRecoveryChallengesTable.expiresAt, now),
    ))
    .returning({
      payerHash: listenerAccessRecoveryChallengesTable.payerHash,
    });
  if (!consumed) return null;

  const codes = await getListenerRecoveryCodes(normalizedEmail, consumed.payerHash);
  await db.delete(listenerAccessRecoveryChallengesTable)
    .where(eq(listenerAccessRecoveryChallengesTable.id, challenge.id));
  return { codes };
}
