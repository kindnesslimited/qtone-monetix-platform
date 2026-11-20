import { getAuth } from "@clerk/express";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { sourceExchangeReservations } from "../lib/fund-exchange";
import {
  CalculateQtoneRewardPeriodBody,
  CalculateQtoneRewardPeriodResponse,
  CloseQtoneRewardPeriodBody,
  CloseQtoneRewardPeriodParams,
  CloseQtoneRewardPeriodResponse,
  CreateQtoneEligibleSaleBody,
  CreateQtoneEligibleSaleResponse,
  GetQtoneRewardPeriodReportParams,
  GetQtoneRewardPeriodReportResponse,
  GetQtonePlatformRulesResponse,
  HeartbeatQtonePlaybackBody,
  HeartbeatQtonePlaybackResponse,
  ListQtoneAdminAuditQueryParams,
  ListQtoneAdminAuditResponse,
  ListQtoneEligibleSalesResponse,
  ListQtoneRewardPeriodsResponse,
  ListQtoneRewardRulesResponse,
  SaveQtoneRewardRulesBody,
  SaveQtoneRewardRulesResponse,
  StartQtonePlaybackBody,
  StartQtonePlaybackResponse,
  UpdateQtoneCreatorRewardBody,
  UpdateQtoneCreatorRewardParams,
  UpdateQtoneCreatorRewardResponse,
  UpdateQtoneEligibleSaleBody,
  UpdateQtoneEligibleSaleParams,
  UpdateQtoneEligibleSaleResponse,
  UpdateQtonePlatformRulesBody,
  UpdateQtonePlatformRulesResponse,
} from "@workspace/api-zod";
import {
  db,
  companyUtilityLedgerTable,
  qtoneAdminAuditTable,
  qtoneCreatorCashoutAllocationsTable,
  qtoneCreatorCashoutRequestsTable,
  qtoneContentTable,
  qtoneCreatorPeriodRewardsTable,
  qtoneCreatorsTable,
  qtoneEligibleSalesTable,
  qtonePlatformRulesTable,
  qtonePlaybackSessionsTable,
  qtoneRewardPeriodsTable,
  qtoneRewardRulesTable,
  qtoneUsersTable,
  qtoneViewEventsTable,
} from "@workspace/db";
import { allocateCreatorPool } from "../lib/qtone-reward-allocation";
import { MONEY_SCALE } from "../lib/company-policy-model";
import { creatorFundCommittedRwf, creatorFundReceivedRwf, remainingFund } from "../lib/qtone-creator-fund";
import { QTONE_SUBSCRIPTION_SUPPLIER, subscriptionFundShare } from "../lib/qtone-subscription-fund-policy";
import { ensureQtoneUser, getQtoneUserId, isQtoneAdmin, requireQtoneAdmin, requireQtoneAuth } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { CLICK_REWARD_POLICY, recordContentClick } from "../lib/qtone-click-rewards";

const router: IRouter = Router();
const DEFAULT_PLATFORM_RULES = {
  ...CLICK_REWARD_POLICY,
  excludeKnownBots: true,
  undistributedPolicy: "hold_for_review" as const,
};

function getActor(req: Parameters<typeof getAuth>[0]) {
  return getAuth(req).userId ?? "unknown";
}

function publicPlaybackSession(row: typeof qtonePlaybackSessionsTable.$inferSelect, minimumWatchSeconds: number) {
  return {
    viewId: row.viewId,
    contentId: row.contentId,
    playbackSeconds: row.playbackSeconds,
    qualificationStatus: row.qualificationStatus,
    qualified: row.qualificationStatus === "qualified",
    minimumWatchSeconds,
  };
}

async function getPlatformRules() {
  const [stored] = await db.select().from(qtonePlatformRulesTable)
    .where(eq(qtonePlatformRulesTable.id, "global")).limit(1);
  return { ...(stored ?? {
    ...DEFAULT_PLATFORM_RULES,
    id: "global",
    updatedBy: null,
    updatedAt: new Date(0),
  }), ...CLICK_REWARD_POLICY };
}

router.get("/qtone/admin/platform-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtonePlatformRulesResponse.parse(await getPlatformRules()));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE platform rules");
    res.status(503).json({ error: "Platform rules could not be loaded." });
  }
});

router.put("/qtone/admin/platform-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = UpdateQtonePlatformRulesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid playback and reward rules." });
    return;
  }
  try {
    const actorId = getActor(req);
    const before = await getPlatformRules();
    const effective = { ...parsed.data, ...CLICK_REWARD_POLICY };
    const [updated] = await db.transaction(async (tx) => {
      const [saved] = await tx.insert(qtonePlatformRulesTable).values({
        id: "global",
        ...effective,
        updatedBy: actorId,
        updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: qtonePlatformRulesTable.id,
        set: { ...effective, updatedBy: actorId, updatedAt: new Date() },
      }).returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "platform_reward_rules_updated",
        entityType: "platform_rules",
        entityId: "global",
        beforeState: before,
        afterState: effective,
        note: "Updated qualified-view and undistributed-pool policy.",
      });
      return [saved];
    });
    res.json(UpdateQtonePlatformRulesResponse.parse(updated));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save QTONE platform rules");
    res.status(503).json({ error: "Platform rules could not be saved." });
  }
});

router.get("/qtone/admin/reward-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const rows = await db.select().from(qtoneRewardRulesTable).orderBy(
      qtoneRewardRulesTable.countryCode,
      qtoneRewardRulesTable.supplierCode,
      qtoneRewardRulesTable.productCode,
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneRewardRulesResponse.parse(rows));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE reward rules");
    res.status(503).json({ error: "Reward rules could not be loaded." });
  }
});

