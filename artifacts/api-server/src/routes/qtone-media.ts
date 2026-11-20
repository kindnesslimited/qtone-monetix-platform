import { and, eq, or } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { GetQtoneMediaParams } from "@workspace/api-zod";
import {
  db,
  qtoneContentTable,
  qtoneCreatorsTable,
  qtoneMediaAssetsTable,
  qtoneMemberProfilesTable,
} from "@workspace/db";
import { getQtoneUserId, isQtoneAdmin } from "../lib/qtone-auth";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { getQtonePreviewState } from "../lib/qtone-preview";
import { resolvePlatformMarket } from "../lib/platform-market";
import { QtoneObjectNotFoundError, QtoneObjectStorage } from "../lib/qtone-object-storage";

const router: IRouter = Router();
const storage = new QtoneObjectStorage();

function byteRange(header: string | undefined, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) return "invalid";
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) {
    return "invalid";
  }
  return { start, end: Math.min(end, size - 1) };
}

router.get("/qtone/media/:assetId", async (req, res): Promise<void> => {
  const parsed = GetQtoneMediaParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(404).json({ error: "Media not found." });
    return;
  }
  const userId = await getQtoneUserId(req);
  try {
    const [asset] = await db.select().from(qtoneMediaAssetsTable)
      .where(and(
        eq(qtoneMediaAssetsTable.id, parsed.data.assetId),
        eq(qtoneMediaAssetsTable.status, "ready"),
      ))
      .limit(1);
    if (!asset) {
      res.status(404).json({ error: "Media not found." });
      return;
    }

    const [linked] = await db.select({
      content: qtoneContentTable,
      creator: qtoneCreatorsTable,
    })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .where(or(
        eq(qtoneContentTable.mediaAssetId, asset.id),
        eq(qtoneContentTable.thumbnailAssetId, asset.id),
      ))
      .limit(1);

    const publicAvatar = asset.mediaKind === "image" && Boolean((await db.select({ id: qtoneCreatorsTable.id })
      .from(qtoneCreatorsTable)
      .where(and(
        eq(qtoneCreatorsTable.avatarUrl, `/api/qtone/media/${asset.id}`),
        eq(qtoneCreatorsTable.status, "active"),
      ))
      .limit(1))[0]);
    const privateMemberAvatar = Boolean(userId && asset.mediaKind === "image" && (await db.select({
      userId: qtoneMemberProfilesTable.userId,
    }).from(qtoneMemberProfilesTable).where(and(
      eq(qtoneMemberProfilesTable.userId, userId),
      eq(qtoneMemberProfilesTable.avatarUrl, `/api/qtone/media/${asset.id}`),
    )).limit(1))[0]);
    if (!linked && !publicAvatar && !privateMemberAvatar) {
      res.status(404).json({ error: "Media is not attached to available content." });
      return;
    }

    const publicThumbnail = Boolean(linked && asset.mediaKind === "thumbnail" &&
      linked.content.thumbnailAssetId === asset.id &&
      linked.content.status === "published" &&
      linked.creator.status === "active");
    const isOwner = Boolean(userId && userId === asset.ownerUserId);
    const isAdmin = userId ? await isQtoneAdmin(req) : false;
    const hasMemberAccess = Boolean(userId && await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req)));
    if (privateMemberAvatar && !isOwner && !isAdmin) {
      res.status(403).json({ error: "This profile photo is private to its account owner." });
      return;
    }
    if (!publicThumbnail && !publicAvatar && !isOwner && !isAdmin && !hasMemberAccess && !getQtonePreviewState(req)?.canPlay) {
      res.status(userId ? 403 : 401).json({
        error: resolvePlatformMarket(req) === "qtone"
          ? "Buy and receive any QTONE utility to access creator media for 30 days."
          : "Pay for Monetix 30-day access to view creator media.",
      });
      return;
    }
    if (linked && !publicThumbnail && !publicAvatar && linked.content.status !== "published" && !isOwner && !isAdmin) {
      res.status(403).json({ error: "This content is not available." });
      return;
    }

    const file = await storage.getFile(asset.objectPath);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size ?? asset.fileSize);
    const range = byteRange(req.header("range"), size);
    if (range === "invalid") {
      res.setHeader("Content-Range", `bytes */${size}`);
      res.status(416).end();
      return;
    }
    res.setHeader("Content-Type", asset.contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Content-Disposition", "inline; filename=\"qtone-media\"");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cache-Control", publicThumbnail || publicAvatar ? "public, max-age=300" : "private, no-store");
    if (range) {
      res.status(206);
      res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
      res.setHeader("Content-Length", String(range.end - range.start + 1));
      const stream = file.createReadStream({ start: range.start, end: range.end });
      stream.on("error", (error) => {
        req.log.error({ err: error, assetId: asset.id }, "QTONE media stream failed");
        if (!res.headersSent) res.status(500).end();
        else res.destroy(error);
      });
      stream.pipe(res);
      return;
    }
    res.setHeader("Content-Length", String(size));
    const stream = file.createReadStream();
    stream.on("error", (error) => {
      req.log.error({ err: error, assetId: asset.id }, "QTONE media stream failed");
      if (!res.headersSent) res.status(500).end();
      else res.destroy(error);
    });
    stream.pipe(res);
  } catch (error) {
    if (error instanceof QtoneObjectNotFoundError) {
      res.status(404).json({ error: "Media object not found." });
      return;
    }
    req.log.error({ err: error }, "Unable to serve QTONE media");
    res.status(503).json({ error: "Media is temporarily unavailable." });
  }
});

export default router;
