import { Router, type RequestHandler } from "express";
import {
  ConfirmMonetixRraPolicyBody, ConfirmQtoneRraPolicyBody,
  GetMonetixRraReportQueryParams, GetMonetixRraReportResponse, GetMonetixRraSettingsResponse,
  GetQtoneRraReportQueryParams, GetQtoneRraReportResponse, GetQtoneRraSettingsResponse,
  ProposeMonetixRraPolicyBody, ProposeQtoneRraPolicyBody,
  ReconcileMonetixRraOrderParams, ReconcileQtoneRraOrderParams,
} from "@workspace/api-zod";
import { requireAdmin } from "../middlewares/requireAdmin";
import { getQtoneUserId, getVerifiedQtoneEmail, isQtoneSameOriginRequest, requireQtoneAdmin } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { FinanceAuditSetupError } from "../lib/company-policy-service";
import {
  confirmRraPolicy, getRraAdminSettings, proposeRraPolicy, rraReport,
} from "../lib/rra-admin-service";
import type { RraMarket } from "../lib/rra-policy-model";
import { reconcileRraPaymentOnly } from "./qtone-utilities";

const router = Router();

function guard(market: RraMarket): RequestHandler {
  return (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (resolvePlatformMarket(req) !== market) { res.status(404).json({ error: "Not found." }); return; }
    if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open this dashboard on its own platform." }); return; }
    next();
  };
}

for (const market of ["qtone", "monetix"] as const) {
  const prefix = `/${market}/admin/rra`;
  router.use(prefix, guard(market), market === "qtone" ? requireQtoneAdmin : requireAdmin);
}

router.get("/qtone/admin/rra/settings", async (_req, res): Promise<void> => {
  try { res.json(GetQtoneRraSettingsResponse.parse(await getRraAdminSettings("qtone"))); }
  catch { res.status(503).json({ error: "QTONE RRA settings are temporarily unavailable." }); }
});
router.get("/monetix/admin/rra/settings", async (_req, res): Promise<void> => {
  try { res.json(GetMonetixRraSettingsResponse.parse(await getRraAdminSettings("monetix"))); }
  catch { res.status(503).json({ error: "Monetix RRA settings are temporarily unavailable." }); }
});

async function propose(market: RraMarket, req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1], parsed: { success: boolean; data?: { version: number; config: import("../lib/rra-policy-model").RraPolicy } }) {
  if (!parsed.success || !parsed.data) { res.status(400).json({ error: "Check the RRA brackets, percentages, recipients and version." }); return; }
  const actorId = (await getQtoneUserId(req))!;
  const email = await getVerifiedQtoneEmail(actorId);
  if (!email) { res.status(403).json({ error: "A verified administrator email is required." }); return; }
  try { res.json(await proposeRraPolicy(market, parsed.data, actorId, email)); }
  catch (error) {
    if (error instanceof FinanceAuditSetupError) { res.status(503).json({ error: error.message }); return; }
    res.status(409).json({ error: error instanceof Error ? error.message : "RRA changes were not approved." });
  }
}
router.post("/qtone/admin/rra/proposals", async (req, res): Promise<void> => {
  await propose("qtone", req, res, ProposeQtoneRraPolicyBody.safeParse(req.body));
});
router.post("/monetix/admin/rra/proposals", async (req, res): Promise<void> => {
  await propose("monetix", req, res, ProposeMonetixRraPolicyBody.safeParse(req.body));
});

