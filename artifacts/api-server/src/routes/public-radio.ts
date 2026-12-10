import { Router, type IRouter } from "express";
import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { pipeline } from "node:stream";
import { eq } from "drizzle-orm";
import { db, publishedRadioStationsTable } from "@workspace/db";
import {
  GetRadioAccessResponse, ListPublicRadioStationsResponse,
  GetPublishedRadioStationResponse, SavePublishedRadioStationBody,
  SavePublishedRadioStationResponse,
} from "@workspace/api-zod";
import { isMonetixAdmin, requireAdmin } from "../middlewares/requireAdmin";
import {
  getPublishedStation, publicStationConfig, getLiveStatus, getEfmLiveStatus,
  LIVE_STATION_SLUG, LIVE_STREAM_URL,
  EFM_STATION_SLUG, EFM_STREAM_URL, EFM_PUBLIC_STATION,
} from "../lib/live-radio";
import {
  PAID_RADIO_PRODUCTS,
  listenerMobileMoneyOptions,
  getActiveListenerSession,
  issueIcecastProof,
  issueFreeSiteIcecastProof,
  issuePlatformMemberIcecastProof,
  listenerSessionById,
} from "../lib/paid-radio";
import { allowedFreeListenerDomain } from "../lib/radio-free-sites";
import { approvedOwnerApplications } from "../middlewares/requireRadioOwner";
import { getQtonePlaybackDeadline } from "../lib/qtone-preview";
import { resolvePlatformMarket } from "../lib/platform-market";
import { monetixMemberPassExpiry } from "../lib/monetix-radio-access";
import { verifyBbRadioGrant } from "../lib/bb-radio-partner";
import { directRadioOrigin } from "../lib/direct-radio";
import { getQtoneUserId, isQtoneAdmin } from "../lib/qtone-auth";
import { qtoneRadioDeadline } from "../lib/qtone-radio-access";

const router: IRouter = Router();
const activeRelays = new Set<() => void>();
const MAX_RELAYS = 100;
const PUBLIC_STREAM_URLS: Record<string, string> = {
  [LIVE_STATION_SLUG]: LIVE_STREAM_URL,
  [EFM_STATION_SLUG]: EFM_STREAM_URL,
};

router.get("/radio/access", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { applications } = await approvedOwnerApplications(req);
    res.json(GetRadioAccessResponse.parse({
      isAdmin: await isMonetixAdmin(req),
      isOwner: applications.length > 0,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to check Monetix access");
    res.status(503).json({ error: "Could not verify access. Please retry." });
  }
});

router.get("/radio/public/stations", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const station = await getPublishedStation();
  const stations: unknown[] = [];
  if (station.enabled) {
    const mobileMoney = await listenerMobileMoneyOptions(PAID_RADIO_PRODUCTS[LIVE_STATION_SLUG]);
    const { enabled: _enabled, ...config } = publicStationConfig(station);
    stations.push({
      ...config,
      streamUrl: `/api/radio/public/stations/${station.slug}/stream`,
      price: PAID_RADIO_PRODUCTS[LIVE_STATION_SLUG].amount,
      currency: PAID_RADIO_PRODUCTS[LIVE_STATION_SLUG].currency,
      accessDays: 30,
      paymentMethod: PAID_RADIO_PRODUCTS[LIVE_STATION_SLUG].collectionMethod,
      checkoutEnabled: mobileMoney.besoftAvailable || mobileMoney.mopayAvailable,
      mopayAvailable: mobileMoney.mopayAvailable,
      besoftAvailable: mobileMoney.besoftAvailable,
      ...await getLiveStatus("/live.mp3"),
    });
  }
  const { enabled: _efmEnabled, ...efmConfig } = EFM_PUBLIC_STATION;
  const efmMobileMoney = await listenerMobileMoneyOptions(PAID_RADIO_PRODUCTS[EFM_STATION_SLUG]);
  stations.push({
    ...efmConfig,
    streamUrl: `/api/radio/public/stations/${EFM_STATION_SLUG}/stream`,
    price: PAID_RADIO_PRODUCTS[EFM_STATION_SLUG].amount,
    currency: PAID_RADIO_PRODUCTS[EFM_STATION_SLUG].currency,
    accessDays: 30,
    paymentMethod: PAID_RADIO_PRODUCTS[EFM_STATION_SLUG].collectionMethod,
    checkoutEnabled: efmMobileMoney.besoftAvailable || efmMobileMoney.mopayAvailable,
    mopayAvailable: efmMobileMoney.mopayAvailable,
    besoftAvailable: efmMobileMoney.besoftAvailable,
    ...await getEfmLiveStatus(),
  });
  res.json(ListPublicRadioStationsResponse.parse(stations));
});

