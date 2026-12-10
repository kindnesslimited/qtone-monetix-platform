import { Router, type IRouter, type RequestHandler } from "express";
import { requireAdmin } from "../middlewares/requireAdmin";
import { defaultChannelLocale, tr } from "../lib/monetix-utility-channel-i18n";
import {
  handleMotariUssd,
  monetixUtilityChannelReport,
  motariUssdAuthorized,
  parseMotariUssdInput,
  transitionMonetixSupport,
} from "../lib/monetix-utility-channel-service";

const router: IRouter = Router();

function readUssdPayload(req: Parameters<RequestHandler>[0]): Record<string, unknown> | null {
  const source = req.method === "GET" ? req.query : req.body;
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const result: Record<string, unknown> = {};
  for (const key of ["Country", "input", "language", "msisdn", "networkCode", "newRequest", "sessionId"]) {
    const value = (source as Record<string, unknown>)[key];
    result[key] = Array.isArray(value) ? value[0] : value;
  }
  return result;
}

const motariAuthorization: RequestHandler = (req, res, next) => {
  const secret = process.env.MOTARI_USSD_SHARED_SECRET?.trim();
  if (!secret || secret.length < 32) {
    res.status(503).json({ error: "Motari callback authentication is not configured." });
    return;
  }
  if (!motariUssdAuthorized(req.get("authorization") ?? undefined)) {
    res.status(401).json({ error: "Motari callback authentication failed." });
    return;
  }
  next();
};

const handleUssd: RequestHandler = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const payload = readUssdPayload(req);
  const locale = defaultChannelLocale(typeof payload?.msisdn === "string" ? payload.msisdn : null);
  const parsed = payload ? parseMotariUssdInput(payload) : null;
  if (!parsed) {
    res.status(400).json({ action: "FC", message: tr(locale, "invalidRequest") });
    return;
  }
  try {
    res.status(200).json(await handleMotariUssd(parsed));
  } catch (error) {
    // Only the error class and its internal (non-customer) message are logged.
    req.log.error({ errName: error instanceof Error ? error.name : "unknown", errMessage: error instanceof Error ? error.message.slice(0, 200) : null }, "Monetix USSD request failed");
    res.status(503).json({ action: "FC", message: tr(locale, "serviceUnavailable") });
  }
};

router.get("/motopay/ussd/handler", motariAuthorization, handleUssd);
router.all("/ussd/sessions", motariAuthorization, (req, res, next) => {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    res.status(405).json({ error: "Use GET or POST for this USSD callback." });
    return;
  }
  next();
}, handleUssd);

router.get("/monetix/admin/utility-channels/report", requireAdmin, async (req, res): Promise<void> => {
  const fromValue = typeof req.query.from === "string" ? req.query.from : "";
  const toValue = typeof req.query.to === "string" ? req.query.to : "";
  const from = new Date(fromValue);
  const to = new Date(toValue);
  if (!fromValue || !toValue || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) ||
      to <= from || to.getTime() - from.getTime() > 93 * 24 * 60 * 60_000) {
    res.status(400).json({ error: "Choose a valid report range of up to 93 days." });
    return;
  }
  const rawChannel = req.query.channel;
  const rawStatus = req.query.status;
  const rawPeriod = req.query.period;
  const channel = rawChannel === "ussd" || rawChannel === "whatsapp" ? rawChannel : undefined;
  const status = typeof rawStatus === "string" && rawStatus !== "all"
    ? rawStatus.slice(0, 40) : undefined;
  const period = rawPeriod === "week" || rawPeriod === "month" ? rawPeriod : "day";
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 80) : undefined;
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json(await monetixUtilityChannelReport({ from, to, channel, status, search, period }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load Monetix utility channel report");
    res.status(503).json({ error: "Utility channel report is temporarily unavailable." });
  }
});

router.patch("/monetix/admin/utility-channels/support/:ticketId", requireAdmin, async (req, res): Promise<void> => {
  const ticketId = Array.isArray(req.params.ticketId) ? req.params.ticketId[0] : req.params.ticketId;
  if (!/^[0-9a-f-]{36}$/i.test(ticketId) || !req.body || !["open", "resolved"].includes(req.body.status)) {
    res.status(400).json({ error: "A valid ticket ID and support status are required." });
    return;
  }
  try {
    const ticket = await transitionMonetixSupport(ticketId, req.body.status);
    if (!ticket) {
      res.status(404).json({ error: "Support request was not found." });
      return;
    }
    res.json(ticket);
  } catch (error) {
    req.log.error({ err: error }, "Unable to update Monetix utility support status");
    res.status(503).json({ error: "Support status could not be updated." });
  }
});

export default router;