async function confirm(market: RraMarket, req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1], parsed: { success: boolean; data?: { proposalId: string; code: string } }) {
  if (!parsed.success || !parsed.data) { res.status(400).json({ error: "Enter the six-digit approval code." }); return; }
  const actorId = (await getQtoneUserId(req))!;
  const email = await getVerifiedQtoneEmail(actorId);
  if (!email) { res.status(403).json({ error: "A verified administrator email is required." }); return; }
  try {
    const result = await confirmRraPolicy(market, parsed.data, actorId, email, req.ip ?? "unknown");
    res.json(market === "qtone"
      ? GetQtoneRraSettingsResponse.parse(result)
      : GetMonetixRraSettingsResponse.parse(result));
  } catch (error) {
    if (error instanceof FinanceAuditSetupError) { res.status(503).json({ error: error.message }); return; }
    res.status(409).json({ error: error instanceof Error ? error.message : "RRA approval could not be completed." });
  }
}
router.post("/qtone/admin/rra/confirm", async (req, res): Promise<void> => {
  await confirm("qtone", req, res, ConfirmQtoneRraPolicyBody.safeParse(req.body));
});
router.post("/monetix/admin/rra/confirm", async (req, res): Promise<void> => {
  await confirm("monetix", req, res, ConfirmMonetixRraPolicyBody.safeParse(req.body));
});

function reportInput(query: Record<string, unknown>) {
  const from = typeof query.from === "string" ? new Date(`${query.from}T00:00:00.000+02:00`) : undefined;
  const to = typeof query.to === "string" ? new Date(`${query.to}T00:00:00.000+02:00`) : undefined;
  const kigaliDay = (date: Date) => new Date(date.getTime() + 2 * 3600000).toISOString().slice(0, 10);
  if ((from && (!Number.isFinite(from.getTime()) || kigaliDay(from) !== query.from)) ||
    (to && (!Number.isFinite(to.getTime()) || kigaliDay(to) !== query.to)) ||
    (from && to && (from > to || to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000))) {
    throw new Error("Choose a valid date range of no more than 366 days.");
  }
  let payerPhone = typeof query.payerPhone === "string" ? query.payerPhone.replace(/[\s()+.-]/g, "") : undefined;
  if (payerPhone && /^07[89]\d{7}$/.test(payerPhone)) payerPhone = `250${payerPhone.slice(1)}`;
  if (payerPhone && !/^2507[89]\d{7}$/.test(payerPhone)) throw new Error("Enter a valid Rwanda payer number.");
  return {
    from, to: to ? new Date(to.getTime() + 24 * 3600000) : undefined, payerPhone,
    status: typeof query.status === "string" ? query.status : "all",
    offset: typeof query.offset === "number" ? query.offset : Number(query.offset ?? 0),
  };
}
router.get("/qtone/admin/rra/report", async (req, res): Promise<void> => {
  const parsed = GetQtoneRraReportQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Choose valid RRA report filters." }); return; }
  try { res.json(GetQtoneRraReportResponse.parse(await rraReport("qtone", reportInput(parsed.data)))); }
  catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : "RRA report unavailable." }); }
});
router.get("/monetix/admin/rra/report", async (req, res): Promise<void> => {
  const parsed = GetMonetixRraReportQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Choose valid RRA report filters." }); return; }
  try { res.json(GetMonetixRraReportResponse.parse(await rraReport("monetix", reportInput(parsed.data)))); }
  catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : "RRA report unavailable." }); }
});

async function reconcile(market: RraMarket, orderId: string, res: Parameters<RequestHandler>[1]) {
  try {
    const order = await reconcileRraPaymentOnly(orderId, market);
    if (!order) { res.status(404).json({ error: "RRA payment not found." }); return; }
    const report = await rraReport(market, { orderId });
    const result = market === "qtone"
      ? GetQtoneRraReportResponse.parse(report).items[0]
      : GetMonetixRraReportResponse.parse(report).items[0];
    if (!result) { res.status(404).json({ error: "RRA payment not found." }); return; }
    res.json(result);
  } catch (error) { res.status(503).json({ error: error instanceof Error ? error.message : "Provider status could not be checked." }); }
}
router.post("/qtone/admin/rra/orders/:orderId/reconcile", async (req, res): Promise<void> => {
  const parsed = ReconcileQtoneRraOrderParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid RRA order reference." }); return; }
  await reconcile("qtone", parsed.data.orderId, res);
});
router.post("/monetix/admin/rra/orders/:orderId/reconcile", async (req, res): Promise<void> => {
  const parsed = ReconcileMonetixRraOrderParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid RRA order reference." }); return; }
  await reconcile("monetix", parsed.data.orderId, res);
});

export default router;
