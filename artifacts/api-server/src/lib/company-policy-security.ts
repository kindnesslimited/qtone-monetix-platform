import { timingSafeEqual } from "node:crypto";

export function policyApprovalDecision(input: {
  status: string; actorId: string; requestActorId: string; attempts: number;
  expiresAt: Date; now: Date; emailHash: string; registeredEmailHash: string;
  expectedCodeHash: string; suppliedCodeHash: string; baseVersion: number; currentVersion: number;
}): "unavailable" | "expired" | "wrong_code" | "stale" | "approved" {
  if (input.status !== "pending" || input.actorId !== input.requestActorId) return "unavailable";
  if (input.expiresAt.getTime() <= input.now.getTime() || input.attempts >= 5 ||
      input.emailHash !== input.registeredEmailHash) return "expired";
  if (!/^[a-f0-9]{64}$/.test(input.expectedCodeHash) || !/^[a-f0-9]{64}$/.test(input.suppliedCodeHash) ||
      !timingSafeEqual(Buffer.from(input.expectedCodeHash, "hex"), Buffer.from(input.suppliedCodeHash, "hex"))) return "wrong_code";
  if (input.baseVersion !== input.currentVersion) return "stale";
  return "approved";
}
