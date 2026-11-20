import { and, eq } from "drizzle-orm";
import { db, qtoneAccountRemovalsTable, qtoneCreatorIdentitiesTable } from "@workspace/db";

export async function isQtoneAccountRemoved(userId: string, reader: Pick<typeof db, "select"> = db) {
  const [removed] = await reader.select({ id: qtoneAccountRemovalsTable.userId })
    .from(qtoneAccountRemovalsTable).where(eq(qtoneAccountRemovalsTable.userId, userId)).limit(1);
  return Boolean(removed);
}
export async function hasVerifiedMemberPhone(userId: string, reader: Pick<typeof db, "select"> = db) {
  const [phone] = await reader.select({ id: qtoneCreatorIdentitiesTable.id }).from(qtoneCreatorIdentitiesTable)
    .where(and(eq(qtoneCreatorIdentitiesTable.userId, userId), eq(qtoneCreatorIdentitiesTable.method, "phone"))).limit(1);
  return Boolean(phone);
}
