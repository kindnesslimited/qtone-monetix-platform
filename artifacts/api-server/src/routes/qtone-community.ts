import { getAuth } from "@clerk/express";
import { and, count, desc, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateQtoneAdminEventBody,
  CreateQtoneAdminEventResponse,
  CreateQtoneLiveGameBody,
  CreateQtoneLiveGameResponse,
  CreateQtoneMyEventBody,
  CreateQtoneMyEventResponse,
  GetQtoneCurrentUserResponse,
  GetQtoneLiveGameStatusResponse,
  GetQtoneEventParams,
  GetQtoneEventResponse,
  JoinQtoneEventParams,
  JoinQtoneEventResponse,
  LeaveQtoneEventParams,
  LeaveQtoneEventResponse,
  ListQtoneAdminEventsResponse,
  ListQtoneMyEventsResponse,
  ListQtoneEventsQueryParams,
  ListQtoneEventsResponse,
  RecordQtoneViewBody,
  RecordQtoneViewResponse,
  UpdateQtoneAdminEventBody,
  UpdateQtoneAdminEventParams,
  UpdateQtoneAdminEventResponse,
  UpdateQtoneMyEventBody,
  UpdateQtoneMyEventParams,
  UpdateQtoneMyEventResponse,
  UpdateQtoneMemberCountryBody,
  UpdateQtoneMemberCountryResponse,
} from "@workspace/api-zod";
import {
  db,
  qtoneAdminAuditTable,
  qtoneContentTable,
  qtoneCreatorsTable,
  qtoneEventRsvpsTable,
  qtoneEventsTable,
  qtoneUsersTable,
  qtoneViewEventsTable,
} from "@workspace/db";
import {
  ensureQtoneUser,
  getQtoneCreatorForUser,
  getQtoneCreatorSession,
  getQtoneUserId,
  isQtoneAdmin,
  requireQtoneAdmin,
  requireQtoneAuth,
  requireQtoneCreator,
} from "../lib/qtone-auth";
import { toQtoneCreatorProfile } from "../lib/qtone-mappers";
import { isCountryInPlatformMarket, resolvePlatformMarket } from "../lib/platform-market";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { recordContentClick } from "../lib/qtone-click-rewards";
import {
  createQtoneLiveGameStream,
  getQtoneLiveGameStatus,
  QtoneLiveGameApiError,
} from "../lib/qtone-live-game";

const router: IRouter = Router();

function safeEventUrl(value: string | null | undefined): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function validEventDates(startsAt: Date, endsAt: Date | null): boolean {
  return Number.isFinite(startsAt.getTime()) &&
    (!endsAt || (Number.isFinite(endsAt.getTime()) && endsAt > startsAt));
}

async function eventAttendance(eventIds: string[], userId: string | null) {
  if (!eventIds.length) return { counts: new Map<string, number>(), joined: new Set<string>() };
  const rows = await db.select({
    eventId: qtoneEventRsvpsTable.eventId,
    total: count(),
  })
    .from(qtoneEventRsvpsTable)
    .where(inArray(qtoneEventRsvpsTable.eventId, eventIds))
    .groupBy(qtoneEventRsvpsTable.eventId);
  const counts = new Map(rows.map((row) => [row.eventId, Number(row.total)]));
  if (!userId) return { counts, joined: new Set<string>() };
  const joinedRows = await db.select({ eventId: qtoneEventRsvpsTable.eventId })
    .from(qtoneEventRsvpsTable)
    .where(and(
      eq(qtoneEventRsvpsTable.userId, userId),
      inArray(qtoneEventRsvpsTable.eventId, eventIds),
    ));
  return { counts, joined: new Set(joinedRows.map((row) => row.eventId)) };
}

function serializeEvent(
  event: typeof qtoneEventsTable.$inferSelect,
  attendance: { counts: Map<string, number>; joined: Set<string> },
  organizer?: Pick<typeof qtoneCreatorsTable.$inferSelect, "displayName" | "handle" | "primaryCategory">,
  memberViews = 0,
) {
  return {
    ...event,
    attendeeCount: attendance.counts.get(event.id) ?? 0,
    attending: attendance.joined.has(event.id),
    organizerName: organizer?.displayName ?? null,
    organizerHandle: organizer?.handle ?? null,
    organizerCategory: organizer?.primaryCategory ?? null,
    memberViews,
  };
}