router.put("/qtone/admin/reward-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  if (req.method === "PUT") {
    res.status(409).json({ error: "Payment percentages now require email-code approval in Payment and Commission Settings. Historical reward rules remain readable." });
    return;
  }
  const parsed = SaveQtoneRewardRulesBody.safeParse(req.body);
  if (!parsed.success || parsed.data.rules.some((rule) =>
    rule.customerCashbackBps + rule.creatorPoolBps + rule.qtoneRevenueBps > 10_000
  )) {
    res.status(400).json({ error: "Use valid codes and allocation rates totaling no more than 100%." });
    return;
  }
  const keys = parsed.data.rules.map((rule) =>
    `${rule.countryCode.toUpperCase()}:${rule.supplierCode.toLowerCase()}:${rule.productCode.toLowerCase()}`,
  );
  if (new Set(keys).size !== keys.length) {
    res.status(400).json({ error: "Each country, supplier, and product combination must be unique." });
    return;
  }
  try {
    const actorId = getActor(req);
    await db.transaction(async (tx) => {
      for (const rule of parsed.data.rules) {
        const countryCode = rule.countryCode.toUpperCase();
        const supplierCode = rule.supplierCode.trim().toLowerCase();
        const productCode = rule.productCode.trim().toLowerCase();
        const [previous] = await tx.select().from(qtoneRewardRulesTable).where(and(
          eq(qtoneRewardRulesTable.countryCode, countryCode),
          eq(qtoneRewardRulesTable.supplierCode, supplierCode),
          eq(qtoneRewardRulesTable.productCode, productCode),
        )).limit(1);
        const saved = {
          ...rule,
          countryCode,
          currencyCode: rule.currencyCode.toUpperCase(),
          supplierCode,
          productCode,
          productLabel: rule.productLabel.trim(),
          createdBy: actorId,
          updatedBy: actorId,
          updatedAt: new Date(),
        };
        await tx.insert(qtoneRewardRulesTable).values(saved).onConflictDoUpdate({
          target: [
            qtoneRewardRulesTable.countryCode,
            qtoneRewardRulesTable.supplierCode,
            qtoneRewardRulesTable.productCode,
          ],
          set: {
            currencyCode: saved.currencyCode,
            currencyExponent: saved.currencyExponent,
            productLabel: saved.productLabel,
            allocationBasis: saved.allocationBasis,
            supplierCommissionBps: saved.supplierCommissionBps,
            customerCashbackBps: saved.customerCashbackBps,
            creatorPoolBps: saved.creatorPoolBps,
            qtoneRevenueBps: saved.qtoneRevenueBps,
            enabled: saved.enabled,
            updatedBy: actorId,
            updatedAt: saved.updatedAt,
          },
        });
        await tx.insert(qtoneAdminAuditTable).values({
          actorId,
          action: "reward_rule_updated",
          entityType: "reward_rule",
          entityId: `${countryCode}:${supplierCode}:${productCode}`,
          beforeState: previous ?? null,
          afterState: { ...saved, createdBy: undefined },
          note: `Updated reward allocation for ${saved.productLabel}.`,
        });
      }
    });
    const rows = await db.select().from(qtoneRewardRulesTable).orderBy(qtoneRewardRulesTable.countryCode);
    res.json(SaveQtoneRewardRulesResponse.parse(rows));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save QTONE reward rules");
    res.status(503).json({ error: "Reward rules could not be saved." });
  }
});

router.get("/qtone/admin/eligible-sales", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const rows = await db.select().from(qtoneEligibleSalesTable)
      .where(resolvePlatformMarket(req) === "qtone"
        ? eq(qtoneEligibleSalesTable.countryCode, "RW")
        : sql`${qtoneEligibleSalesTable.countryCode} <> 'RW'`)
      .orderBy(desc(qtoneEligibleSalesTable.occurredAt)).limit(1000);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneEligibleSalesResponse.parse(rows.map(row => ({
      ...row,
      ...(row.supplierCode === QTONE_SUBSCRIPTION_SUPPLIER && row.currencyCode === "USD" ? {
        creatorFundAmountMinor: row.saleStatus === "eligible" && row.commissionStatus === "confirmed"
          ? subscriptionFundShare(row.commissionAmountMinor, row.creatorAllocationBps ?? 4000) : 0,
      } : {}),
    }))));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE sales ledger");
    res.status(503).json({ error: "Sales ledger could not be loaded." });
  }
});

router.post("/qtone/admin/eligible-sales", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = CreateQtoneEligibleSaleBody.safeParse(req.body);
  if (!parsed.success || parsed.data.saleAmountMinor > Number.MAX_SAFE_INTEGER ||
    parsed.data.commissionAmountMinor > Number.MAX_SAFE_INTEGER) {
    res.status(400).json({ error: "Enter a valid sale record." });
    return;
  }
  try {
    const actorId = getActor(req);
    const [created] = await db.transaction(async (tx) => {
      const [sale] = await tx.insert(qtoneEligibleSalesTable).values({
        ...parsed.data,
        countryCode: parsed.data.countryCode.toUpperCase(),
        currencyCode: parsed.data.currencyCode.toUpperCase(),
        supplierCode: parsed.data.supplierCode.trim().toLowerCase(),
        productCode: parsed.data.productCode.trim().toLowerCase(),
        saleStatus: "pending",
        commissionStatus: "pending",
        createdBy: actorId,
        updatedBy: actorId,
      }).returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "eligible_sale_recorded",
        entityType: "sale",
        entityId: sale.id,
        beforeState: null,
        afterState: sale,
        note: "Manually recorded; source settlement is not automatically verified.",
      });
      return [sale];
    });
    res.status(201).json(CreateQtoneEligibleSaleResponse.parse(created));
  } catch (error) {
    req.log.error({ err: error }, "Unable to record QTONE sale");
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "This supplier transaction reference already exists." });
      return;
    }
    res.status(503).json({ error: "Sale record could not be saved." });
  }
});

