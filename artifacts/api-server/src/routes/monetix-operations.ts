import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import { Router, type IRouter, type Request } from "express";
import {
  GetAdminPaymentReportResponse,
  GetAdminSiteContentResponse,
  GetOwnerPaymentReportResponse,
  GetPublicSiteContentResponse,
  ListOwnerApplicationsResponse,
  ReviewOwnerApplicationBody,
  ReviewOwnerApplicationParams,
  ReviewOwnerApplicationResponse,
  SubmitOwnerApplicationBody,
  SubmitOwnerApplicationResponse,
  UpdateSiteContentBody,
  UpdateSiteContentParams,
  UpdateSiteContentResponse,
} from "@workspace/api-zod";
import {
  db,
  listenerPurchasesTable,
  publishedRadioStationsTable,
  radioOwnerApplicationsTable,
} from "@workspace/db";
import { requireAdmin } from "../middlewares/requireAdmin";
import { approvedOwnerApplications } from "../middlewares/requireRadioOwner";
import { notifyMonetixAdmin, notifyRadioOwner } from "../lib/email-notifications";
import { EFM_PUBLIC_STATION } from "../lib/live-radio";
import { PAID_RADIO_PRODUCTS } from "../lib/radio-products";
import { isSiteContentKey, listSiteContent, saveSiteContent } from "../lib/site-content";

const router: IRouter = Router();
const submitBuckets = new Map<string, { count: number; expiresAt: number }>();
const PERIOD_MS = 60 * 60 * 1000;