async function eventOrganizerMap(events: Array<typeof qtoneEventsTable.$inferSelect>) {
  const ownerIds = [...new Set(events.flatMap((event) => event.ownerUserId ? [event.ownerUserId] : []))];
  if (!ownerIds.length) return new Map<string, Pick<
    typeof qtoneCreatorsTable.$inferSelect,
    "displayName" | "handle" | "primaryCategory"
  >>();
  const rows = await db.select({
    userId: qtoneCreatorsTable.userId,
    displayName: qtoneCreatorsTable.displayName,
    handle: qtoneCreatorsTable.handle,
    primaryCategory: qtoneCreatorsTable.primaryCategory,
  })
    .from(qtoneCreatorsTable)
    .where(and(inArray(qtoneCreatorsTable.userId, ownerIds), eq(qtoneCreatorsTable.status, "active")));
  return new Map(rows.map((row) => [row.userId, {
    displayName: row.displayName,
    handle: row.handle,
    primaryCategory: row.primaryCategory,
  }]));
}

async function eventMemberViewCounts(eventIds: string[]) {
  if (!eventIds.length) return new Map<string, number>();
  const rows = await db.select({
    eventId: qtoneViewEventsTable.targetId,
    total: count(),
  })
    .from(qtoneViewEventsTable)
    .where(and(
      eq(qtoneViewEventsTable.targetType, "event"),
      inArray(qtoneViewEventsTable.targetId, eventIds),
    ))
    .groupBy(qtoneViewEventsTable.targetId);
  return new Map(rows.map((row) => [row.eventId, Number(row.total)]));
}

async function serializeEvents(events: Array<typeof qtoneEventsTable.$inferSelect>, userId: string | null) {
  const [attendance, organizers, views] = await Promise.all([
    eventAttendance(events.map((event) => event.id), userId),
    eventOrganizerMap(events),
    eventMemberViewCounts(events.map((event) => event.id)),
  ]);
  return events.map((event) => serializeEvent(
    event,
    attendance,
    event.ownerUserId ? organizers.get(event.ownerUserId) : undefined,
    views.get(event.id) ?? 0,
  ));
}