// This fixed-origin relay lets HTTPS visitors hear the configured Icecast sources.
// It accepts no user-supplied URL, password, mountpoint, or request headers.
router.get(["/radio/public/stations/:slug/stream", "/qtone/radio/stations/:slug/stream"], async (req, res): Promise<void> => {
  const platformPlayback = req.path.startsWith("/qtone/radio/");
  // Legacy stations remain available on Monetix. QTONE may also relay the
  // Rwanda station shown on its creator profiles, under the same preview and
  // paid-access checks below; Tanzania stations must not cross into QTONE.
  if (platformPlayback && resolvePlatformMarket(req) === "qtone" &&
    PAID_RADIO_PRODUCTS[req.params.slug as keyof typeof PAID_RADIO_PRODUCTS]?.country !== "RW") {
    res.status(404).json({ error: "Station not found on this platform." });
    return;
  }
  const platformDeadline = platformPlayback ? await qtoneRadioDeadline({
    market: resolvePlatformMarket(req),
    existingDeadline: getQtonePlaybackDeadline(req),
    userId: () => getQtoneUserId(req),
    isAdmin: () => isQtoneAdmin(req),
  }) : null;
  if (platformPlayback && !platformDeadline) {
    res.setHeader("Cache-Control", "no-store");
    res.status(401).json({ error: "Your preview has ended. Activate member access to keep listening." });
    return;
  }
  const slug = req.params.slug;
  if (typeof slug !== "string") {
    res.status(404).json({ error: "Station not found." });
    return;
  }
  const upstreamUrl = PUBLIC_STREAM_URLS[slug];
  if (!upstreamUrl) {
    res.status(404).json({ error: "Station not found." });
    return;
  }
  const product = PAID_RADIO_PRODUCTS[slug as keyof typeof PAID_RADIO_PRODUCTS];
  if (!product) {
    res.status(403).json({ error: "Paid access is not configured for this station." });
    return;
  }
  const websiteGrant = platformPlayback
    ? { status: "none" as const }
    : verifyBbRadioGrant(req.get("authorization"), slug);
  if (websiteGrant.status === "invalid" || websiteGrant.status === "unavailable") {
    res.setHeader("Cache-Control", "no-store");
    res.status(websiteGrant.status === "unavailable" ? 503 : 401).json({
      error: websiteGrant.status === "unavailable"
        ? "B&B website radio authorization is not configured."
        : "B&B website authorization is invalid or expired.",
    });
    return;
  }
  const websiteGrantExpiry = websiteGrant.status === "authorized" ? websiteGrant.expiresAt : null;
  const freeSiteDomain = platformPlayback ? null : allowedFreeListenerDomain(
    slug,
    req.get("origin"),
    req.get("referer"),
  );
  let session = null;
  if (!freeSiteDomain && !platformPlayback && !websiteGrantExpiry) {
    try {
      session = await getActiveListenerSession(req.headers.cookie, slug);
    } catch (error) {
      req.log.error({ err: error }, "Unable to verify paid radio access");
      res.status(503).json({ error: "Paid listening access could not be verified. Please retry." });
      return;
    }
  }
  let memberPassExpiry: Date | null = null;
  if (!session && !freeSiteDomain && !platformDeadline && !websiteGrantExpiry) {
    try {
      memberPassExpiry = await monetixMemberPassExpiry(req, slug);
    } catch (error) {
      req.log.error({ err: error }, "Unable to verify paid radio access");
      res.status(503).json({ error: "Paid listening access could not be verified. Please retry." });
      return;
    }
  }
  const platformMemberExpiry = platformDeadline ?? memberPassExpiry ?? websiteGrantExpiry;
  if (!session && !freeSiteDomain && !platformMemberExpiry) {
    res.setHeader("Cache-Control", "no-store");
    res.status(401).json({
      error: slug === LIVE_STATION_SLUG
        ? "A current Monetix pass or paid B&B station code is required. Open B&B in the Monetix app to listen."
        : "A paid listening code is required for this station.",
    });
    return;
  }
  if (slug === LIVE_STATION_SLUG) {
    const station = await getPublishedStation();
    if (!station.enabled) {
      res.status(404).json({ error: "Station is not published." });
      return;
    }
  }
  req.setTimeout(0);
  res.setTimeout(0);
  const mount = slug === LIVE_STATION_SLUG ? "/live.mp3" : "/efm.mp3";
  const memberUserId = memberPassExpiry ? await getQtoneUserId(req) : null;
  if (memberPassExpiry && !memberUserId) {
    res.status(401).json({ error: "Please sign in again to listen." });
    return;
  }
  const proof = platformMemberExpiry
    ? issuePlatformMemberIcecastProof(slug, mount, platformMemberExpiry, memberUserId ?? undefined)
    : freeSiteDomain
    ? issueFreeSiteIcecastProof(slug, mount, freeSiteDomain)
    : issueIcecastProof(session!, mount);
  // B&B's authenticated backend was given a 200 audio/mpeg contract, with
  // redirect:"error". Only browser playback may use the gateway redirect.
  const directOrigin = await directRadioOrigin({
    allowRedirect: websiteGrant.status !== "authorized",
  });
  if (directOrigin) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.redirect(302, `${directOrigin}/stream/${encodeURIComponent(slug)}?proof=${encodeURIComponent(proof)}`);
    return;
  }
  if (activeRelays.size >= MAX_RELAYS) {
    res.setHeader("Retry-After", "30");
    res.status(503).json({ error: "Listener capacity reached. Please try again shortly." });
    return;
  }
  let checkTimer: NodeJS.Timeout | undefined;
  let stopRelay = () => {};
  const upstreamHeaders: Record<string, string> = {
    "User-Agent": "Monetix-Radio-Relay/1.0",
    Accept: "audio/mpeg",
  };
  // B&B's own Icecast origin checks Monetix's short-lived listener proof.
  // EFM's public playback endpoint is explicitly unauthenticated.
  if (slug === LIVE_STATION_SLUG) {
    upstreamHeaders.Authorization = `Basic ${Buffer.from(`monetix:${proof}`).toString("base64")}`;
  }
  const upstreamOptions = {
    headers: upstreamHeaders,
    timeout: 12_000,
  };
  const relayStartedAt = Date.now();
  let upstreamEnded = false;
  let serverStopped = false;
  const handleAudio = (audio: import("node:http").IncomingMessage) => {
    upstream.setTimeout(0);
    if (res.destroyed) { audio.destroy(); return; }
    if (audio.statusCode !== 200) {
      audio.resume();
      res.status(503).json({ error: "The studio is not broadcasting right now. Please retry." });
      return;
    }
    audio.once("end", () => { upstreamEnded = true; });
    res.status(200).set({
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      "X-Accel-Buffering": "no",
      "Accept-Ranges": "none",
    });
    res.flushHeaders();
    pipeline(audio, res, (error) => {
      if (error && !res.destroyed) res.destroy();
    });
  };
  const upstreamUrlObject = new URL(upstreamUrl);
  if (upstreamUrlObject.protocol !== "http:" && upstreamUrlObject.protocol !== "https:") {
    res.status(500).json({ error: "Unsupported radio source protocol." });
    return;
  }
  const upstream = upstreamUrlObject.protocol === "https:"
    ? httpsGet(upstreamUrlObject, upstreamOptions, handleAudio)
    : httpGet(upstreamUrlObject, upstreamOptions, handleAudio);
  stopRelay = () => {
    serverStopped = true;
    if (checkTimer) clearInterval(checkTimer);
    upstream.destroy();
    if (!res.destroyed) res.end();
  };
  activeRelays.add(stopRelay);
  if (platformMemberExpiry) {
    checkTimer = setInterval(() => {
      if (Date.now() >= platformMemberExpiry.getTime()) stopRelay();
    }, 1000);
    checkTimer.unref();
  } else if (session) {
    checkTimer = setInterval(() => {
      void listenerSessionById(session!.id, slug).then((current) => {
        if (!current) stopRelay();
      }).catch(() => stopRelay());
    }, 7_000);
    checkTimer.unref();
  }
  res.once("close", () => {
    req.log.info({ station: slug, elapsedMs: Date.now() - relayStartedAt, upstreamEnded, serverStopped },
      "Radio relay closed");
    activeRelays.delete(stopRelay);
    if (checkTimer) clearInterval(checkTimer);
    upstream.destroy();
  });
  upstream.once("timeout", () => upstream.destroy(new Error("Studio connection timed out")));
  upstream.once("error", (error) => {
    if (res.destroyed) return;
    req.log.warn({ err: error }, "Radio source connection ended");
    if (!res.headersSent) res.status(503).json({ error: "Cannot reach the studio. Please retry." });
    else res.end();
  });
});

router.get("/radio/published-station", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetPublishedRadioStationResponse.parse(publicStationConfig(await getPublishedStation())));
});

router.put("/radio/published-station", requireAdmin, async (req, res): Promise<void> => {
  const parsed = SavePublishedRadioStationBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.stationName.trim()) {
    res.status(400).json({ error: "Enter a station name and valid public settings." });
    return;
  }
  await getPublishedStation();
  const [station] = await db.update(publishedRadioStationsTable).set({
    stationName: parsed.data.stationName.trim(),
    description: parsed.data.description.trim(),
    frequency: parsed.data.frequency.trim(),
    enabled: parsed.data.enabled,
  }).where(eq(publishedRadioStationsTable.slug, LIVE_STATION_SLUG)).returning();
  if (!station) throw new Error("Published station was not found during update");
  if (!station.enabled) for (const stop of activeRelays) stop();
  res.json(SavePublishedRadioStationResponse.parse(publicStationConfig(station)));
});

export default router;
