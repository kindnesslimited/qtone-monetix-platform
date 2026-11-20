import { Router, type IRouter, type Request, type RequestHandler } from "express";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import {
  db,
  monetixWhatsAppNumberRequestEventsTable,
  monetixWhatsAppNumberRequestsTable,
  qtoneCreatorsTable,
  type MonetixWhatsAppRequestStatus,
} from "@workspace/db";
import {
  CreateMonetixWhatsAppNumberRequestBody,
  UpdateAdminMonetixWhatsAppNumberRequestBody,
} from "@workspace/api-zod";
import { getQtoneCreatorForUser, getQtoneUserId, isQtoneAdmin } from "../lib/qtone-auth";
import { isCountryInPlatformMarket, resolvePlatformMarket } from "../lib/platform-market";
import {
  canAdminSetMonetixWhatsAppStatus,
  canTransitionMonetixWhatsAppRequest,
  normalizeMonetixWhatsAppPhone,
  protectMonetixWhatsAppPhone,
  revealMonetixWhatsAppPhone,
} from "../lib/monetix-whatsapp-requests";

const router: IRouter = Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const requireMonetixMarket: RequestHandler = (req, res, next) => {
  if (resolvePlatformMarket(req) !== "monetix") {
    res.status(404).json({ error: "Not found." });
    return;
  }
  next();
};

export const requireMonetixCreator: RequestHandler = async (req, res, next) => {
  try {
    const userId = await getQtoneUserId(req);
    if (!userId) {
      res.status(401).json({ error: "Sign in to submit or track a Monetix creator request." });
      return;
    }
    const creator = await getQtoneCreatorForUser(userId);
    if (!creator || creator.status !== "active" || !isCountryInPlatformMarket("monetix", creator.countryCode)) {
      res.status(403).json({ error: "An active Monetix creator profile is required." });
      return;
    }
    res.locals.monetixWhatsAppCreator = creator;
    res.locals.monetixWhatsAppActorId = userId;
    next();
  } catch (error) {
    req.log.error({ err: error }, "Monetix creator authorization failed for WhatsApp request");
    res.status(503).json({ error: "Creator access could not be verified. Please retry." });
  }
};

export const requireMonetixAdmin: RequestHandler = async (req, res, next) => {
  try {
    const userId = await getQtoneUserId(req);
    if (!userId) {
      res.status(401).json({ error: "Sign in to access Monetix administration." });
      return;
    }
    if (!await isQtoneAdmin(req)) {
      res.status(403).json({ error: "Monetix administrator access is required." });
      return;
    }
    res.locals.monetixWhatsAppActorId = userId;
    next();
  } catch (error) {
    req.log.error({ err: error }, "Monetix administrator authorization failed for WhatsApp request");
    res.status(503).json({ error: "Administrator access could not be verified. Please retry." });
  }
};

function actorId(req: Request) {
  return req.res?.locals.monetixWhatsAppActorId as string;
}

function creatorId(req: Request) {
  return req.res?.locals.monetixWhatsAppCreator?.id as string;
}