router.post("/qtone/views", requireQtoneAuth, async (req, res): Promise<void> => {
  const parsed = RecordQtoneViewBody.safeParse(req.body);
  const userId = await getQtoneUserId(req);
  if (!parsed.success || !userId) {
    res.status(parsed.success ? 401 : 400).json({ error: "A valid member account and view record are required." });
    return;
  }

  try {
    await ensureQtoneUser(userId);
    const target = parsed.data;
    if (await isQtoneAdmin(req) || /bot|crawler|spider|headless|curl|wget/i.test(req.get("user-agent") ?? "")) {
      res.json({ counted: false, views: 0, qualifiedViews: 0 });
      return;
    }
    if (target.targetType !== "event" &&
        !await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req))) {
      res.status(403).json({
        error: resolvePlatformMarket(req) === "qtone"
          ? "Buy and receive any QTONE utility to earn qualified creator-page visits for 30 days."
          : "Pay for Monetix 30-day access to earn qualified creator-page visits.",
      });
      return;
    }
    if (target.targetType === "event") {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(target.targetId)) {
        res.status(404).json({ error: "Event not found." });
        return;
      }
      const now = new Date();
      const [row] = await db.select({
        event: qtoneEventsTable,
        organizer: qtoneCreatorsTable,
      })
        .from(qtoneEventsTable)
        .innerJoin(qtoneCreatorsTable, eq(qtoneEventsTable.ownerUserId, qtoneCreatorsTable.userId))
        .where(and(
          eq(qtoneEventsTable.id, target.targetId),
          eq(qtoneEventsTable.status, "published"),
          eq(qtoneCreatorsTable.status, "active"),
          or(gte(qtoneEventsTable.startsAt, now), gte(qtoneEventsTable.endsAt, now)),
        ))
        .limit(1);
      if (!row) {
        res.status(404).json({ error: "This event is not open for member views." });
        return;
      }
      if (row.organizer.userId === userId) {
        res.json({ counted: false, views: 0, qualifiedViews: 0 });
        return;
      }
      const [inserted] = await db.insert(qtoneViewEventsTable).values({
        viewId: target.viewId,
        targetType: "event",
        targetId: row.event.id,
        creatorId: row.organizer.id,
        rewardQualified: false,
        contentId: null,
        viewerUserId: userId,
      }).onConflictDoNothing({ target: qtoneViewEventsTable.viewId }).returning({ id: qtoneViewEventsTable.id });
      const [latest] = await db.select({ total: count() })
        .from(qtoneViewEventsTable)
        .where(and(
          eq(qtoneViewEventsTable.targetType, "event"),
          eq(qtoneViewEventsTable.targetId, row.event.id),
        ));
      res.setHeader("Cache-Control", "private, no-store");
      res.json(RecordQtoneViewResponse.parse({
        counted: Boolean(inserted),
        views: Number(latest?.total ?? 0),
        qualifiedViews: 0,
      }));
      return;
    }
    if (target.targetType === "creator" || target.targetType === "channel") {
      const [handle, channel] = target.targetId.toLowerCase().split(":");
      if (target.targetType === "channel" && (!channel || !/^[a-z_]+$/.test(channel) || target.targetId.split(":").length !== 2)) {
        res.status(400).json({ error: "A valid creator channel is required." });
        return;
      }
      const [creator] = await db.select().from(qtoneCreatorsTable)
        .where(and(
          eq(qtoneCreatorsTable.handle, handle),
          eq(qtoneCreatorsTable.status, "active"),
        ))
        .limit(1);
      if (!creator) {
        res.status(404).json({ error: "Creator profile not found." });
        return;
      }
      if (target.targetType === "channel" && !creator.socialLinks.some(link => link.platform === channel && link.url)) {
        res.status(404).json({ error: "This channel is not listed on the creator profile." });
        return;
      }
      const storedTarget = target.targetType === "channel" ? `${creator.id}:${channel}` : creator.id;
      if (creator.userId === userId) {
        res.json({ counted: false, views: creator.profileViews, qualifiedViews: 0 });
        return;
      }
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-view-30d:${userId}:${storedTarget}`}))`);
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const [recentView] = await tx.select({ id: qtoneViewEventsTable.id })
          .from(qtoneViewEventsTable)
          .where(and(
            eq(qtoneViewEventsTable.targetType, target.targetType),
            eq(qtoneViewEventsTable.targetId, storedTarget),
            eq(qtoneViewEventsTable.viewerUserId, userId),
            gte(qtoneViewEventsTable.createdAt, thirtyDaysAgo),
          ))
          .limit(1);
        if (recentView) {
          const [latest] = await tx.select({ views: qtoneCreatorsTable.profileViews })
            .from(qtoneCreatorsTable)
            .where(eq(qtoneCreatorsTable.id, creator.id))
            .limit(1);
          return { counted: false, views: latest?.views ?? creator.profileViews, qualifiedViews: 0 };
        }
        const [inserted] = await tx.insert(qtoneViewEventsTable).values({
          viewId: target.viewId,
          targetType: target.targetType,
          targetId: storedTarget,
          creatorId: creator.id,
          rewardQualified: true,
          contentId: null,
          viewerUserId: userId,
        }).onConflictDoNothing({ target: qtoneViewEventsTable.viewId }).returning({ id: qtoneViewEventsTable.id });
        if (inserted && target.targetType === "creator") {
          await tx.update(qtoneCreatorsTable)
            .set({ profileViews: sql`${qtoneCreatorsTable.profileViews} + 1` })
            .where(eq(qtoneCreatorsTable.id, creator.id));
        }
        const [latest] = await tx.select({ views: qtoneCreatorsTable.profileViews })
          .from(qtoneCreatorsTable)
          .where(eq(qtoneCreatorsTable.id, creator.id))
          .limit(1);
        return { counted: Boolean(inserted), views: latest?.views ?? 0, qualifiedViews: inserted ? 1 : 0 };
      });
      res.setHeader("Cache-Control", "private, no-store");
      res.json(RecordQtoneViewResponse.parse(result));
      return;
    }

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(target.targetId)) {
      res.status(404).json({ error: "Content not found." });
      return;
    }
    const [content] = await db.select({
      content: qtoneContentTable,
      creator: qtoneCreatorsTable,
    })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .where(and(
        eq(qtoneContentTable.id, target.targetId),
        eq(qtoneContentTable.status, "published"),
        eq(qtoneCreatorsTable.status, "active"),
      ))
      .limit(1);
    if (!content) {
      res.status(404).json({ error: "Content not found." });
      return;
    }
    if (content.creator.userId === userId) {
      res.json({ counted: false, views: content.content.views, qualifiedViews: 0 });
      return;
    }
    const result = await db.transaction(tx => recordContentClick(tx, {
      userId, contentId: content.content.id, creatorId: content.creator.id, viewId: target.viewId,
    }));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(RecordQtoneViewResponse.parse(result));
  } catch (error) {
    req.log.error({ err: error }, "Unable to record QTONE member view");
    res.status(503).json({ error: "This member view could not be recorded. Please retry." });
  }
});

