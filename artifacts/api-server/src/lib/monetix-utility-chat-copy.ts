import { desc, sql } from "drizzle-orm";
import { db, monetixUtilityChatCopyTable } from "@workspace/db";
import {
  applyChannelMessageOverrides,
  currentChannelMessageCopy,
  validateChannelMessageCopy,
  type ChannelMessageOverrides,
} from "./monetix-utility-channel-i18n";

export type MonetixUtilityChatCopySettings = {
  version: number;
  actorId: string | null;
  updatedAt: string | null;
  messages: ReturnType<typeof currentChannelMessageCopy>;
};

async function latestSettings() {
  const [row] = await db.select().from(monetixUtilityChatCopyTable)
    .orderBy(desc(monetixUtilityChatCopyTable.version)).limit(1);
  return row ?? null;
}

export async function refreshMonetixUtilityChatCopy(): Promise<void> {
  const row = await latestSettings();
  applyChannelMessageOverrides(row?.messages ?? {});
}

export async function getMonetixUtilityChatCopy(): Promise<MonetixUtilityChatCopySettings> {
  const row = await latestSettings();
  const overrides = row?.messages ?? {};
  applyChannelMessageOverrides(overrides);
  return {
    version: row?.version ?? 0,
    actorId: row?.actorId ?? null,
    updatedAt: row?.createdAt?.toISOString() ?? null,
    messages: currentChannelMessageCopy(),
  };
}

export async function saveMonetixUtilityChatCopy(input: {
  version: number;
  messages: unknown;
  actorId: string;
}): Promise<MonetixUtilityChatCopySettings> {
  const overrides = validateChannelMessageCopy(input.messages);
  if (!overrides) throw new Error("Check every message and keep its required {placeholders}.");
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('monetix-utility-chat-copy'))`);
    const [latest] = await tx.select().from(monetixUtilityChatCopyTable)
      .orderBy(desc(monetixUtilityChatCopyTable.version)).limit(1);
    if ((latest?.version ?? 0) !== input.version) throw new Error("Messages changed. Refresh and try again.");
    const [saved] = await tx.insert(monetixUtilityChatCopyTable).values({
      messages: overrides as ChannelMessageOverrides,
      actorId: input.actorId,
    }).returning();
    applyChannelMessageOverrides(saved.messages);
    return {
      version: saved.version,
      actorId: saved.actorId,
      updatedAt: saved.createdAt.toISOString(),
      messages: currentChannelMessageCopy(),
    };
  });
}