function creatorRequestResponse(row: typeof monetixWhatsAppNumberRequestsTable.$inferSelect) {
  return {
    id: row.id,
    phoneNumber: revealMonetixWhatsAppPhone(row.phoneCiphertext),
    countryCode: row.countryCode,
    businessDisplayName: row.businessDisplayName,
    businessDescription: row.businessDescription,
    status: row.status,
    statusMessage: row.statusMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}

function adminRequestResponse(
  request: typeof monetixWhatsAppNumberRequestsTable.$inferSelect,
  creator: { id: string; handle: string; displayName: string; countryCode: string },
  events: (typeof monetixWhatsAppNumberRequestEventsTable.$inferSelect)[],
) {
  return {
    ...creatorRequestResponse(request),
    creatorId: creator.id,
    creatorHandle: creator.handle,
    creatorDisplayName: creator.displayName,
    creatorCountryCode: creator.countryCode,
    additionalInfo: request.additionalInfo,
    adminNote: request.adminNote,
    events: events.map(event => ({
      id: event.id,
      actorRole: event.actorRole,
      action: event.action,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      internalNote: event.internalNote,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}

router.get(
  "/qtone/me/monetix-whatsapp-number-requests",
  requireMonetixMarket,
  requireMonetixCreator,
  async (req, res) => {
    try {
      const rows = await db.select().from(monetixWhatsAppNumberRequestsTable)
        .where(eq(monetixWhatsAppNumberRequestsTable.creatorId, creatorId(req)))
        .orderBy(desc(monetixWhatsAppNumberRequestsTable.createdAt))
        .limit(20);
      res.json(rows.map(creatorRequestResponse));
    } catch (error) {
      req.log.error({ err: error }, "Monetix creator WhatsApp requests could not be loaded");
      res.status(503).json({ error: "Your request status could not be loaded. Please retry." });
    }
  },
);

router.post(
  "/qtone/me/monetix-whatsapp-number-requests",
  requireMonetixMarket,
  requireMonetixCreator,
  async (req, res) => {
    const parsed = CreateMonetixWhatsAppNumberRequestBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Check the number and business details, then try again." });
      return;
    }
    let phoneNumber: string;
    try {
      phoneNumber = normalizeMonetixWhatsAppPhone(parsed.data.phoneNumber);
    } catch {
      res.status(400).json({ error: "Enter a valid international phone number, including its country code." });
      return;
    }
    const businessDisplayName = parsed.data.businessDisplayName.trim();
    const businessDescription = parsed.data.businessDescription.trim();
    const additionalInfo = parsed.data.additionalInfo?.trim() || null;
    if (businessDisplayName.length < 2 || businessDescription.length < 10 || (additionalInfo?.length ?? 0) > 1200) {
      res.status(400).json({ error: "Check the business name and description, then try again." });
      return;
    }

    try {
      if (!isCountryInPlatformMarket("monetix", parsed.data.countryCode)) {
        res.status(400).json({ error: "Choose a supported Monetix country outside Rwanda." });
        return;
      }
      const protectedPhone = protectMonetixWhatsAppPhone(phoneNumber);
      const creator = res.locals.monetixWhatsAppCreator;
      const [saved] = await db.transaction(async tx => {
        const [row] = await tx.insert(monetixWhatsAppNumberRequestsTable).values({
          creatorId: creator.id,
          phoneCiphertext: protectedPhone.ciphertext,
          phoneHash: protectedPhone.hash,
          countryCode: parsed.data.countryCode,
          businessDisplayName,
          businessDescription,
          additionalInfo,
          status: "request_submitted",
          statusMessage: "We received your request. Monetix will review it.",
        }).returning();
        await tx.insert(monetixWhatsAppNumberRequestEventsTable).values({
          requestId: row.id,
          actorUserId: actorId(req),
          actorRole: "creator",
          action: "request_submitted",
          fromStatus: null,
          toStatus: row.status,
        });
        return [row];
      });
      res.status(201).json(creatorRequestResponse(saved));
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        res.status(409).json({ error: "This number or creator already has an open request. Check your request list." });
        return;
      }
      req.log.error({ err: error }, "Monetix WhatsApp number request could not be saved");
      res.status(503).json({ error: "Your request could not be saved. Please retry." });
    }
  },
);

router.get(
  "/qtone/admin/monetix-whatsapp-number-requests",
  requireMonetixMarket,
  requireMonetixAdmin,
  async (req, res) => {
    try {
      const rows = await db.select({ request: monetixWhatsAppNumberRequestsTable, creator: qtoneCreatorsTable })
        .from(monetixWhatsAppNumberRequestsTable)
        .innerJoin(qtoneCreatorsTable, eq(monetixWhatsAppNumberRequestsTable.creatorId, qtoneCreatorsTable.id))
        .where(ne(qtoneCreatorsTable.countryCode, "RW"))
        .orderBy(desc(monetixWhatsAppNumberRequestsTable.createdAt))
        .limit(100);
      if (!rows.length) {
        req.log.info({ actorUserId: actorId(req), action: "monetix_whatsapp_request_list_viewed", count: 0 }, "Monetix WhatsApp request list accessed");
        res.json([]);
        return;
      }
      const ids = rows.map(row => row.request.id);
      const events = await db.select().from(monetixWhatsAppNumberRequestEventsTable)
        .where(inArray(monetixWhatsAppNumberRequestEventsTable.requestId, ids))
        .orderBy(asc(monetixWhatsAppNumberRequestEventsTable.createdAt));
      const eventsByRequest = new Map<string, typeof events>();
      for (const event of events) eventsByRequest.set(event.requestId, [...(eventsByRequest.get(event.requestId) ?? []), event]);
      req.log.info({ actorUserId: actorId(req), action: "monetix_whatsapp_request_list_viewed", count: rows.length }, "Monetix WhatsApp request list accessed");
      res.json(rows
        .filter(row => isCountryInPlatformMarket("monetix", row.creator.countryCode))
        .map(row => adminRequestResponse(row.request, row.creator, eventsByRequest.get(row.request.id) ?? [])));
    } catch (error) {
      req.log.error({ err: error }, "Monetix admin WhatsApp requests could not be loaded");
      res.status(503).json({ error: "The request list could not be loaded. Please retry." });
    }
  },
);

router.patch(
  "/qtone/admin/monetix-whatsapp-number-requests/:requestId",
  requireMonetixMarket,
  requireMonetixAdmin,
  async (req, res) => {
    if (typeof req.params.requestId !== "string" || !uuidPattern.test(req.params.requestId)) {
      res.status(400).json({ error: "Invalid request identifier." });
      return;
    }
    const parsed = UpdateAdminMonetixWhatsAppNumberRequestBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Provide a valid review status and internal note." });
      return;
    }
    if (parsed.data.adminNote.trim().length < 4) {
      res.status(400).json({ error: "Add an internal review note of at least 4 characters." });
      return;
    }
    const nextStatus = parsed.data.status as MonetixWhatsAppRequestStatus;
    if (!canAdminSetMonetixWhatsAppStatus(nextStatus)) {
      res.status(400).json({ error: "Only verified Meta confirmation can mark a number active." });
      return;
    }
    if (nextStatus === "rejected" && !parsed.data.statusMessage?.trim()) {
      res.status(400).json({ error: "Add a clear message for the creator when rejecting a request." });
      return;
    }
    try {
      const updatedId = await db.transaction(async tx => {
        const [current] = await tx.select({ request: monetixWhatsAppNumberRequestsTable, creator: qtoneCreatorsTable })
          .from(monetixWhatsAppNumberRequestsTable)
          .innerJoin(qtoneCreatorsTable, eq(monetixWhatsAppNumberRequestsTable.creatorId, qtoneCreatorsTable.id))
          .where(and(
            eq(monetixWhatsAppNumberRequestsTable.id, req.params.requestId as string),
            ne(qtoneCreatorsTable.countryCode, "RW"),
          ))
          .for("update")
          .limit(1);
        if (!current || !isCountryInPlatformMarket("monetix", current.creator.countryCode)) return null;
        if (!canTransitionMonetixWhatsAppRequest(current.request.status, nextStatus)) {
          throw Object.assign(new Error("This status transition is not allowed."), { statusCode: 409 });
        }
        const now = new Date();
        await tx.update(monetixWhatsAppNumberRequestsTable).set({
          status: nextStatus,
          statusMessage: parsed.data.statusMessage?.trim() || (current.request.status === nextStatus ? current.request.statusMessage : null),
          adminNote: parsed.data.adminNote.trim(),
          reviewedBy: actorId(req),
          reviewedAt: now,
          updatedAt: now,
        }).where(eq(monetixWhatsAppNumberRequestsTable.id, current.request.id));
        await tx.insert(monetixWhatsAppNumberRequestEventsTable).values({
          requestId: current.request.id,
          actorUserId: actorId(req),
          actorRole: "admin",
          action: current.request.status === nextStatus ? "review_updated" : "status_changed",
          fromStatus: current.request.status,
          toStatus: nextStatus,
          internalNote: parsed.data.adminNote.trim(),
        });
        return current.request.id;
      });
      if (!updatedId) {
        res.status(404).json({ error: "Monetix request not found." });
        return;
      }
      const [row] = await db.select({ request: monetixWhatsAppNumberRequestsTable, creator: qtoneCreatorsTable })
        .from(monetixWhatsAppNumberRequestsTable)
        .innerJoin(qtoneCreatorsTable, eq(monetixWhatsAppNumberRequestsTable.creatorId, qtoneCreatorsTable.id))
        .where(eq(monetixWhatsAppNumberRequestsTable.id, updatedId))
        .limit(1);
      if (!row || !isCountryInPlatformMarket("monetix", row.creator.countryCode)) {
        res.status(404).json({ error: "Monetix request not found." });
        return;
      }
      const events = await db.select().from(monetixWhatsAppNumberRequestEventsTable)
        .where(eq(monetixWhatsAppNumberRequestEventsTable.requestId, updatedId))
        .orderBy(asc(monetixWhatsAppNumberRequestEventsTable.createdAt));
      res.json(adminRequestResponse(row.request, row.creator, events));
    } catch (error) {
      const status = (error as { statusCode?: number })?.statusCode;
      if (status === 409) {
        res.status(409).json({ error: "That review status is not allowed from the request's current status." });
        return;
      }
      req.log.error({ err: error }, "Monetix WhatsApp request review could not be saved");
      res.status(503).json({ error: "The review could not be saved. Please retry." });
    }
  },
);

export default router;