router.patch("/qtone/me/country", requireQtoneAuth, async (req, res): Promise<void> => {
  const parsed = UpdateQtoneMemberCountryBody.safeParse(req.body);
  const userId = await getQtoneUserId(req);
  if (!parsed.success || !userId) {
    res.status(parsed.success ? 401 : 400).json({ error: "Choose a valid country for your account." });
    return;
  }
  const countryCode = parsed.data.countryCode.toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    res.status(400).json({ error: "Country must use a two-letter code." });
    return;
  }
  if (!isCountryInPlatformMarket(resolvePlatformMarket(req), countryCode)) {
    res.status(400).json({
      error: resolvePlatformMarket(req) === "qtone"
        ? "QTONE member accounts are for Rwanda. Use Monetix for other countries."
        : "Monetix serves countries outside Rwanda. Use QTONE for Rwanda.",
    });
    return;
  }
  try {
    await ensureQtoneUser(userId);
    await db.update(qtoneUsersTable)
      .set({ countryCode })
      .where(eq(qtoneUsersTable.clerkUserId, userId));
    const creator = await getQtoneCreatorForUser(userId);
    const admin = await isQtoneAdmin(req);
    const emailSession = await getQtoneCreatorSession(req);
    const [member] = await db.select({ countryCode: qtoneUsersTable.countryCode })
      .from(qtoneUsersTable)
      .where(eq(qtoneUsersTable.clerkUserId, userId))
      .limit(1);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(UpdateQtoneMemberCountryResponse.parse({
      signedIn: true,
      memberId: userId,
      role: admin ? "admin" : creator ? "creator" : "viewer",
      creatorProfile: creator ? await toQtoneCreatorProfile(creator) : null,
      countryCode: member?.countryCode ?? null,
      supportsAccountSwitching: emailSession?.userId === userId,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save QTONE member country");
    res.status(503).json({ error: "Your country could not be saved. Please retry." });
  }
});

router.get("/qtone/me/events", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Sign in to view your events." });
    return;
  }
  try {
    const ownedEvents = await db.select().from(qtoneEventsTable)
      .where(eq(qtoneEventsTable.ownerUserId, userId))
      .orderBy(desc(qtoneEventsTable.startsAt))
      .limit(100);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneMyEventsResponse.parse(await serializeEvents(ownedEvents, userId)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to list creator-owned QTONE events");
    res.status(503).json({ error: "Your event listings could not be loaded." });
  }
});

router.post("/qtone/me/events", requireQtoneCreator, async (req, res): Promise<void> => {
  const body = CreateQtoneMyEventBody.safeParse(req.body);
  const userId = await getQtoneUserId(req);
  if (!body.success || !userId) {
    res.status(body.success ? 401 : 400).json({ error: "Check the event details and sign-in." });
    return;
  }
  const data = body.data;
  if (!/^[A-Z]{2}$/i.test(data.countryCode) ||
      !isCountryInPlatformMarket(resolvePlatformMarket(req), data.countryCode) ||
      !safeEventUrl(data.eventUrl) ||
      !validEventDates(data.startsAt, data.endsAt)) {
    res.status(400).json({ error: "Use a country served by this platform, a valid ticket link, and a valid event date range." });
    return;
  }
  try {
    const [created] = await db.insert(qtoneEventsTable).values({
      ...data,
      countryCode: data.countryCode.toUpperCase(),
      status: "draft",
      ownerUserId: userId,
      createdBy: userId,
      updatedBy: userId,
    }).returning();
    const serialized = await serializeEvents([created], userId);
    res.status(201).json(CreateQtoneMyEventResponse.parse(serialized[0]));
  } catch (error) {
    req.log.error({ err: error }, "Unable to submit creator event to QTONE");
    res.status(503).json({ error: "Your event could not be submitted. Please retry." });
  }
});

router.patch("/qtone/me/events/:eventId", requireQtoneCreator, async (req, res): Promise<void> => {
  const path = UpdateQtoneMyEventParams.safeParse(req.params);
  const body = UpdateQtoneMyEventBody.safeParse(req.body);
  const userId = await getQtoneUserId(req);
  if (!path.success || !body.success || !userId) {
    res.status(!userId ? 401 : 400).json({ error: "Check the event changes and sign-in." });
    return;
  }
  if (Object.keys(body.data).length === 0) {
    res.status(400).json({ error: "Add at least one event change." });
    return;
  }
  try {
    const [existing] = await db.select().from(qtoneEventsTable)
      .where(and(
        eq(qtoneEventsTable.id, path.data.eventId),
        eq(qtoneEventsTable.ownerUserId, userId),
      ))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Event draft not found." });
      return;
    }
    if (existing.status !== "draft") {
      res.status(409).json({ error: "Only event drafts can be changed by the creator. Ask QTONE to edit a published event." });
      return;
    }
    const update = body.data;
    const countryCode = update.countryCode?.toUpperCase() ?? existing.countryCode;
    const startsAt = update.startsAt ?? existing.startsAt;
    const endsAt = update.endsAt === undefined ? existing.endsAt : update.endsAt;
    const eventUrl = update.eventUrl === undefined ? existing.eventUrl : update.eventUrl;
    if (!/^[A-Z]{2}$/.test(countryCode) ||
        !isCountryInPlatformMarket(resolvePlatformMarket(req), countryCode) ||
        !safeEventUrl(eventUrl) ||
        !validEventDates(startsAt, endsAt)) {
      res.status(400).json({ error: "Use a valid country code, ticket link, and event date range." });
      return;
    }
    const [updated] = await db.update(qtoneEventsTable)
      .set({
        ...update,
        countryCode,
        eventUrl,
        startsAt,
        endsAt,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(qtoneEventsTable.id, existing.id))
      .returning();
    const serialized = await serializeEvents([updated], userId);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(UpdateQtoneMyEventResponse.parse(serialized[0]));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update creator-owned QTONE event");
    res.status(503).json({ error: "Your event could not be updated. Please retry." });
  }
});

router.get("/qtone/events", async (req, res): Promise<void> => {
  const parsed = ListQtoneEventsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a valid country filter." });
    return;
  }
  try {
    const userId = await getQtoneUserId(req);
    let countryCode = parsed.data.countryCode?.toUpperCase();
    if (!countryCode && userId) {
      const [member] = await db.select({ countryCode: qtoneUsersTable.countryCode })
        .from(qtoneUsersTable)
        .where(eq(qtoneUsersTable.clerkUserId, userId))
        .limit(1);
      countryCode = member?.countryCode ?? undefined;
    }
    const now = new Date();
    const filters = [
      eq(qtoneEventsTable.status, "published"),
      or(gte(qtoneEventsTable.startsAt, now), gte(qtoneEventsTable.endsAt, now))!,
      resolvePlatformMarket(req) === "qtone"
        ? eq(qtoneEventsTable.countryCode, "RW")
        : ne(qtoneEventsTable.countryCode, "RW"),
    ];
    if (countryCode) filters.push(eq(qtoneEventsTable.countryCode, countryCode));
    const events = await db.select().from(qtoneEventsTable)
      .where(and(...filters))
      .orderBy(qtoneEventsTable.startsAt)
      .limit(100);
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.json(ListQtoneEventsResponse.parse(await serializeEvents(events, userId ?? null)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to list QTONE events");
    res.status(503).json({ error: "Events could not be loaded. Please retry." });
  }
});

router.get("/qtone/events/:eventId", async (req, res): Promise<void> => {
  const path = GetQtoneEventParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: "Choose a valid event." });
    return;
  }
  try {
    const now = new Date();
    const [event] = await db.select().from(qtoneEventsTable)
      .where(and(
        eq(qtoneEventsTable.id, path.data.eventId),
        eq(qtoneEventsTable.status, "published"),
        or(gte(qtoneEventsTable.startsAt, now), gte(qtoneEventsTable.endsAt, now)),
        resolvePlatformMarket(req) === "qtone"
          ? eq(qtoneEventsTable.countryCode, "RW")
          : ne(qtoneEventsTable.countryCode, "RW"),
      ))
      .limit(1);
    if (!event) {
      res.status(404).json({ error: "Event not available." });
      return;
    }
    const payload = await serializeEvents([event], await getQtoneUserId(req) ?? null);
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.json(GetQtoneEventResponse.parse(payload[0]));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE event");
    res.status(503).json({ error: "Event details could not be loaded." });
  }
});

