import { Router, type Request, type RequestHandler } from "express";
import { once } from "node:events";
import {
  GetMonetixCashbackOptionsResponse, GetMonetixCashbackSettingsResponse, GetMonetixCashbackReportResponse,
  GetMonetixCashbackDetailParams, GetMonetixCashbackDetailResponse, ReconcileMonetixCashbackOrderParams,
  ProposeMonetixCashbackRatesBody, ProposeMonetixCashbackRatesResponse, ConfirmMonetixCashbackRatesBody,
  GetMonetixUtilityChatCopyResponse, UpdateMonetixUtilityChatCopyBody,
} from "@workspace/api-zod";
import { requireAdmin } from "../middlewares/requireAdmin";
import { getQtoneUserId, getVerifiedQtoneEmail, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { cashbackSettings, confirmCashbackRates, currentCashbackPolicy, proposeCashbackRates } from "../lib/monetix-cashback-settings";
import {
  cashbackCsvCell, cashbackDetail, cashbackFilters, cashbackReport, cashbackTransactions,
  type CashbackFilters,
} from "../lib/monetix-cashback-audit";
import { getMonetixUtilityChatCopy, saveMonetixUtilityChatCopy } from "../lib/monetix-utility-chat-copy";

const router = Router();
const guard: RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (resolvePlatformMarket(req) !== "monetix") { res.status(404).json({ error: "Not found." }); return; }
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Use the Monetise website." }); return; }
  next();
};
router.get("/monetix/cashback/options", guard, async (_req, res): Promise<void> => {
  res.json(GetMonetixCashbackOptionsResponse.parse(await currentCashbackPolicy()));
});
router.use("/monetix/admin/cashback", guard, requireAdmin);
router.get("/monetix/admin/cashback/settings", async (_req, res): Promise<void> => {
  const value = await cashbackSettings();
  res.json(GetMonetixCashbackSettingsResponse.parse({
    ...value, history: value.history.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })),
  }));
});
router.post("/monetix/admin/cashback/proposals", async (req, res): Promise<void> => {
  const body = ProposeMonetixCashbackRatesBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Check the percentages and current version." }); return; }
  const actor = (await getQtoneUserId(req))!, email = await getVerifiedQtoneEmail(actor);
  if (!email) { res.status(403).json({ error: "A verified administrator email is required." }); return; }
  try { res.json(ProposeMonetixCashbackRatesResponse.parse(await proposeCashbackRates(body.data, actor, email))); }
  catch (error) { res.status(409).json({ error: (error as Error).message }); }
});
router.post("/monetix/admin/cashback/confirm", async (req, res): Promise<void> => {
  const body = ConfirmMonetixCashbackRatesBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter the six-digit code." }); return; }
  const actor = (await getQtoneUserId(req))!, email = await getVerifiedQtoneEmail(actor);
  if (!email) { res.status(403).json({ error: "A verified administrator email is required." }); return; }
  try { res.json(GetMonetixCashbackOptionsResponse.parse(await confirmCashbackRates(body.data.proposalId, body.data.code, actor, email))); }
  catch (error) { res.status(409).json({ error: (error as Error).message }); }
});
router.get("/monetix/admin/utility-chat-copy", guard, requireAdmin, async (_req, res): Promise<void> => {
  try { res.json(GetMonetixUtilityChatCopyResponse.parse(await getMonetixUtilityChatCopy())); }
  catch { res.status(503).json({ error: "Customer messages could not be loaded." }); }
});
router.put("/monetix/admin/utility-chat-copy", guard, requireAdmin, async (req, res): Promise<void> => {
  const body = UpdateMonetixUtilityChatCopyBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Check all message text and keep every required placeholder." }); return; }
  try {
    const actorId = (await getQtoneUserId(req))!;
    const saved = await saveMonetixUtilityChatCopy({
      version: body.data.version, messages: body.data.messages, actorId,
    });
    res.json(GetMonetixUtilityChatCopyResponse.parse(saved));
  } catch (error) { res.status(409).json({ error: error instanceof Error ? error.message : "Messages could not be saved." }); }
});
function filters(req: Request): CashbackFilters {
  const result: CashbackFilters = {};
  for (const key of ["utility", "status", "from", "to", "payerPhone"] as const) {
    const value = req.query[key];
    if (value !== undefined && (typeof value !== "string" || value.length > 64)) throw new Error("Invalid report filter.");
    if (typeof value === "string" && value) result[key] = value;
  }
  if (result.status && !["all", "alerts", "paid", "pending", "failed"].includes(result.status)) throw new Error("Invalid status filter.");
  return result;
}
router.get("/monetix/admin/cashback/report", async (req, res): Promise<void> => {
  try {
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000000) throw new Error("Invalid page.");
    res.json(GetMonetixCashbackReportResponse.parse(await cashbackReport(filters(req), offset)));
  } catch (error) { res.status(400).json({ error: (error as Error).message }); }
});
router.get("/monetix/admin/cashback/export", async (req, res): Promise<void> => {
  const input = filters(req);
  cashbackFilters(input);
  res.type("text/csv; charset=utf-8").setHeader("Content-Disposition", 'attachment; filename="monetise-cashback-reconciliation.csv"');
  const headers = ["orderId", "utility", "paymentStatus", "deliveryStatus", "disbursementStatus", "amount", "cashbackAmount", "collectionAmount", "rateBps", "policyVersion", "payerPhone", "recipientPhone", "collectionPhone", "collectionId", "collectionReference", "networkReference", "destination", "fundingMode", "createdAt", "paymentConfirmedAt", "confirmedAt", "lastCheckedAt", "alert", "transfers"] as const;
  res.write(headers.join(",") + "\r\n");
  try {
    for await (const transaction of cashbackTransactions(input)) {
      if (res.destroyed) return;
      if (!res.write(headers.map(key => cashbackCsvCell(key === "transfers" ? JSON.stringify(transaction.transfers) : transaction[key])).join(",") + "\r\n")) await once(res, "drain");
    }
    res.end();
  } catch (error) {
    req.log.error({ err: error }, "Cashback report export failed");
    res.destroy();
  }
});
router.get("/monetix/admin/cashback/orders/:orderId", async (req, res): Promise<void> => {
  const params = GetMonetixCashbackDetailParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid order reference." }); return; }
  const result = await cashbackDetail(params.data.orderId);
  if (!result) { res.status(404).json({ error: "Mobile Money order not found." }); return; }
  res.json(GetMonetixCashbackDetailResponse.parse(result));
});
router.post("/monetix/admin/cashback/orders/:orderId/reconcile", async (req, res): Promise<void> => {
  const params = ReconcileMonetixCashbackOrderParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid order reference." }); return; }
  const { reconcileMonetixCashbackOnly } = await import("./qtone-utilities");
  try {
    await reconcileMonetixCashbackOnly(params.data.orderId, true);
    const result = await cashbackDetail(params.data.orderId);
    if (!result) { res.status(404).json({ error: "Mobile Money order not found." }); return; }
    res.json(GetMonetixCashbackDetailResponse.parse(result));
  } catch { res.status(503).json({ error: "The original provider payment could not be checked. No new debit or credit was submitted." }); }
});
export default router;