router.patch("/qtone/admin/eligible-sales/:saleId", requireQtoneAdmin, async (req, res): Promise<void> => {
  const path = UpdateQtoneEligibleSaleParams.safeParse(req.params);
  const body = UpdateQtoneEligibleSaleBody.safeParse(req.body);
  if (!path.success || !body.success || body.data.commissionAmountMinor > Number.MAX_SAFE_INTEGER) {
    res.status(400).json({ error: "Invalid sale reconciliation update." });
    return;
  }
  if (body.data.commissionStatus === "confirmed" &&
    (!body.data.sourceReference?.trim() || body.data.saleStatus !== "eligible")) {
    res.status(400).json({ error: "Confirm commission only for an eligible sale with a statement or settlement reference." });
    return;
  }
  try {
    const [existing] = await db.select().from(qtoneEligibleSalesTable)
      .where(eq(qtoneEligibleSalesTable.id, path.data.saleId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Sale record not found." });
      return;
    }
    if (existing.supplierCode === "fund_exchange" || existing.supplierCode === "paypal") {
      res.status(409).json({ error: "This funding record is reconciled by its payment or approved exchange workflow and cannot be edited here." });
      return;
    }
    if (existing.supplierCode === QTONE_SUBSCRIPTION_SUPPLIER) {
      res.status(409).json({ error: "Stripe reconciles subscription entries. USD contributions stay separate until conversion." });
      return;
    }
    const actorId = getActor(req);
    const [updated] = await db.transaction(async (tx) => {
      const [row] = await tx.update(qtoneEligibleSalesTable).set({
        ...body.data,
        commissionConfirmedAt: body.data.commissionStatus === "confirmed" ? existing.commissionConfirmedAt ?? new Date() : null,
        updatedBy: actorId,
        updatedAt: new Date(),
      }).where(eq(qtoneEligibleSalesTable.id, existing.id)).returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "eligible_sale_reconciled",
        entityType: "sale",
        entityId: existing.id,
        beforeState: existing,
        afterState: row,
        note: body.data.adminNote ?? "Updated reconciliation status.",
      });
      return [row];
    });
    res.json(UpdateQtoneEligibleSaleResponse.parse(updated));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update QTONE sale");
    res.status(503).json({ error: "Sale reconciliation could not be updated." });
  }
});

router.get("/qtone/admin/reward-periods", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const rows = await db.select().from(qtoneRewardPeriodsTable)
      .orderBy(desc(qtoneRewardPeriodsTable.calculatedAt)).limit(200);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneRewardPeriodsResponse.parse(rows));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE reward periods");
    res.status(503).json({ error: "Reward periods could not be loaded." });
  }
});

router.get("/qtone/admin/reward-periods/:periodId/report", requireQtoneAdmin, async (req, res): Promise<void> => {
  const path = GetQtoneRewardPeriodReportParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: "Invalid reward-period identifier." });
    return;
  }
  try {
    const [period] = await db.select().from(qtoneRewardPeriodsTable)
      .where(eq(qtoneRewardPeriodsTable.id, path.data.periodId)).limit(1);
    if (!period) {
      res.status(404).json({ error: "Reward period not found." });
      return;
    }
    const rows = await db.select({
      reward: qtoneCreatorPeriodRewardsTable,
      creatorName: qtoneCreatorsTable.displayName,
      creatorHandle: qtoneCreatorsTable.handle,
    }).from(qtoneCreatorPeriodRewardsTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneCreatorPeriodRewardsTable.creatorId, qtoneCreatorsTable.id))
      .where(eq(qtoneCreatorPeriodRewardsTable.periodId, period.id))
      .orderBy(desc(qtoneCreatorPeriodRewardsTable.amountMinor));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneRewardPeriodReportResponse.parse({
      period,
      creatorRewards: rows.map(({ reward, creatorName, creatorHandle }) => ({
        ...reward,
        creatorName,
        creatorHandle,
      })),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE reward-period report");
    res.status(503).json({ error: "Reward-period report could not be loaded." });
  }
});