function allowPublicSubmission(req: Request, scope: string, limit: number): boolean {
  const forwarded = req.get("x-forwarded-for")?.split(",")[0]?.trim();
  const key = `${scope}:${forwarded || req.ip || "unknown"}`;
  const now = Date.now();
  if (submitBuckets.size > 5000) {
    for (const [bucketKey, bucket] of submitBuckets) {
      if (bucket.expiresAt <= now) submitBuckets.delete(bucketKey);
    }
  }
  const existing = submitBuckets.get(key);
  if (!existing || existing.expiresAt <= now) {
    submitBuckets.set(key, { count: 1, expiresAt: now + PERIOD_MS });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

function sameOrigin(req: Request): boolean {
  const origin = req.get("origin");
  if (!origin) return req.get("sec-fetch-site") !== "cross-site";
  try {
    return new URL(origin).host === req.get("host");
  } catch {
    return false;
  }
}

router.post("/radio/owner/applications", async (req, res): Promise<void> => {
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  if (!allowPublicSubmission(req, "owner-application", 12)) {
    res.status(429).json({ error: "Too many requests. Please try again later." });
    return;
  }
  const parsed = SubmitOwnerApplicationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const stationName = parsed.data.stationName.trim();
  const mediaLabel = parsed.data.mediaType === "both"
    ? "radio and TV"
    : parsed.data.mediaType === "tv" ? "TV" : "radio";
  const [duplicate] = await db.select({ id: radioOwnerApplicationsTable.id })
    .from(radioOwnerApplicationsTable)
    .where(and(
      eq(radioOwnerApplicationsTable.email, email),
      eq(radioOwnerApplicationsTable.stationName, stationName),
      inArray(radioOwnerApplicationsTable.status, ["pending", "approved"]),
    ))
    .limit(1);
  if (duplicate) {
    res.status(409).json({ error: "We already have an application for this station and email." });
    return;
  }
  const [application] = await db.insert(radioOwnerApplicationsTable).values({
    contactName: parsed.data.contactName.trim(),
    email,
    phone: parsed.data.phone.trim(),
    stationName,
    mediaType: parsed.data.mediaType,
    country: parsed.data.country.trim(),
    website: parsed.data.website?.trim() || null,
    message: parsed.data.message?.trim() || null,
  }).returning();
  try {
    await notifyMonetixAdmin(
      `New ${mediaLabel} broadcaster request: ${stationName}`,
      [
        `A new ${mediaLabel} broadcaster requested to join Monetix.`,
        `Station: ${stationName}`,
        `Media type: ${mediaLabel}`,
        `Contact: ${application.contactName}`,
        `Email: ${application.email}`,
        `Country: ${application.country}`,
        "Review the application in the Monetix admin workspace.",
      ].join("\n"),
    );
  } catch (error) {
    req.log.error({ err: error }, "Owner application saved, but its email alert failed");
  }
  res.status(201).json(SubmitOwnerApplicationResponse.parse({
    id: application.id,
    status: application.status,
    message: "Your request is saved. Monetix will review it and contact you by email.",
  }));
});

router.get("/radio/admin/owner-applications", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const applications = await db.select().from(radioOwnerApplicationsTable)
    .orderBy(desc(radioOwnerApplicationsTable.createdAt))
    .limit(500);
  res.json(ListOwnerApplicationsResponse.parse(applications));
});

router.patch("/radio/admin/owner-applications/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = ReviewOwnerApplicationParams.safeParse(req.params);
  const parsed = ReviewOwnerApplicationBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Choose a valid application status and station link." });
    return;
  }
  const stationSlug = parsed.data.stationSlug?.trim().toLowerCase() || null;
  if (stationSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(stationSlug)) {
    res.status(400).json({ error: "Station link must be a lowercase station slug." });
    return;
  }
  const [before] = await db.select().from(radioOwnerApplicationsTable)
    .where(eq(radioOwnerApplicationsTable.id, params.data.id))
    .limit(1);
  if (!before) {
    res.status(404).json({ error: "Application not found." });
    return;
  }
  if (parsed.data.status === "approved" && stationSlug) {
    const [alreadyAssigned] = await db.select({ id: radioOwnerApplicationsTable.id })
      .from(radioOwnerApplicationsTable)
      .where(and(
        eq(radioOwnerApplicationsTable.stationSlug, stationSlug),
        eq(radioOwnerApplicationsTable.status, "approved"),
      ))
      .limit(1);
    if (alreadyAssigned && alreadyAssigned.id !== params.data.id) {
      res.status(409).json({ error: "This station is already assigned to another approved owner." });
      return;
    }
  }
  const userId = getAuth(req).userId;
  const [application] = await db.update(radioOwnerApplicationsTable).set({
    status: parsed.data.status,
    stationSlug: stationSlug,
    reviewedBy: userId ?? null,
    reviewedAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(radioOwnerApplicationsTable.id, params.data.id)).returning();
  if (!application) {
    res.status(404).json({ error: "Application not found." });
    return;
  }
  if (before.status !== application.status || before.stationSlug !== application.stationSlug) {
    void notifyRadioOwner(
      application.email,
      application.stationName,
      application.status,
      application.stationSlug,
    ).catch((error) => req.log.error({ err: error }, "Owner application updated, but its email alert failed"));
  }
  res.json(ReviewOwnerApplicationResponse.parse(application));
});

type LedgerRow = {
  id: string;
  stationSlug: string;
  status: "pending" | "succeeded" | "failed";
  amountMinor: number;
  currency: string;
  country: string;
  collectionMethod: string;
  ownerAllocationMinor: number;
  monetixAllocationMinor: number;
  providerFeeMinor: number | null;
  settlementStatus: "pending" | "processing" | "paid" | "failed" | "review";
  createdAt: Date;
};

