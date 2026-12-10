import { db, qtoneCreatorsTable, qtoneCreatorInvitationsTable } from "@workspace/db";
import type { QtoneSocialLinkRecord } from "@workspace/db";
import { eq, inArray, ne, or, sql } from "drizzle-orm";
import { EFM_PUBLIC_STATION, getPublishedStation, publicStationConfig } from "./live-radio";
import type { PlatformMarket } from "./platform-market";

let cached: { ids: string[]; until: number } | undefined;
let pending: Promise<string[]> | undefined;

export const EFM_OFFICIAL_LINKS = [
  { platform: "website" as const, url: "https://efmtz.info" },
  { platform: "youtube" as const, url: "https://www.youtube.com/@efmtanzania" },
  { platform: "facebook" as const, url: "https://www.facebook.com/Efm93.7" },
  { platform: "instagram" as const, url: "https://www.instagram.com/efmtanzania/" },
  { platform: "other" as const, url: "https://efmtz.info/live" },
];

export const BB_KIGALI_OFFICIAL_LINKS: QtoneSocialLinkRecord[] = [
  { platform: "website", url: "https://bbkigali.com" },
  { platform: "youtube", url: "https://www.youtube.com/@bbkigalifm" },
  { platform: "facebook", url: "https://www.facebook.com/bbkigalifm" },
  { platform: "instagram", url: "https://www.instagram.com/bbkigalifm" },
  { platform: "tiktok", url: "https://www.tiktok.com/@bbkigalifm" },
  { platform: "x", url: "https://x.com/bbkigalifm" },
];

/** Add official public links without replacing creator-managed links. */
export function mergeOfficialLinks(
  saved: QtoneSocialLinkRecord[],
  official: readonly QtoneSocialLinkRecord[],
): QtoneSocialLinkRecord[] {
  const key = (link: Pick<QtoneSocialLinkRecord, "platform" | "url">) =>
    `${link.platform}:${link.url.replace(/\/+$/, "")}`;
  const existing = new Set(saved.map(key));
  return [
    ...saved,
    ...official.filter(link => !existing.has(key(link))),
  ];
}

/** Publish the real retained stations without creating passwords or assigning ownership. */
export async function ensureMonetixBroadcasterProfiles(): Promise<string[]> {
  if (cached && cached.until > Date.now()) return cached.ids;
  if (pending) return pending;
  pending = (async () => {
    const bb = publicStationConfig(await getPublishedStation());
    const stations = [
      { ...bb, countryCode: "RW", website: "https://bbkigali.com", aliases: ["bb", "bnb", "bbkigali", "bnbkigali", "bbkigalifm"] },
      { ...EFM_PUBLIC_STATION, countryCode: "TZ", website: "https://efmtz.info", aliases: ["efm", "efmtanzania", "efmtv"] },
    ].filter(station => station.enabled);
    const ids = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('monetix-broadcaster-profiles'))`);
      const result: string[] = [];
      for (const station of stations) {
        const reservedOwner = `monetix:broadcaster:${station.slug}`;
        const matches = await tx.select().from(qtoneCreatorsTable).where(or(
          eq(qtoneCreatorsTable.userId, reservedOwner),
          inArray(sql<string>`regexp_replace(lower(${qtoneCreatorsTable.displayName}), '[^a-z0-9]', '', 'g')`, station.aliases),
          inArray(sql<string>`regexp_replace(lower(${qtoneCreatorsTable.handle}), '[^a-z0-9]', '', 'g')`, station.aliases),
        ));
        const existingProfiles = station.slug === "bb-kigali-fm" ? matches : matches.slice(0, 1);
        if (existingProfiles.length) {
          // Include every existing B&B public profile, without changing owner,
          // status, moderation, or creator-managed channel links.
          for (const existing of existingProfiles) {
            if (station.slug === "bb-kigali-fm") {
              const links = mergeOfficialLinks(existing.socialLinks, BB_KIGALI_OFFICIAL_LINKS);
              if (links.length !== existing.socialLinks.length) await tx.update(qtoneCreatorsTable)
                .set({ socialLinks: links, updatedAt: new Date() }).where(eq(qtoneCreatorsTable.id, existing.id));
            }
            if (station.slug === EFM_PUBLIC_STATION.slug && existing.userId === reservedOwner) {
              const links = [...existing.socialLinks];
              for (const link of EFM_OFFICIAL_LINKS) {
                if (!links.some(saved => saved.platform === link.platform)) links.push(link);
              }
              if (links.length !== existing.socialLinks.length) await tx.update(qtoneCreatorsTable)
                .set({ socialLinks: links, updatedAt: new Date() }).where(eq(qtoneCreatorsTable.id, existing.id));
              const accessEmail = process.env.MONETIX_EFM_ACCESS_EMAIL?.trim().toLowerCase();
              if (accessEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accessEmail)) {
                // First-time, explicit operator setup only. Never reset a claimed invitation.
                await tx.insert(qtoneCreatorInvitationsTable).values({
                  handle: existing.handle, displayName: existing.displayName, bio: existing.bio,
                  countryCode: existing.countryCode, primaryCategory: existing.primaryCategory,
                  socialLinks: links, creatorId: existing.id, contactEmail: accessEmail,
                  createdBy: "operator-approved-efm-setup", status: "unclaimed",
                }).onConflictDoNothing();
              }
            }
            result.push(existing.id);
          }
          continue;
        }
        const [created] = await tx.insert(qtoneCreatorsTable).values({
          userId: reservedOwner, handle: station.slug, displayName: station.stationName,
          countryCode: station.countryCode, primaryCategory: "Radio & TV",
          bio: station.description, avatarUrl: station.logoUrl,
          socialLinks: station.slug === "bb-kigali-fm"
            ? BB_KIGALI_OFFICIAL_LINKS
            : [{ platform: "website", url: station.website }],
          status: "active",
        }).onConflictDoNothing().returning({ id: qtoneCreatorsTable.id });
        if (created) result.push(created.id);
      }
      return result;
    });
    cached = { ids, until: Date.now() + 60_000 };
    return ids;
  })().finally(() => { pending = undefined; });
  return pending;
}

/** The retained B&B broadcaster is an explicit public-listing exception, not a finance transfer. */
export async function publicCreatorMarketFilter(market: PlatformMarket) {
  if (market === "qtone") return eq(qtoneCreatorsTable.countryCode, "RW");
  const ids = await ensureMonetixBroadcasterProfiles();
  return ids.length
    ? or(ne(qtoneCreatorsTable.countryCode, "RW"), inArray(qtoneCreatorsTable.id, ids))!
    : ne(qtoneCreatorsTable.countryCode, "RW");
}