router.post("/qtone/admin/reward-periods/calculate", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = CalculateQtoneRewardPeriodBody.safeParse(req.body);
  if (!parsed.success || parsed.data.periodEnd <= parsed.data.periodStart ||
    parsed.data.periodEnd.getTime() - parsed.data.periodStart.getTime() > 366 * 24 * 60 * 60 * 1000) {
    res.status(400).json({ error: "Choose a valid period of no more than 366 days." });
    return;
  }
  const countryCode = parsed.data.countryCode.toUpperCase();
  if (countryCode !== "RW") {
    res.status(409).json({ error: "Monetix uses the monthly 50/25/25 revenue statement and 30-day hold. Open Monthly Revenue to approve distributions." });
    return;
  }
  try {
    const rules = await db.select().from(qtoneRewardRulesTable).where(and(
      eq(qtoneRewardRulesTable.countryCode, countryCode),
      eq(qtoneRewardRulesTable.enabled, true),
      sql`${qtoneRewardRulesTable.supplierCode} <> ${QTONE_SUBSCRIPTION_SUPPLIER}`,
    ));
    if (!rules.length) {
      res.status(400).json({ error: "No eligible utility sales have established a reward rule yet. A reward rule is created after the first successful Rwanda utility delivery." });
      return;
    }
    const currencies = [...new Set(rules.map((rule) => rule.currencyCode))];
    if (currencies.length !== 1) {
      res.status(400).json({ error: "A reward period cannot combine multiple currencies. Use one currency per country." });
      return;
    }
    const currencyExponents = [...new Set(rules.map((rule) => rule.currencyExponent))];
    if (currencyExponents.length !== 1) {
      res.status(400).json({ error: "All active rules for a market must use the same currency precision." });
      return;
    }
    const [existingPeriod] = await db.select().from(qtoneRewardPeriodsTable).where(and(
      eq(qtoneRewardPeriodsTable.countryCode, countryCode),
      eq(qtoneRewardPeriodsTable.periodStart, parsed.data.periodStart),
      eq(qtoneRewardPeriodsTable.periodEnd, parsed.data.periodEnd),
    )).limit(1);
    if (existingPeriod) {
      res.status(409).json({ error: "This country and date range already has a reward-period snapshot. Do not calculate it twice." });
      return;
    }
    const policy = await getPlatformRules();
    let carryForwardSources: Array<typeof qtoneRewardPeriodsTable.$inferSelect> = [];
    if (policy.undistributedPolicy === "carry_forward") {
      const candidateSources = await db.select().from(qtoneRewardPeriodsTable).where(and(
        eq(qtoneRewardPeriodsTable.countryCode, countryCode),
        eq(qtoneRewardPeriodsTable.currencyCode, currencies[0]),
        inArray(qtoneRewardPeriodsTable.status, ["closed", "paid"]),
        sql`${qtoneRewardPeriodsTable.carriedForwardMinor} < ${qtoneRewardPeriodsTable.undistributedMinor}`,
      ));
      carryForwardSources = candidateSources.filter((source) => {
        const snapshot = source.policySnapshot as { platformRules?: { undistributedPolicy?: string } };
        return snapshot.platformRules?.undistributedPolicy === "carry_forward";
      });
    }
    const carryForwardInMinor = carryForwardSources.reduce(
      (sum, source) => sum + source.undistributedMinor - source.carriedForwardMinor, 0,
    );
    const sales = await db.select().from(qtoneEligibleSalesTable).where(and(
      eq(qtoneEligibleSalesTable.countryCode, countryCode),
      eq(qtoneEligibleSalesTable.saleStatus, "eligible"),
      gte(qtoneEligibleSalesTable.occurredAt, parsed.data.periodStart),
      lt(qtoneEligibleSalesTable.occurredAt, parsed.data.periodEnd),
    ));
    const ruleByKey = new Map(rules.map((rule) => [`${rule.supplierCode}:${rule.productCode}`, rule]));
    const managedReferences = sales.filter(sale => sale.companyPolicyVersion !== null && sale.sourceReference).map(sale => sale.sourceReference!);
    const managedLedger = managedReferences.length
      ? await db.select().from(companyUtilityLedgerTable).where(inArray(companyUtilityLedgerTable.collectionReference, managedReferences))
      : [];
    const ledgerByReference = new Map(managedLedger.map(row => [row.collectionReference, row]));
    let managedCreatorUnits = 0n;
    let eligibleSalesMinor = 0;
    let estimatedCommissionMinor = 0;
    let confirmedCommissionMinor = 0;
    let cashbackMinor = 0;
    let creatorPoolMinor = 0;
    let qtoneRetainedMinor = 0;
    let unallocatedMinor = 0;
    let matchedCount = 0;
    for (const sale of sales) {
      if (sale.supplierCode === QTONE_SUBSCRIPTION_SUPPLIER) continue;
      if (sale.companyPolicyVersion !== null) {
        const entry = sale.sourceReference ? ledgerByReference.get(sale.sourceReference) : null;
        if (!entry || entry.status !== "allocated" || entry.policyVersion !== sale.companyPolicyVersion) {
          res.status(409).json({ error: "Confirm supplier costs and company allocations for every managed sale before calculating this reward period." });
          return;
        }
        matchedCount += 1;
        eligibleSalesMinor += sale.saleAmountMinor;
        managedCreatorUnits += BigInt(entry.amounts.creator ?? "0");
        continue;
      }
      const rule = ruleByKey.get(`${sale.supplierCode}:${sale.productCode}`);
      if (!rule || sale.currencyCode !== rule.currencyCode) continue;
      matchedCount += 1;
      eligibleSalesMinor += sale.saleAmountMinor;
      estimatedCommissionMinor += Math.floor(sale.saleAmountMinor * rule.supplierCommissionBps / 10_000);
      if (sale.commissionStatus === "confirmed") confirmedCommissionMinor += sale.commissionAmountMinor;
      const basis = rule.allocationBasis === "eligible_sales"
        ? sale.saleAmountMinor
        : sale.commissionStatus === "confirmed" ? sale.commissionAmountMinor : 0;
      if (!Number.isSafeInteger(basis) || basis < 0) throw new Error("Unsafe reward basis amount.");
      const cashback = sale.companyPolicyVersion === null ? Math.floor(basis * rule.customerCashbackBps / 10_000) : 0;
      const creatorPool = Math.floor(
        (sale.creatorAllocationBps === 4000 || sale.supplierCode === "paypal"
          ? sale.commissionStatus === "confirmed" ? sale.commissionAmountMinor : 0
          : sale.creatorAllocationBps === null ? basis : sale.saleAmountMinor) *
        (sale.creatorAllocationBps ?? rule.creatorPoolBps) / 10_000,
      );
      const qtoneRevenue = sale.companyPolicyVersion === null ? Math.floor(basis * rule.qtoneRevenueBps / 10_000) : 0;
      cashbackMinor += cashback;
      creatorPoolMinor += creatorPool;
      qtoneRetainedMinor += qtoneRevenue;
      unallocatedMinor += sale.companyPolicyVersion === null ? basis - cashback - creatorPool - qtoneRevenue : 0;
    }
    // Use frozen ledger entitlements, not the old additional 2% or a rounded
    // per-sale percentage. Aggregate fractional RWF before whole-RWF rewards.
    creatorPoolMinor += Number(managedCreatorUnits / MONEY_SCALE);
    for (const amount of [eligibleSalesMinor, estimatedCommissionMinor, confirmedCommissionMinor, cashbackMinor, creatorPoolMinor, qtoneRetainedMinor, unallocatedMinor]) {
      if (!Number.isSafeInteger(amount)) throw new Error("Reward period exceeds safe integer range.");
    }
    const qualifiedRows = await db.select({
      creatorId: qtoneViewEventsTable.creatorId,
      total: sql<number>`count(*)`,
    }).from(qtoneViewEventsTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneViewEventsTable.creatorId, qtoneCreatorsTable.id))
      .innerJoin(qtoneUsersTable, eq(qtoneViewEventsTable.viewerUserId, qtoneUsersTable.clerkUserId))
      .where(and(
        countryCode === "RW" ? undefined : eq(qtoneUsersTable.countryCode, countryCode),
        inArray(qtoneViewEventsTable.targetType, ["creator", "channel", "content"]),
        eq(qtoneViewEventsTable.rewardQualified, true),
        eq(qtoneCreatorsTable.status, "active"),
         countryCode === "RW" ? eq(qtoneCreatorsTable.countryCode, "RW") : sql`${qtoneCreatorsTable.countryCode} <> 'RW'`,
        sql`${qtoneViewEventsTable.viewerUserId} <> ${qtoneCreatorsTable.userId}`,
        gte(qtoneViewEventsTable.createdAt, parsed.data.periodStart),
        lt(qtoneViewEventsTable.createdAt, parsed.data.periodEnd),
      ))
      .groupBy(qtoneViewEventsTable.creatorId);
    const views = qualifiedRows.map((row) => ({ creatorId: row.creatorId, views: Number(row.total) }));
    const totalViews = views.reduce((sum, row) => sum + row.views, 0);
    const creatorIds = views.map((row) => row.creatorId);
    const creators = creatorIds.length ? await db.select().from(qtoneCreatorsTable)
      .where(inArray(qtoneCreatorsTable.id, creatorIds)) : [];
    const creatorById = new Map(creators.map((creator) => [creator.id, creator]));
    const availableFundMinor = countryCode === "RW" && currencies[0] === "RWF"
      ? await db.transaction(async tx => remainingFund(
          await creatorFundReceivedRwf(tx), await creatorFundCommittedRwf(tx),
        ))
      : 0;
    const totalCreatorPoolMinor = countryCode === "RW" && currencies[0] === "RWF"
      ? availableFundMinor + carryForwardInMinor
      : creatorPoolMinor + carryForwardInMinor;
    if (countryCode === "RW" && currencies[0] === "RWF" && totalCreatorPoolMinor === 0) {
      res.status(409).json({ error: "No unallocated, confirmed RWF Creator Fund deposit is available yet. Confirm the deposit before calculating rewards." });
      return;
    }
    const undistributedMinor = totalViews === 0 ? totalCreatorPoolMinor : 0;
    const allocatedRewards = allocateCreatorPool(totalCreatorPoolMinor, views).map((row) => ({
      ...row,
      shareBps: totalViews ? Math.floor(row.views * 10_000 / totalViews) : 0,
      creator: creatorById.get(row.creatorId),
    })).filter((row) => row.creator);
    const distributedMinor = allocatedRewards.reduce((sum, row) => sum + row.amountMinor, 0);
    const remainder = totalViews ? Math.max(0, totalCreatorPoolMinor - distributedMinor) : totalCreatorPoolMinor;
    const actorId = getActor(req);
    const calculationNote = `Review-only allocation from ${matchedCount} eligible sale records. Rwanda RWF rewards distribute verified Creator Fund receipts not committed to another period, plus eligible carried funds; calculated sales entitlements remain in the snapshot for reconciliation. USD subscriptions remain separate pending conversion. Creator allocations use signed-in profile, listed channel and content visits in this country and period, limited to one per member and target every 30 days. These are app visits, not provider-reported video views. Whole-unit remainders are allocated without a minimum pool threshold. No money is transferred by this calculation.`;
    const period = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-cashouts'))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-rewards'))`);
      if (["USD", "EUR"].includes(currencies[0]) && await sourceExchangeReservations(tx, countryCode, currencies[0]) > 0) {
        throw new Error("This foreign-currency fund has exchange reservations. Release rewards from the funded local-currency exchange records instead.");
      }
      if (countryCode === "RW" && currencies[0] === "RWF") {
        const fundsNow = remainingFund(await creatorFundReceivedRwf(tx), await creatorFundCommittedRwf(tx));
        if (totalCreatorPoolMinor > fundsNow + carryForwardInMinor) {
          throw new Error("creator_fund_changed");
        }
      }
      const [createdPeriod] = await tx.insert(qtoneRewardPeriodsTable).values({
        countryCode,
        currencyCode: currencies[0],
        currencyExponent: currencyExponents[0],
        periodStart: parsed.data.periodStart,
        periodEnd: parsed.data.periodEnd,
        status: "preview",
        eligibleSalesCount: matchedCount,
        eligibleSalesMinor,
        estimatedCommissionMinor,
        confirmedCommissionMinor,
        cashbackMinor,
        creatorPoolMinor: totalCreatorPoolMinor,
        qtoneRetainedMinor,
        unallocatedMinor,
        carryForwardInMinor,
        undistributedMinor: remainder,
        carriedForwardMinor: 0,
        policySnapshot: {
          platformRules: policy,
          rewardRules: rules,
          qualifiedViewCount: totalViews,
          calculatedSalesEntitlementMinor: creatorPoolMinor,
          confirmedFundAvailableMinor: availableFundMinor,
        },
        calculationNote,
        createdBy: actorId,
      }).returning();
      for (const source of carryForwardSources) {
        const amount = source.undistributedMinor - source.carriedForwardMinor;
        const moved = await tx.update(qtoneRewardPeriodsTable).set({
          carriedForwardMinor: source.undistributedMinor,
        }).where(and(
          eq(qtoneRewardPeriodsTable.id, source.id),
          eq(qtoneRewardPeriodsTable.carriedForwardMinor, source.carriedForwardMinor),
        )).returning({ id: qtoneRewardPeriodsTable.id });
        if (moved.length !== 1) throw new Error("creator_fund_changed");
        await tx.insert(qtoneAdminAuditTable).values({
          actorId,
          action: "reward_pool_carried_forward",
          entityType: "reward_period",
          entityId: source.id,
          beforeState: { carriedForwardMinor: source.carriedForwardMinor },
          afterState: { carriedForwardMinor: source.undistributedMinor, destinationPeriodId: createdPeriod.id },
          note: `Carried ${amount} currency minor units into ${createdPeriod.id}.`,
        });
      }
      if (allocatedRewards.length) {
        await tx.insert(qtoneCreatorPeriodRewardsTable).values(allocatedRewards.map((reward) => ({
          periodId: createdPeriod.id,
          creatorId: reward.creatorId,
          qualifiedViews: reward.views,
          shareBps: reward.shareBps,
          amountMinor: reward.amountMinor,
          status: "estimated" as const,
          updatedBy: actorId,
        })));
      }
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "reward_period_calculated",
        entityType: "reward_period",
        entityId: createdPeriod.id,
        beforeState: null,
        afterState: createdPeriod,
        note: calculationNote,
      });
      return createdPeriod;
    });
    const createdRewards = await db.select().from(qtoneCreatorPeriodRewardsTable)
      .where(eq(qtoneCreatorPeriodRewardsTable.periodId, period.id));
    const response = {
      period,
      creatorRewards: createdRewards.flatMap((reward) => {
        const creator = creatorById.get(reward.creatorId);
        return creator ? [{
          ...reward,
          creatorName: creator.displayName,
          creatorHandle: creator.handle,
        }] : [];
      }),
    };
    res.json(CalculateQtoneRewardPeriodResponse.parse(response));
  } catch (error) {
    req.log.error({ err: error }, "Unable to calculate QTONE reward period");
    if (error instanceof Error && error.message === "creator_fund_changed") {
      res.status(409).json({ error: "Creator Fund availability changed. Refresh and calculate again." });
      return;
    }
    res.status(503).json({ error: "Reward period could not be calculated." });
  }
});

router.post("/qtone/admin/reward-periods/:periodId/close", requireQtoneAdmin, async (req, res): Promise<void> => {
  const path = CloseQtoneRewardPeriodParams.safeParse(req.params);
  const body = CloseQtoneRewardPeriodBody.safeParse(req.body);
  if (!path.success || !body.success) {
    res.status(400).json({ error: "Add a valid period and reason for closing it." });
    return;
  }
  try {
    const [existing] = await db.select().from(qtoneRewardPeriodsTable)
      .where(eq(qtoneRewardPeriodsTable.id, path.data.periodId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Reward period not found." });
      return;
    }
    if (existing.countryCode !== "RW") {
      res.status(409).json({ error: "Monetix distributions require the monthly statement and 30-day hold. Legacy periods remain available for reconciliation only." });
      return;
    }
    if (existing.status !== "preview") {
      res.status(400).json({ error: "Only a preview period can be closed." });
      return;
    }
    const actorId = getActor(req);
    const [closed] = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-rewards'))`);
      // Releasing overlapping periods would let the same funding source pay twice.
      const overlap = await tx.select({ id: qtoneRewardPeriodsTable.id }).from(qtoneRewardPeriodsTable).where(and(
        eq(qtoneRewardPeriodsTable.countryCode, existing.countryCode),
        eq(qtoneRewardPeriodsTable.currencyCode, existing.currencyCode),
        inArray(qtoneRewardPeriodsTable.status, ["closed", "paid"]),
        lt(qtoneRewardPeriodsTable.periodStart, existing.periodEnd),
        sql`${qtoneRewardPeriodsTable.periodEnd} > ${existing.periodStart}`,
        sql`${qtoneRewardPeriodsTable.id} <> ${existing.id}`,
      )).limit(1);
      if (overlap.length) throw new Error("reward_period_overlap");
      if (existing.countryCode === "RW" && existing.currencyCode === "RWF" &&
        await creatorFundCommittedRwf(tx) > await creatorFundReceivedRwf(tx)) {
        throw new Error("creator_fund_unfunded");
      }
      const [row] = await tx.update(qtoneRewardPeriodsTable).set({
        status: "closed",
        closedBy: actorId,
        closedAt: new Date(),
      }).where(and(eq(qtoneRewardPeriodsTable.id, existing.id), eq(qtoneRewardPeriodsTable.status, "preview")))
        .returning();
      if (!row) throw new Error("Reward period was already changed.");
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "reward_period_closed",
        entityType: "reward_period",
        entityId: existing.id,
        beforeState: existing,
        afterState: row,
        note: body.data.note,
      });
      return [row];
    });
    res.json(CloseQtoneRewardPeriodResponse.parse(closed));
  } catch (error) {
    req.log.error({ err: error }, "Unable to close QTONE reward period");
    if (error instanceof Error && error.message === "reward_period_overlap") {
      res.status(409).json({ error: "This period overlaps rewards already released. Choose a non-overlapping period." });
      return;
    }
    if (error instanceof Error && error.message === "creator_fund_unfunded") {
      res.status(409).json({ error: "Confirm the Creator Fund deposit before closing this reward period." });
      return;
    }
    res.status(503).json({ error: "Reward period could not be closed." });
  }
});

