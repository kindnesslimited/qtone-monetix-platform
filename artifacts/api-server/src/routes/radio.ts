import { randomBytes, scryptSync } from "node:crypto";
import { and, asc, eq, or, sql } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import { Router, type IRouter, type Request, type RequestHandler } from "express";
import {
  CreateRadioStationBody,
  CreateRadioStationResponse,
  DeleteRadioStationParams,
  GetRadioDashboardResponse,
  GetRadioServerConfigResponse,
  GetRadioStationParams,
  GetRadioStationResponse,
  ListRadioStationsResponse,
  RotateRadioStationPasswordParams,
  RotateRadioStationPasswordResponse,
  SaveRadioServerConfigBody,
  SaveRadioServerConfigResponse,
  UpdateRadioStationBody,
  UpdateRadioStationParams,
  UpdateRadioStationResponse,
} from "@workspace/api-zod";
import {
  db,
  radioServerConfigsTable,
  radioStationsTable,
} from "@workspace/db";
import { isMonetixAdmin } from "../middlewares/requireAdmin";
import {
  getQtoneCreatorForUser,
  getQtoneUserId,
  getVerifiedQtoneEmail,
} from "../lib/qtone-auth";
import { isCountryInPlatformMarket, resolvePlatformMarket } from "../lib/platform-market";

const router: IRouter = Router();
type RadioAccess = { ownerId: string; email: string | null; isAdmin: boolean };
const radioAccessByRequest = new WeakMap<Request, RadioAccess>();

const requireRadioManagementAccess: RequestHandler = async (req, res, next) => {
  try {
    const clerkUserId = getAuth(req).userId;
    if (clerkUserId && await isMonetixAdmin(req)) {
      radioAccessByRequest.set(req, { ownerId: clerkUserId, email: null, isAdmin: true });
      next();
      return;
    }

    const qtoneUserId = await getQtoneUserId(req);
    if (!qtoneUserId) {
      res.status(401).json({ error: "Sign in with your creator account to manage a radio station." });
      return;
    }
    const creator = await getQtoneCreatorForUser(qtoneUserId);
    if (!creator || creator.status !== "active" ||
      !isCountryInPlatformMarket(resolvePlatformMarket(req), creator.countryCode)) {
      res.status(403).json({ error: "An active creator profile in this platform’s country market is required." });
      return;
    }
    const email = await getVerifiedQtoneEmail(qtoneUserId);
    if (!email) {
      res.status(403).json({ error: "Verify your account email before linking a radio profile." });
      return;
    }
    radioAccessByRequest.set(req, { ownerId: `qtone:${qtoneUserId}`, email, isAdmin: false });
    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify radio management access");
    res.status(503).json({ error: "Radio access could not be verified. Please retry." });
  }
};

router.use(requireRadioManagementAccess);

function radioAccess(req: Request): RadioAccess {
  const access = radioAccessByRequest.get(req);
  if (!access) throw new Error("Radio access middleware did not set its scope.");
  return access;
}

function ownerId(req: Request): string {
  return radioAccess(req).ownerId;
}

function stationScope(req: Request, stationId?: string) {
  const access = radioAccess(req);
  const ownerScope = access.isAdmin
    ? undefined
    : or(
        eq(radioStationsTable.ownerId, access.ownerId),
        sql`lower(${radioStationsTable.customerEmail}) = ${access.email}`,
      );
  return stationId
    ? and(eq(radioStationsTable.id, stationId), ownerScope)
    : ownerScope;
}

function safeStation(
  station: typeof radioStationsTable.$inferSelect,
): Omit<typeof station, "sourcePasswordHash"> {
  const { sourcePasswordHash: _sourcePasswordHash, ...publicStation } = station;
  return publicStation;
}

function newSourcePassword(): string {
  return randomBytes(18).toString("base64url");
}

function hashSourcePassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(password, salt, 64).toString("hex")}`;
}

async function createStationPassword(req: Request, stationId: string) {
  const password = newSourcePassword();
  const [station] = await db
    .update(radioStationsTable)
    .set({ sourcePasswordHash: hashSourcePassword(password) })
    .where(stationScope(req, stationId))
    .returning();

  return station ? { station: safeStation(station), sourcePassword: password } : null;
}

router.get("/radio/dashboard", async (req, res): Promise<void> => {
  const owner = ownerId(req);
  const stations = await db
    .select({ enabled: radioStationsTable.enabled })
    .from(radioStationsTable)
    .where(stationScope(req));
  const [config] = await db
    .select({ ownerId: radioServerConfigsTable.ownerId })
    .from(radioServerConfigsTable)
    .where(eq(radioServerConfigsTable.ownerId, owner))
    .limit(1);

  res.json(
    GetRadioDashboardResponse.parse({
      stationCount: stations.length,
      enabledCount: stations.filter((station) => station.enabled).length,
      serverConfigured: Boolean(config),
      setupRequiredCount: config ? 0 : stations.length,
    }),
  );
});

router.get("/radio/server-config", async (req, res): Promise<void> => {
  const owner = ownerId(req);
  const [config] = await db
    .select()
    .from(radioServerConfigsTable)
    .where(eq(radioServerConfigsTable.ownerId, owner))
    .limit(1);

  res.json(
    GetRadioServerConfigResponse.parse(
      config
        ? { ...config, configured: true }
        : {
            configured: false,
            protocol: null,
            serverHost: null,
            sourcePort: null,
            playerBaseUrl: null,
            verified: false,
          },
    ),
  );
});

router.put("/radio/server-config", async (req, res): Promise<void> => {
  const parsed = SaveRadioServerConfigBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const owner = ownerId(req);
  const [config] = await db
    .insert(radioServerConfigsTable)
    .values({
      ownerId: owner,
      protocol: parsed.data.protocol,
      serverHost: parsed.data.serverHost.trim(),
      sourcePort: parsed.data.sourcePort,
      playerBaseUrl: parsed.data.playerBaseUrl?.trim() || null,
      verified: false,
    })
    .onConflictDoUpdate({
      target: radioServerConfigsTable.ownerId,
      set: {
        protocol: parsed.data.protocol,
        serverHost: parsed.data.serverHost.trim(),
        sourcePort: parsed.data.sourcePort,
        playerBaseUrl: parsed.data.playerBaseUrl?.trim() || null,
        verified: false,
        updatedAt: new Date(),
      },
    })
    .returning();

  res.json(
    SaveRadioServerConfigResponse.parse({ ...config, configured: true }),
  );
});

router.get("/radio/stations", async (req, res): Promise<void> => {
  const stations = await db
    .select()
    .from(radioStationsTable)
    .where(stationScope(req))
    .orderBy(asc(radioStationsTable.createdAt));

  res.json(ListRadioStationsResponse.parse(stations.map(safeStation)));
});

router.post("/radio/stations", async (req, res): Promise<void> => {
  const parsed = CreateRadioStationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const password = newSourcePassword();
  const djUsername = `dj_${randomBytes(5).toString("hex")}`;
  const [station] = await db
    .insert(radioStationsTable)
    .values({
      ownerId: ownerId(req),
      customerName: parsed.data.customerName.trim(),
      customerEmail: radioAccess(req).isAdmin
        ? parsed.data.customerEmail?.trim() || null
        : radioAccess(req).email,
      stationName: parsed.data.stationName.trim(),
      djUsername,
      sourcePasswordHash: hashSourcePassword(password),
    })
    .returning();

  res.status(201).json(
    CreateRadioStationResponse.parse({
      station: safeStation(station),
      sourcePassword: password,
    }),
  );
});

router.get("/radio/stations/:stationId", async (req, res): Promise<void> => {
  const params = GetRadioStationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [station] = await db
    .select()
    .from(radioStationsTable)
    .where(
      and(
        eq(radioStationsTable.id, params.data.stationId),
        stationScope(req),
      ),
    )
    .limit(1);

  if (!station) {
    res.status(404).json({ error: "Station not found." });
    return;
  }

  res.json(GetRadioStationResponse.parse(safeStation(station)));
});

router.patch("/radio/stations/:stationId", async (req, res): Promise<void> => {
  const params = UpdateRadioStationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateRadioStationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const access = radioAccess(req);
  if (!access.isAdmin && parsed.data.customerEmail !== undefined &&
    parsed.data.customerEmail?.trim().toLowerCase() !== access.email) {
    res.status(403).json({ error: "The linked station contact email cannot be changed from this account." });
    return;
  }

  const [station] = await db
    .update(radioStationsTable)
    .set({
      ...parsed.data,
      customerName: parsed.data.customerName?.trim(),
      customerEmail:
        parsed.data.customerEmail === undefined
          ? undefined
          : parsed.data.customerEmail?.trim() || null,
      stationName: parsed.data.stationName?.trim(),
      updatedAt: new Date(),
    })
    .where(
      stationScope(req, params.data.stationId),
    )
    .returning();

  if (!station) {
    res.status(404).json({ error: "Station not found." });
    return;
  }

  res.json(UpdateRadioStationResponse.parse(safeStation(station)));
});

router.delete("/radio/stations/:stationId", async (req, res): Promise<void> => {
  const params = DeleteRadioStationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [station] = await db
    .delete(radioStationsTable)
    .where(
      stationScope(req, params.data.stationId),
    )
    .returning({ id: radioStationsTable.id });

  if (!station) {
    res.status(404).json({ error: "Station not found." });
    return;
  }

  res.sendStatus(204);
});

router.post(
  "/radio/stations/:stationId/rotate-password",
  async (req, res): Promise<void> => {
    const params = RotateRadioStationPasswordParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const result = await createStationPassword(req, params.data.stationId);
    if (!result) {
      res.status(404).json({ error: "Station not found." });
      return;
    }

    res.json(RotateRadioStationPasswordResponse.parse(result));
  },
);

export default router;
