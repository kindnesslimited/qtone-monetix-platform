import { Router, type IRouter, type Request, type Response } from "express";
import {
  AuthorizeIcecastListenerBody,
  CreateListenerCheckoutBody,
  CreateListenerCheckoutParams,
  CreateListenerCheckoutResponse,
  GetListenerAccessQueryParams,
  GetListenerAccessResponse,
  GetListenerCheckoutParams,
  GetListenerCheckoutResponse,
  LogoutListenerAccessResponse,
  RequestListenerAccessRecoveryBody,
  RequestListenerAccessRecoveryResponse,
  RedeemListenerAccessBody,
  RedeemListenerAccessResponse,
  VerifyListenerAccessRecoveryBody,
  VerifyListenerAccessRecoveryResponse,
} from "@workspace/api-zod";
import {
  PAID_RADIO_PRODUCTS,
  getActiveListenerSession,
  getListenerCheckout,
  paidRadioCookieMaxAge,
  paidRadioCookieNames,
  readCookie,
  accessCodeRateLimitSubject,
  redeemListenerAccess,
  revokeListenerCookie,
  verifyIcecastProof,
  createListenerPurchase,
  rateLimitSubject,
  listenerRecoveryRateLimitSubject,
} from "../lib/paid-radio";
import { monetixMemberPassExpiry } from "../lib/monetix-radio-access";
import {
  createListenerRecoveryChallenge,
  verifyListenerRecoveryChallenge,
} from "../lib/listener-recovery";
import { sendListenerAccessRecoveryCode } from "../lib/email-notifications";

const router: IRouter = Router();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const rateBuckets = new Map<string, { count: number; expiresAt: number }>();

function sameOrigin(req: Request): boolean {
  const origin = req.get("origin");
  if (!origin) return req.get("sec-fetch-site") !== "cross-site";
  try {
    return new URL(origin).host === req.get("host");
  } catch {
    return false;
  }
}

function allowAttempts(key: string, limit: number): boolean {
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [bucketKey, bucket] of rateBuckets) {
      if (bucket.expiresAt <= now) rateBuckets.delete(bucketKey);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.expiresAt <= now) {
    rateBuckets.set(key, { count: 1, expiresAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

function setPrivateCookie(
  res: Response,
  name: string,
  value: string,
  expiresAt: Date,
): void {
  res.cookie(name, value, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/api/radio/public",
    expires: expiresAt,
  });
}

router.post("/radio/public/stations/:slug/checkout", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  const params = CreateListenerCheckoutParams.safeParse(req.params);
  const body = CreateListenerCheckoutBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Enter a valid mobile-money number." });
    return;
  }
  if (!allowAttempts("checkout:global", 500) ||
      !allowAttempts(`checkout:${rateLimitSubject(body.data.payerMsisdn)}`, 6)) {
    res.status(429).json({ error: "Too many checkout attempts. Try again later." });
    return;
  }
  try {
    const result = await createListenerPurchase({
      slug: params.data.slug,
      payerMsisdn: body.data.payerMsisdn,
      payerEmail: body.data.payerEmail,
      idempotencyKey: body.data.idempotencyKey,
      provider: body.data.provider,
    });
    setPrivateCookie(
      res,
      paidRadioCookieNames.checkout,
      result.receiptToken,
      new Date(Date.now() + paidRadioCookieMaxAge.checkout),
    );
    res.status(201).json(CreateListenerCheckoutResponse.parse(result.checkout));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Checkout could not be started.";
    res.status(message.includes("number") ? 400 : 409).json({ error: message });
  }
});

router.post("/radio/public/access-recovery", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  const body = RequestListenerAccessRecoveryBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Enter the email and mobile-money number used for payment." });
    return;
  }
  const email = body.data.email.trim().toLowerCase();
  if (!allowAttempts("recovery:start:global", 100) ||
      !allowAttempts(`recovery:start:${listenerRecoveryRateLimitSubject(email)}`, 3)) {
    res.status(429).json({ error: "Too many verification requests. Try again later." });
    return;
  }

  const challenge = await createListenerRecoveryChallenge(email, body.data.payerMsisdn);
  if (!challenge) {
    res.status(400).json({ error: "Enter the international mobile-money number used for payment." });
    return;
  }
  try {
    await sendListenerAccessRecoveryCode(email, challenge.otpCode);
  } catch (error) {
    req.log.error(
      { errorType: error instanceof Error ? error.name : "Unknown" },
      "Listener access recovery email could not be delivered",
    );
    res.status(503).json({ error: "Email delivery is temporarily unavailable. Please try again later." });
    return;
  }
  res.status(202).json(RequestListenerAccessRecoveryResponse.parse({
    challengeId: challenge.challengeId,
    message: "A six-digit verification code was sent to that email address. It expires in 10 minutes.",
  }));
});

