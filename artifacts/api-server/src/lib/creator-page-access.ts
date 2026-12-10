import { and, desc, eq, gt } from "drizzle-orm";
import { db, qtoneUtilityOrdersTable } from "@workspace/db";
import { activeMonetixCardPass } from "./monetix-card-passes";
import { hasActiveCreatorPageAccess } from "./creator-page-access-policy";
import { activeQtoneMembershipPass } from "./qtone-member-payments";

export { hasActiveCreatorPageAccess } from "./creator-page-access-policy";

export async function activeCreatorPageAccessExpiresAt(
  userId: string,
  market: "qtone" | "monetix",
): Promise<Date | null> {
  if (market === "monetix") {
    const pass = await activeMonetixCardPass(userId);
    return hasActiveCreatorPageAccess(pass?.accessExpiresAt) ? pass?.accessExpiresAt ?? null : null;
  }

  const [order] = await db.select({
    accessExpiresAt: qtoneUtilityOrdersTable.accessExpiresAt,
  }).from(qtoneUtilityOrdersTable).where(and(
    eq(qtoneUtilityOrdersTable.market, "qtone"),
    eq(qtoneUtilityOrdersTable.userId, userId),
    eq(qtoneUtilityOrdersTable.status, "delivered"),
    eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
    gt(qtoneUtilityOrdersTable.accessExpiresAt, new Date()),
  )).orderBy(desc(qtoneUtilityOrdersTable.accessExpiresAt)).limit(1);

  const membership = await activeQtoneMembershipPass(userId);
  const expiresAt = [order?.accessExpiresAt, membership?.accessExpiresAt]
    .filter((date): date is Date => !!date)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  return hasActiveCreatorPageAccess(expiresAt) ? expiresAt ?? null : null;
}