async function makePaymentReport(stationSlugs?: string[], ownerNames?: Map<string, string>) {
  const whereClause = stationSlugs ? (
    stationSlugs.length ? inArray(listenerPurchasesTable.stationSlug, stationSlugs) : null
  ) : undefined;
  const aggregates = whereClause === null ? [] : await db.select({
    stationSlug: listenerPurchasesTable.stationSlug,
    currency: listenerPurchasesTable.currency,
    succeededCount: sql<number>`count(*) filter (where ${listenerPurchasesTable.status} = 'succeeded')::int`,
    pendingCount: sql<number>`count(*) filter (where ${listenerPurchasesTable.status} = 'pending')::int`,
    failedCount: sql<number>`count(*) filter (where ${listenerPurchasesTable.status} = 'failed')::int`,
    collected: sql<number>`coalesce(sum(${listenerPurchasesTable.amountMinor}) filter (where ${listenerPurchasesTable.status} = 'succeeded'), 0)::int`,
    ownerShare: sql<number>`coalesce(sum(${listenerPurchasesTable.ownerAllocationMinor}) filter (where ${listenerPurchasesTable.status} = 'succeeded'), 0)::int`,
    monetixShare: sql<number>`coalesce(sum(${listenerPurchasesTable.monetixAllocationMinor}) filter (where ${listenerPurchasesTable.status} = 'succeeded'), 0)::int`,
    settlementPaidCount: sql<number>`count(*) filter (where ${listenerPurchasesTable.status} = 'succeeded' and ${listenerPurchasesTable.settlementStatus} = 'paid')::int`,
    settlementPendingCount: sql<number>`count(*) filter (where ${listenerPurchasesTable.status} = 'succeeded' and ${listenerPurchasesTable.settlementStatus} <> 'paid')::int`,
    missingFeeCount: sql<number>`count(*) filter (where ${listenerPurchasesTable.status} = 'succeeded' and ${listenerPurchasesTable.providerFeeMinor} is null)::int`,
  }).from(listenerPurchasesTable)
    .where(whereClause)
    .groupBy(listenerPurchasesTable.stationSlug, listenerPurchasesTable.currency);

  const slugs = stationSlugs ?? [...new Set(aggregates.map((row) => row.stationSlug))];
  const publicStations = await db.select({
    slug: publishedRadioStationsTable.slug,
    stationName: publishedRadioStationsTable.stationName,
  }).from(publishedRadioStationsTable);
  const names = new Map(publicStations.map((station) => [station.slug, station.stationName]));
  names.set(EFM_PUBLIC_STATION.slug, EFM_PUBLIC_STATION.stationName);
  for (const [slug, name] of ownerNames ?? []) names.set(slug, name);

  const aggregateBySlug = new Map(aggregates.map((row) => [`${row.stationSlug}:${row.currency}`, row]));
  const reportStations = slugs.flatMap((slug) => {
    const currencyRows = aggregates.filter((row) => row.stationSlug === slug);
    const defaultCurrency = PAID_RADIO_PRODUCTS[slug as keyof typeof PAID_RADIO_PRODUCTS]?.currency;
    const currencies = currencyRows.length
      ? currencyRows.map((row) => row.currency)
      : defaultCurrency ? [defaultCurrency] : [];
    return currencies.map((currency) => {
      const row = aggregateBySlug.get(`${slug}:${currency}`);
      return {
        stationSlug: slug,
        stationName: names.get(slug) ?? slug.replace(/-/g, " "),
        currency,
        succeededCount: Number(row?.succeededCount ?? 0),
        pendingCount: Number(row?.pendingCount ?? 0),
        failedCount: Number(row?.failedCount ?? 0),
        confirmedCollectedMinor: Number(row?.collected ?? 0),
        ownerAllocationMinor: Number(row?.ownerShare ?? 0),
        monetixAllocationMinor: Number(row?.monetixShare ?? 0),
        settlementPaidCount: Number(row?.settlementPaidCount ?? 0),
        settlementPendingCount: Number(row?.settlementPendingCount ?? 0),
        providerFeesKnown: Number(row?.succeededCount ?? 0) > 0 && Number(row?.missingFeeCount ?? 0) === 0,
      };
    });
  });
  const transactions: LedgerRow[] = whereClause === null ? [] : await db.select({
    id: listenerPurchasesTable.id,
    stationSlug: listenerPurchasesTable.stationSlug,
    status: listenerPurchasesTable.status,
    amountMinor: listenerPurchasesTable.amountMinor,
    currency: listenerPurchasesTable.currency,
    country: listenerPurchasesTable.country,
    collectionMethod: listenerPurchasesTable.collectionMethod,
    ownerAllocationMinor: listenerPurchasesTable.ownerAllocationMinor,
    monetixAllocationMinor: listenerPurchasesTable.monetixAllocationMinor,
    providerFeeMinor: listenerPurchasesTable.providerFeeMinor,
    settlementStatus: listenerPurchasesTable.settlementStatus,
    createdAt: listenerPurchasesTable.createdAt,
  }).from(listenerPurchasesTable)
    .where(whereClause)
    .orderBy(desc(listenerPurchasesTable.createdAt))
    .limit(500);

  const note = [
    "Rollups use confirmed successful collections from the payment ledger; pending and failed attempts are not counted as collected.",
    "Settlement status is shown as recorded by BeSoft. A recorded allocation is not proof that a wallet received funds.",
    "Provider fee is unknown when the payment record does not contain a fee. The transaction list shows the latest 500 rows.",
  ].join(" ");
  return { generatedAt: new Date(), stations: reportStations, transactions, note };
}