router.put("/qtone/events/:eventId/rsvp", requireQtoneAuth, async (req, res): Promise<void> => {
  const path = JoinQtoneEventParams.safeParse(req.params);
  const userId = await getQtoneUserId(req);
  if (!path.success || !userId) {
    res.status(path.success ? 401 : 400).json({ error: "Sign in to join this event." });
    return;
  }
  try {
    const now = new Date();
    const [event] = await db.select({ id: qtoneEventsTable.id })
      .from(qtoneEventsTable)
      .where(and(
        eq(qtoneEventsTable.id, path.data.eventId),
        eq(qtoneEventsTable.status, "published"),
        or(gte(qtoneEventsTable.startsAt, now), gte(qtoneEventsTable.endsAt, now)),
      ))
      .limit(1);
    if (!event) {
      res.status(404).json({ error: "This event is no longer open for RSVPs." });
      return;
    }
    await ensureQtoneUser(userId);
    await db.insert(qtoneEventRsvpsTable)
      .values({ eventId: event.id, userId })
      .onConflictDoNothing({
        target: [qtoneEventRsvpsTable.eventId, qtoneEventRsvpsTable.userId],
      });
    const [attendees] = await db.select({ total: count() })
      .from(qtoneEventRsvpsTable)
      .where(eq(qtoneEventRsvpsTable.eventId, event.id));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(JoinQtoneEventResponse.parse({
      eventId: event.id,
      joined: true,
      attendeeCount: Number(attendees?.total ?? 0),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to join QTONE event");
    res.status(503).json({ error: "Your event RSVP could not be saved. Please retry." });
  }
});

router.delete("/qtone/events/:eventId/rsvp", requireQtoneAuth, async (req, res): Promise<void> => {
  const path = LeaveQtoneEventParams.safeParse(req.params);
  const userId = await getQtoneUserId(req);
  if (!path.success || !userId) {
    res.status(path.success ? 401 : 400).json({ error: "Sign in to update your RSVP." });
    return;
  }
  try {
    await db.delete(qtoneEventRsvpsTable)
      .where(and(
        eq(qtoneEventRsvpsTable.eventId, path.data.eventId),
        eq(qtoneEventRsvpsTable.userId, userId),
      ));
    const [attendees] = await db.select({ total: count() })
      .from(qtoneEventRsvpsTable)
      .where(eq(qtoneEventRsvpsTable.eventId, path.data.eventId));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(LeaveQtoneEventResponse.parse({
      eventId: path.data.eventId,
      joined: false,
      attendeeCount: Number(attendees?.total ?? 0),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to leave QTONE event");
    res.status(503).json({ error: "Your RSVP could not be updated. Please retry." });
  }
});

router.get("/qtone/admin/events", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const events = await db.select().from(qtoneEventsTable)
      .orderBy(desc(qtoneEventsTable.startsAt))
      .limit(500);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneAdminEventsResponse.parse(await serializeEvents(events, null)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE events for administration");
    res.status(503).json({ error: "Event administration could not be loaded." });
  }
});

router.get("/qtone/admin/live-games/status", requireQtoneAdmin, async (req, res): Promise<void> => {
  const status = await getQtoneLiveGameStatus();
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetQtoneLiveGameStatusResponse.parse(status));
});

router.post("/qtone/admin/live-games", requireQtoneAdmin, async (req, res): Promise<void> => {
  const body = CreateQtoneLiveGameBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Enter a valid title for the live game." });
    return;
  }
  try {
    const stream = await createQtoneLiveGameStream(body.data);
    res.setHeader("Cache-Control", "private, no-store");
    res.status(201).json(CreateQtoneLiveGameResponse.parse(stream));
  } catch (error) {
    req.log.warn({ err: error }, "Unable to create QTONE Live Game stream");
    res.status(502).json({
      error: error instanceof QtoneLiveGameApiError
        ? error.message
        : "The live-game stream could not be created.",
    });
  }
});

router.post("/qtone/admin/events", requireQtoneAdmin, async (req, res): Promise<void> => {
  const body = CreateQtoneAdminEventBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Check the required event details." });
    return;
  }
  const data = body.data;
  if (!/^[A-Z]{2}$/i.test(data.countryCode) ||
      !safeEventUrl(data.eventUrl) ||
      !validEventDates(data.startsAt, data.endsAt)) {
    res.status(400).json({ error: "Use a valid country code, event link, and date range." });
    return;
  }
  let ownerUserId: string | null = null;
  if (data.organizerHandle?.trim()) {
    const [organizer] = await db.select({ userId: qtoneCreatorsTable.userId }).from(qtoneCreatorsTable)
      .where(and(
        eq(qtoneCreatorsTable.handle, data.organizerHandle.trim().replace(/^@/, '').toLowerCase()),
        eq(qtoneCreatorsTable.status, "active"),
      ))
      .limit(1);
    if (!organizer) {
      res.status(400).json({ error: "Choose an active QTONE creator as the event organizer." });
      return;
    }
    ownerUserId = organizer.userId;
  }
  const { organizerHandle: _organizerHandle, ...eventData } = data;
  const actorId = getAuth(req).userId ?? "qtone-admin";
  try {
    const [created] = await db.transaction(async (tx) => {
      const [row] = await tx.insert(qtoneEventsTable).values({
        ...eventData,
        countryCode: data.countryCode.toUpperCase(),
        ownerUserId,
        createdBy: actorId,
        updatedBy: actorId,
      }).returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "create_event",
        entityType: "event",
        entityId: row.id,
        afterState: row,
      });
      return [row];
    });
    const serialized = await serializeEvents([created], null);
    res.status(201).json(CreateQtoneAdminEventResponse.parse(serialized[0]));
  } catch (error) {
    req.log.error({ err: error }, "Unable to create QTONE event");
    res.status(503).json({ error: "Event could not be created. Please retry." });
  }
});