router.patch("/qtone/admin/creator-rewards/:rewardId", requireQtoneAdmin, async (req, res): Promise<void> => {
  const path = UpdateQtoneCreatorRewardParams.safeParse(req.params);
  const body = UpdateQtoneCreatorRewardBody.safeParse(req.body);
  if (!path.success || !body.success) {
    res.status(400).json({ error: "Invalid creator reward update." });
    return;
  }
  try {
    const [existing] = await db.select().from(qtoneCreatorPeriodRewardsTable)
      .where(eq(qtoneCreatorPeriodRewardsTable.id, path.data.rewardId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Creator reward not found." });
      return;
    }
    if (body.data.status === "paid") {
      res.status(409).json({ error: "Creator rewards can only be marked paid after a BeSoft cash-out is confirmed. Use the Cash-outs panel to prevent duplicate payments." });
      return;
    }
    if (body.data.status === "void") {
      const [cashoutAllocation] = await db.select({ id: qtoneCreatorCashoutAllocationsTable.id })
        .from(qtoneCreatorCashoutAllocationsTable)
        .innerJoin(
          qtoneCreatorCashoutRequestsTable,
          eq(qtoneCreatorCashoutAllocationsTable.cashoutRequestId, qtoneCreatorCashoutRequestsTable.id),
        )
        .where(and(
          eq(qtoneCreatorCashoutAllocationsTable.rewardId, existing.id),
          inArray(qtoneCreatorCashoutRequestsTable.status, ["requested", "starting", "awaiting_debit", "processing", "review", "paid"]),
        ))
        .limit(1);
      if (cashoutAllocation) {
        res.status(409).json({ error: "This reward is reserved or paid through a cash-out. It cannot be voided." });
        return;
      }
    }
    const allowedTransitions: Record<typeof existing.status, string[]> = {
      estimated: ["confirmed", "void"],
      pending: ["confirmed", "void"],
      confirmed: ["available", "void"],
      available: ["paid", "void"],
      paid: [],
      void: [],
    };
    if (!allowedTransitions[existing.status].includes(body.data.status)) {
      res.status(400).json({ error: `Cannot change reward from ${existing.status} to ${body.data.status}.` });
      return;
    }
    const actorId = getActor(req);
    const [reward] = await db.transaction(async (tx) => {
      const [updated] = await tx.update(qtoneCreatorPeriodRewardsTable).set({
        status: body.data.status,
        paidAt: body.data.status === "paid" ? new Date() : null,
        updatedBy: actorId,
        updatedAt: new Date(),
      }).where(eq(qtoneCreatorPeriodRewardsTable.id, existing.id)).returning();
      const [creator] = await tx.select().from(qtoneCreatorsTable)
        .where(eq(qtoneCreatorsTable.id, updated.creatorId)).limit(1);
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: `creator_reward_${body.data.status}`,
        entityType: "creator_reward",
        entityId: existing.id,
        beforeState: existing,
        afterState: updated,
        note: body.data.note,
      });
      if (body.data.status === "confirmed" || body.data.status === "available" || body.data.status === "void") {
        await tx.update(qtoneRewardPeriodsTable).set({
          status: "closed",
          closedBy: actorId,
          closedAt: new Date(),
        }).where(and(
          eq(qtoneRewardPeriodsTable.id, updated.periodId),
          eq(qtoneRewardPeriodsTable.status, "preview"),
        ));
      }
      if (body.data.status === "paid") {
        const [openRewards] = await tx.select({
          total: sql<number>`count(*)`,
        }).from(qtoneCreatorPeriodRewardsTable).where(and(
          eq(qtoneCreatorPeriodRewardsTable.periodId, updated.periodId),
          sql`${qtoneCreatorPeriodRewardsTable.status} not in ('paid', 'void')`,
        ));
        await tx.update(qtoneRewardPeriodsTable).set({
          status: Number(openRewards?.total ?? 0) === 0 ? "paid" : "closed",
          closedBy: actorId,
          closedAt: new Date(),
        }).where(eq(qtoneRewardPeriodsTable.id, updated.periodId));
      }
      return [{ ...updated, creatorName: creator?.displayName ?? "Creator", creatorHandle: creator?.handle ?? "" }];
    });
    res.json(UpdateQtoneCreatorRewardResponse.parse(reward));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update QTONE creator reward");
    res.status(503).json({ error: "Creator reward could not be updated." });
  }
});

