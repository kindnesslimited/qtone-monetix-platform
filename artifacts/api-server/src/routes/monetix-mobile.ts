import { Router, type IRouter } from "express";
import { CreateMonetixMobilePassBody, GetMonetixMobileConfigResponse, GetMonetixMobilePassResponse } from "@workspace/api-zod";
import { requireQtoneAuth, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { monetixBuyer } from "./monetix-card";
import { setQtonePaidAccessCookie } from "../lib/qtone-membership";
import { latestMonetixMobilePass, mobilePassConfig, mobilePassResponse, refreshMonetixMobilePass, startMonetixMobilePass } from "../lib/monetix-mobile-passes";

const router: IRouter = Router();
router.use("/monetix/mobile-money", (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });

router.get("/monetix/mobile-money/config", async (_req, res) => {
  try { res.json(GetMonetixMobileConfigResponse.parse(await mobilePassConfig(_req.query.country === "RW" ? "RW" : "TZ"))); }
  catch { res.status(503).json({ error: "Mobile-money availability could not be checked." }); }
});

router.get("/monetix/mobile-money/pass", requireQtoneAuth, async (req, res) => {
  try {
    const account = await monetixBuyer(req, res);
    if (!account) return;
    if (!["RW", "TZ"].includes(account.countryCode)) { res.status(403).json({ error: "Mobile money is available in Rwanda and Tanzania." }); return; }
    const latest = await latestMonetixMobilePass(account.userId);
    if (!latest) {
      res.json(GetMonetixMobilePassResponse.parse({ id: null, status: "none", amount: null, currency: account.countryCode === "RW" ? "RWF" : "TZS", accessExpiresAt: null, message: "" }));
      return;
    }
    const row = await refreshMonetixMobilePass(latest);
    if (row.status === "paid" && row.accessExpiresAt && row.accessExpiresAt > new Date())
      setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
    res.json(GetMonetixMobilePassResponse.parse(mobilePassResponse(row)));
  } catch { res.status(503).json({ error: "Payment verification is unavailable. Do not pay again; check this payment later." }); }
});

router.post("/monetix/mobile-money/pass", requireQtoneAuth, async (req, res) => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open checkout from Monetix." }); return; }
  const body = CreateMonetixMobilePassBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter a valid mobile-money number." }); return; }
  try {
    const account = await monetixBuyer(req, res);
    if (!account) return;
    if (account.countryCode !== "TZ" && account.countryCode !== "RW") { res.status(403).json({ error: "Mobile money is available in Rwanda and Tanzania." }); return; }
    const row = await startMonetixMobilePass(account.userId, body.data.phone, account.countryCode,
      body.data.provider);
    if (row.status === "paid" && row.accessExpiresAt && row.accessExpiresAt > new Date())
      setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
    res.json(GetMonetixMobilePassResponse.parse(mobilePassResponse(row)));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const safeMessages = ["Enter a valid mobile-money number for your country.", "Mobile-money checkout is not available yet.",
      "Enter a valid MTN or Airtel Rwanda Mobile Money number.",
      "You already have access or a card/PayPal checkout. Finish or check that payment first."];
    res.status(409).json({ error: safeMessages.includes(message) ? message : "Checkout could not be started. Check your latest payment before retrying." });
  }
});

export default router;