router.patch("/qtone/admin/events/:eventId", requireQtoneAdmin, async (req, res): Promise<void> => {
  const path = UpdateQtoneAdminEventParams.safeParse(req.params);
  const body = UpdateQtoneAdminEventBody.safeParse(req.body);
  if (!path.success || !body.success) {
    res.status(400).json({ error: "Check the event changes." });
    return;
  }
  const actorId = getAuth(req).userId ?? "qtone-admin";
  try {
    const [existing] = await db.select().from(qtoneEventsTable)
      .where(eq(qtoneEventsTable.id, path.data.eventId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Event not found." });
      return;
    }
    const update = body.data;
    const countryCode = update.countryCode?.toUpperCase() ?? existing.countryCode;
    const startsAt = update.startsAt ?? existing.startsAt;
    const endsAt = update.endsAt === undefined ? existing.endsAt : update.endsAt;
    const eventUrl = update.eventUrl === undefined ? existing.eventUrl : update.eventUrl;
    let ownerUserId = existing.ownerUserId;
    if (update.organizerHandle !== undefined) {
      if (!update.organizerHandle?.trim()) {
        ownerUserId = null;
      } else {
        const [organizer] = await db.select({ userId: qtoneCreatorsTable.userId }).from(qtoneCreatorsTable)
          .where(and(
            eq(qtoneCreatorsTable.handle, update.organizerHandle.trim().replace(/^@/, '').toLowerCase()),
            eq(qtoneCreatorsTable.status, "active"),
          ))
          .limit(1);
        if (!organizer) {
          res.status(400).json({ error: "Choose an active QTONE creator as the event organizer." });
          return;
        }
        ownerUserId = organizer.userId;
      }
    }
    if (!/^[A-Z]{2}$/.test(countryCode) ||
        !safeEventUrl(eventUrl) ||
        !validEventDates(startsAt, endsAt)) {
      res.status(400).json({ error: "Use a valid country code, event link, and date range." });
      return;
    }
    const { organizerHandle: _organizerHandle, ...eventFields } = update;
    const [updated] = await db.transaction(async (tx) => {
      const [row] = await tx.update(qtoneEventsTable)
        .set({
          ...eventFields,
          countryCode,
          eventUrl,
          ownerUserId,
          startsAt,
          endsAt,
          updatedBy: actorId,
          updatedAt: new Date(),
        })
        .where(eq(qtoneEventsTable.id, existing.id))
        .returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "update_event",
        entityType: "event",
        entityId: existing.id,
        beforeState: existing,
        afterState: row,
      });
      return [row];
    });
    const serialized = await serializeEvents([updated], null);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(UpdateQtoneAdminEventResponse.parse(serialized[0]));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update QTONE event");
    res.status(503).json({ error: "Event could not be updated. Please retry." });
  }
});

export default router;