router.get("/radio/owner/payment-report", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const { email, applications } = await approvedOwnerApplications(req);
  if (!email) {
    res.status(401).json({ error: "Sign in to view your owner report." });
    return;
  }
  if (!applications.length) {
    res.status(403).json({ error: "An approved radio-owner application is required." });
    return;
  }
  const assigned = applications.filter((application) => application.stationSlug);
  const slugs = [...new Set(assigned.map((application) => application.stationSlug!))];
  const names = new Map(assigned.map((application) => [application.stationSlug!, application.stationName]));
  const report = await makePaymentReport(slugs, names);
  const note = slugs.length
    ? report.note
    : "Your owner account is approved, but Monetix has not linked a live station profile yet. Contact Monetix to finish setup.";
  res.json(GetOwnerPaymentReportResponse.parse({ ...report, note }));
});

router.get("/radio/admin/payment-report", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const stationRows = await db.select({ slug: publishedRadioStationsTable.slug })
    .from(publishedRadioStationsTable);
  const ownerRows = await db.select({ stationSlug: radioOwnerApplicationsTable.stationSlug })
    .from(radioOwnerApplicationsTable);
  const slugs = [...new Set([
    ...stationRows.map((row) => row.slug),
    EFM_PUBLIC_STATION.slug,
    ...ownerRows.flatMap((row) => row.stationSlug ? [row.stationSlug] : []),
  ])];
  const report = await makePaymentReport(slugs);
  res.json(GetAdminPaymentReportResponse.parse(report));
});

router.get("/site/content", async (_req, res): Promise<void> => {
  const content = await listSiteContent();
  res.json(GetPublicSiteContentResponse.parse(content));
});

router.get("/radio/admin/site-content", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const content = await listSiteContent();
  res.json(GetAdminSiteContentResponse.parse(content));
});

function isSafeStationTvUrl(key: string, value: string): boolean {
  const allowedDomain = key === "tv.bbUrl" ? "bbkigali.com"
    : key === "tv.efmUrl" ? "efmtz.info"
      : null;
  if (!allowedDomain) return true;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return url.protocol === "https:"
      && !url.username
      && !url.password
      && (hostname === allowedDomain || hostname.endsWith(`.${allowedDomain}`));
  } catch {
    return false;
  }
}

router.put("/radio/admin/site-content/:key", requireAdmin, async (req, res): Promise<void> => {
  const params = UpdateSiteContentParams.safeParse(req.params);
  const parsed = UpdateSiteContentBody.safeParse(req.body);
  if (!params.success || !parsed.success || !isSiteContentKey(params.data.key)) {
    res.status(400).json({ error: "Choose a website copy field and enter valid text." });
    return;
  }
  if (!isSafeStationTvUrl(params.data.key, parsed.data.value)) {
    res.status(400).json({
      error: "Enter a secure HTTPS live-page URL on the station’s own website.",
    });
    return;
  }
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Sign in to edit website copy." });
    return;
  }
  const saved = await saveSiteContent(params.data.key, parsed.data.value, userId);
  if (!saved) {
    res.status(404).json({ error: "Website copy field not found." });
    return;
  }
  res.json(UpdateSiteContentResponse.parse(saved));
});

export default router;