router.get("/qtone/admin/audit", requireQtoneAdmin, async (req, res): Promise<void> => {
  const query = ListQtoneAdminAuditQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Invalid audit filters." });
    return;
  }
  try {
    const rows = await db.select().from(qtoneAdminAuditTable)
      .where(and(
        query.data.entityType === "account_security"
          ? sql`${qtoneAdminAuditTable.afterState}->>'market' = ${resolvePlatformMarket(req)}` : undefined,
        query.data.entityType === "creator" ? and(
          inArray(qtoneAdminAuditTable.entityId, db.select({ id: sql<string>`${qtoneCreatorsTable.id}::text` })
            .from(qtoneCreatorsTable).where(resolvePlatformMarket(req) === "monetix"
              ? sql`upper(${qtoneCreatorsTable.countryCode}) <> 'RW'` : eq(qtoneCreatorsTable.countryCode, "RW"))),
        ) : undefined,
        query.data.entityType ? eq(qtoneAdminAuditTable.entityType, query.data.entityType) : undefined,
        query.data.entityId ? eq(qtoneAdminAuditTable.entityId, query.data.entityId) : undefined,
      ))
      .orderBy(desc(qtoneAdminAuditTable.createdAt)).limit(500);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneAdminAuditResponse.parse(rows));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE audit trail");
    res.status(503).json({ error: "Administrator audit history could not be loaded." });
  }
});