router.post("/radio/public/access-recovery/verify", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  const body = VerifyListenerAccessRecoveryBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Enter the six-digit email verification code." });
    return;
  }
  if (!allowAttempts("recovery:verify:global", 1000)) {
    res.status(429).json({ error: "Too many verification attempts. Try again later." });
    return;
  }
  const result = await verifyListenerRecoveryChallenge(
    body.data.challengeId,
    body.data.email,
    body.data.payerMsisdn,
    body.data.otpCode,
  );
  if (!result) {
    res.status(400).json({ error: "That verification code is invalid, expired, or already used." });
    return;
  }
  res.json(VerifyListenerAccessRecoveryResponse.parse(result));
});

router.get("/radio/public/checkouts/:id", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const params = GetListenerCheckoutParams.safeParse(req.params);
  if (!params.success) {
    res.status(404).json({ error: "Checkout not found." });
    return;
  }
  const receipt = readCookie(req.headers.cookie, paidRadioCookieNames.checkout);
  if (!receipt) {
    res.status(401).json({ error: "Checkout receipt is required." });
    return;
  }
  const checkout = await getListenerCheckout(params.data.id, receipt);
  if (!checkout) {
    res.status(404).json({ error: "Checkout not found." });
    return;
  }
  res.json(GetListenerCheckoutResponse.parse(checkout));
});

router.get("/radio/public/access", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const query = GetListenerAccessQueryParams.safeParse(req.query);
  if (!query.success || !PAID_RADIO_PRODUCTS[query.data.stationSlug as keyof typeof PAID_RADIO_PRODUCTS]) {
    res.status(400).json({ error: "Choose a valid station." });
    return;
  }
  try {
    const session = await getActiveListenerSession(req.headers.cookie, query.data.stationSlug);
    const memberPassExpiry = session ? null : await monetixMemberPassExpiry(req, query.data.stationSlug);
    res.json(GetListenerAccessResponse.parse({
      authorized: !!session || !!memberPassExpiry,
      stationSlug: query.data.stationSlug,
      expiresAt: memberPassExpiry ?? session?.expiresAt ?? null,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify paid radio access");
    res.status(503).json({ error: "Paid listening access could not be verified. Please retry." });
  }
});

router.post("/radio/public/access", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  const body = RedeemListenerAccessBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Enter a valid station and listening code." });
    return;
  }
  if (!allowAttempts("redeem:global", 1000) ||
      !allowAttempts(accessCodeRateLimitSubject(body.data.stationSlug, body.data.accessCode), 8)) {
    res.status(429).json({ error: "Too many code attempts. Wait 15 minutes before trying again." });
    return;
  }
  const result = await redeemListenerAccess(body.data.stationSlug, body.data.accessCode);
  if (!result) {
    res.status(401).json({ error: "That code is invalid or its 30-day access has expired." });
    return;
  }
  setPrivateCookie(res, paidRadioCookieNames.listener, result.cookie, result.expiresAt);
  res.json(RedeemListenerAccessResponse.parse({
    authorized: true,
    stationSlug: body.data.stationSlug,
    expiresAt: result.expiresAt,
  }));
});

router.post("/radio/public/access/logout", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  const token = readCookie(req.headers.cookie, paidRadioCookieNames.listener);
  await revokeListenerCookie(token);
  res.clearCookie(paidRadioCookieNames.listener, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/api/radio/public",
  });
  res.json(LogoutListenerAccessResponse.parse({ sessionEnded: true }));
});

// Icecast calls this endpoint only when a listener attaches to an authenticated mount.
// The HMAC proof is minted by this API after the paid session cookie is checked.
router.get("/radio/icecast/auth", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ directStreamProtocol: 1 });
});
router.post("/radio/icecast/auth", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const body = AuthorizeIcecastListenerBody.safeParse(req.body);
  if (!body.success || body.data.action !== "listener_add") {
    res.status(403).setHeader("Icecast-Auth-Message", "Monetix paid listening required.");
    res.end();
    return;
  }
  const seconds = await verifyIcecastProof({
    mount: body.data.mount,
    user: body.data.user,
    pass: body.data.pass,
  }, req.query.continuation === "true");
  if (!seconds) {
    res.status(403).setHeader("Icecast-Auth-Message", "Monetix paid listening required.");
    res.end();
    return;
  }
  res.setHeader("Icecast-Auth-User", "1");
  res.setHeader("Icecast-Auth-Timelimit", String(seconds));
  res.status(200).end();
});

export default router;
