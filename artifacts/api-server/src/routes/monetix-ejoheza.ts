import { Router, type RequestHandler } from "express";
import {
  GetMonetixEjohezaOptionsResponse, GetMonetixEjohezaReportResponse,
  GetMonetixEjohezaSettingsHistoryResponse, UpdateMonetixEjohezaSettingsBody,
  RequestMonetixEjohezaReportCodeBody, VerifyMonetixEjohezaReportCodeBody,
  RequestMonetixEjohezaReportCodeResponse,
} from "@workspace/api-zod";
import { requireAdmin } from "../middlewares/requireAdmin";
import { getQtoneUserId, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { readCookie } from "../lib/paid-radio";
import {
  ejohezaOptions, ejohezaSettingsHistory, changeEjohezaReceiver, ejohezaReport,
  ejohezaCustomerReport, savingsPhone, savingsHash, requestSavingsReportCode, verifySavingsReportCode, savingsReportPayer,
} from "../lib/monetix-ejoheza";

const router = Router();
const COOKIE = "monetix_ejoheza_report";
const guard: RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (resolvePlatformMarket(req) !== "monetix") { res.status(404).json({ error: "Not found." }); return; }
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open this page on the Monetise website." }); return; }
  next();
};
function offset(value: unknown) {
  const n = Number(value ?? 0);
  return Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000 ? n : 0;
}
router.get("/monetix/ejoheza/options", guard, async (_req, res): Promise<void> => {
  try { res.json(GetMonetixEjohezaOptionsResponse.parse({ ...(await ejohezaOptions()), receiverPhone: "" })); }
  catch { res.status(503).json({ error: "Savings options are unavailable. No payment was started." }); }
});
router.get("/monetix/admin/ejoheza/options", guard, requireAdmin, async (_req, res): Promise<void> => {
  try { res.json(GetMonetixEjohezaOptionsResponse.parse(await ejohezaOptions())); }
  catch { res.status(503).json({ error: "Administrator savings settings are unavailable." }); }
});
router.get("/monetix/admin/ejoheza/settings", guard, requireAdmin, async (_req, res): Promise<void> => {
  try { res.json(GetMonetixEjohezaSettingsHistoryResponse.parse(await ejohezaSettingsHistory())); }
  catch { res.status(503).json({ error: "Receiver history is temporarily unavailable." }); }
});
router.patch("/monetix/admin/ejoheza/settings", guard, requireAdmin, async (req, res): Promise<void> => {
  const body = UpdateMonetixEjohezaSettingsBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter a receiving number and current settings version." }); return; }
  try {
    res.json(GetMonetixEjohezaOptionsResponse.parse(await changeEjohezaReceiver(
      body.data.receiverPhone, body.data.version, (await getQtoneUserId(req))!,
    )));
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : "Could not change the receiving number." });
  }
});
router.get("/monetix/admin/ejoheza/report", guard, requireAdmin, async (req, res): Promise<void> => {
  const value = typeof req.query.payerPhone === "string" ? req.query.payerPhone.trim() : "";
  const phone = value ? savingsPhone(value) : null;
  if (value && !phone) { res.status(400).json({ error: "Enter a complete Rwanda paying phone number." }); return; }
  try { res.json(GetMonetixEjohezaReportResponse.parse(await ejohezaReport(phone ? savingsHash(phone) : undefined, offset(req.query.offset)))); }
  catch { res.status(503).json({ error: "Savings report is temporarily unavailable." }); }
});
router.post("/monetix/ejoheza/report/challenge", guard, async (req, res): Promise<void> => {
  const body = RequestMonetixEjohezaReportCodeBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter the paying phone number." }); return; }
  try {
    res.json(RequestMonetixEjohezaReportCodeResponse.parse(await requestSavingsReportCode(body.data.payerPhone, req.ip ?? "")));
  } catch (err) {
    res.status(429).json({ error: err instanceof Error ? err.message : "Could not send a verification code." });
  }
});
router.post("/monetix/ejoheza/report/verify", guard, async (req, res): Promise<void> => {
  const body = VerifyMonetixEjohezaReportCodeBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter the six-digit verification code." }); return; }
  try {
    const verified = await verifySavingsReportCode(body.data.challengeId, body.data.code);
    res.cookie(COOKIE, verified.token, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/monetix/ejoheza", maxAge: 15 * 60_000 });
    res.json(GetMonetixEjohezaReportResponse.parse(ejohezaCustomerReport(await ejohezaReport(verified.payerHash))));
  } catch { res.status(401).json({ error: "Invalid or expired verification code." }); }
});
router.get("/monetix/ejoheza/report", guard, async (req, res): Promise<void> => {
  try {
    const payerHash = await savingsReportPayer(readCookie(req.headers.cookie, COOKIE) ?? "");
    if (!payerHash) { res.status(401).json({ error: "Verify the paying phone number to view your savings." }); return; }
    res.json(GetMonetixEjohezaReportResponse.parse(ejohezaCustomerReport(await ejohezaReport(payerHash, offset(req.query.offset)))));
  } catch { res.status(503).json({ error: "Your savings report is temporarily unavailable." }); }
});
export default router;