router.post("/qtone/playback/start", requireQtoneAuth, async (req, res): Promise<void> => {
  const parsed = StartQtonePlaybackBody.safeParse(req.body);
  const userId = await getQtoneUserId(req);
  if (!parsed.success || !userId) {
    res.status(parsed.success ? 401 : 400).json({ error: "A signed-in member and valid playback request are required." });
    return;
  }
  try {
    await ensureQtoneUser(userId);
    if (await isQtoneAdmin(req)) {
      res.status(403).json({ error: "Administrator playback does not qualify for creator rewards." });
      return;
    }
    if (!await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req))) {
      res.status(403).json({ error: "Active 30-day member access is required for creator playback." });
      return;
    }
    const [content] = await db.select({
      content: qtoneContentTable,
      creator: qtoneCreatorsTable,
    }).from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .where(and(
        eq(qtoneContentTable.id, parsed.data.contentId),
        eq(qtoneContentTable.status, "published"),
        eq(qtoneCreatorsTable.status, "active"),
      )).limit(1);
    if (!content || !content.content.mediaAssetId ||
      !["video", "short_video", "audio"].includes(content.content.contentType)) {
      res.status(404).json({ error: "Only active, published QTONE audio/video files can count toward qualified views." });
      return;
    }
    if (content.creator.userId === userId) {
      res.status(403).json({ error: "Watching your own content does not qualify for creator rewards." });
      return;
    }
    const [viewer] = await db.select().from(qtoneUsersTable)
      .where(eq(qtoneUsersTable.clerkUserId, userId)).limit(1);
    const rules = await getPlatformRules();
    const agent = req.get("user-agent") ?? "";
    const isBot = rules.excludeKnownBots && /bot|crawler|spider|headless|curl|wget/i.test(agent);
    const existing = await db.select().from(qtonePlaybackSessionsTable)
      .where(eq(qtonePlaybackSessionsTable.viewId, parsed.data.viewId)).limit(1);
    if (existing[0]) {
      if (existing[0].viewerUserId !== userId || existing[0].contentId !== parsed.data.contentId) {
        res.status(409).json({ error: "Playback view identifier is already in use." });
        return;
      }
      res.json(StartQtonePlaybackResponse.parse(publicPlaybackSession(existing[0], rules.minimumWatchSeconds)));
      return;
    }
    const session = await db.transaction(async tx => {
      // Page-open and player-start must not allocate two rewards for one item.
      const click = !isBot ? await recordContentClick(tx, {
        userId, contentId: content.content.id, creatorId: content.creator.id,
        // The view ledger column is UUID too; use the session UUID unchanged.
        viewId: parsed.data.viewId,
      }) : null;
      const [saved] = await tx.insert(qtonePlaybackSessionsTable).values({
      viewId: parsed.data.viewId,
      contentId: content.content.id,
      creatorId: content.creator.id,
      viewerUserId: userId,
      viewerCountryCode: viewer?.countryCode?.toUpperCase() ?? "ZZ",
      qualificationStatus: isBot || !click?.counted ? "rejected" : "qualified",
      rejectionReason: isBot ? "automated user-agent" : !click?.counted ? "eligible item click already recorded" : null,
      policySnapshot: rules,
      startedAt: new Date(),
      lastHeartbeatAt: new Date(),
      qualifiedAt: click?.counted ? new Date() : null,
    }).onConflictDoNothing({ target: qtonePlaybackSessionsTable.viewId }).returning();
      if (saved) return saved;
      const [existingSession] = await tx.select().from(qtonePlaybackSessionsTable)
        .where(and(eq(qtonePlaybackSessionsTable.viewId, parsed.data.viewId),
          eq(qtonePlaybackSessionsTable.viewerUserId, userId),
          eq(qtonePlaybackSessionsTable.contentId, parsed.data.contentId))).limit(1);
      if (!existingSession) throw new Error("Playback identifier conflict");
      return existingSession;
    });
    res.json(StartQtonePlaybackResponse.parse(publicPlaybackSession(session, rules.minimumWatchSeconds)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to start QTONE playback measurement");
    res.status(503).json({ error: "Playback measurement could not be started." });
  }
});

router.post("/qtone/playback/heartbeat", requireQtoneAuth, async (req, res): Promise<void> => {
  const parsed = HeartbeatQtonePlaybackBody.safeParse(req.body);
  const userId = await getQtoneUserId(req);
  if (!parsed.success || !userId) {
    res.status(parsed.success ? 401 : 400).json({ error: "A signed-in member and valid playback view are required." });
    return;
  }
  try {
    if (!await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req))) {
      res.status(403).json({ error: "Active 30-day member access is required for creator playback." });
      return;
    }
    const rules = await getPlatformRules();
    const updated = await db.transaction(async (tx) => {
    // Serialize this viewer across sessions so concurrent tabs cannot bypass repeat limits.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-playback:${userId}`}))`);
    const [session] = await tx.select().from(qtonePlaybackSessionsTable).where(and(
      eq(qtonePlaybackSessionsTable.viewId, parsed.data.viewId),
      eq(qtonePlaybackSessionsTable.viewerUserId, userId),
    )).limit(1);
    if (!session) {
      return null;
    }
    if (session.qualificationStatus !== "started") {
      return session;
    }
    const now = new Date();
    const click = await recordContentClick(tx, {
      userId, contentId: session.contentId, creatorId: session.creatorId,
      viewId: session.viewId,
    });
    const elapsed = session.isPlaying
      ? Math.min(15, Math.max(0, Math.floor((now.getTime() - session.lastHeartbeatAt.getTime()) / 1000)))
      : 0;
    const seconds = session.playbackSeconds + elapsed;
    const status = click.counted ? "qualified" : "rejected";
    const rejectionReason = click.counted ? null : "eligible item click already recorded";
      const [row] = await tx.update(qtonePlaybackSessionsTable).set({
        playbackSeconds: seconds,
        isPlaying: parsed.data.isPlaying,
        qualificationStatus: status,
        rejectionReason,
        lastHeartbeatAt: now,
        qualifiedAt: status === "qualified" ? now : null,
      }).where(and(
        eq(qtonePlaybackSessionsTable.id, session.id),
        eq(qtonePlaybackSessionsTable.qualificationStatus, "started"),
      )).returning();
      if (!row) {
        const [current] = await tx.select().from(qtonePlaybackSessionsTable)
          .where(eq(qtonePlaybackSessionsTable.id, session.id)).limit(1);
        return current;
      }
      return row;
    });
    if (!updated) {
      res.status(404).json({ error: "Playback session not found." });
      return;
    }
    res.json(HeartbeatQtonePlaybackResponse.parse(publicPlaybackSession(updated, rules.minimumWatchSeconds)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update QTONE playback measurement");
    res.status(503).json({ error: "Playback progress could not be recorded." });
  }
});

export default router;
