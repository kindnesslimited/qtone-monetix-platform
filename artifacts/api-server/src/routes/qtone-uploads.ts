import { and, eq, lt, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CompleteQtoneUploadParams,
  CompleteQtoneUploadResponse,
  RequestQtoneUploadUrlBody,
  RequestQtoneUploadUrlResponse,
} from "@workspace/api-zod";
import { db, qtoneMediaAssetsTable } from "@workspace/db";
import { getQtoneUserId, requireQtoneCreator } from "../lib/qtone-auth";
import { QtoneObjectNotFoundError, QtoneObjectStorage } from "../lib/qtone-object-storage";

const router: IRouter = Router();
const storage = new QtoneObjectStorage();
const MAX_FILE_BYTES: Record<string, number> = {
  video: 2 * 1024 * 1024 * 1024,
  short_video: 2 * 1024 * 1024 * 1024,
  audio: 250 * 1024 * 1024,
  image: 25 * 1024 * 1024,
  thumbnail: 10 * 1024 * 1024,
};
const ACCEPTED_MIME: Record<string, Set<string>> = {
  video: new Set(["video/mp4", "video/webm"]),
  short_video: new Set(["video/mp4", "video/webm"]),
  audio: new Set(["audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/webm"]),
  image: new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]),
  thumbnail: new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]),
};
const CREATOR_QUOTA_BYTES = 20 * 1024 * 1024 * 1024;

router.post("/qtone/uploads/request-url", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  const parsed = RequestQtoneUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid upload details." });
    return;
  }
  const body = parsed.data;
  const mimeType = body.contentType.toLowerCase().split(";")[0].trim();
  const maxFileBytes = MAX_FILE_BYTES[body.mediaKind];
  if (body.fileSize > maxFileBytes || !ACCEPTED_MIME[body.mediaKind].has(mimeType)) {
    res.status(400).json({
      error: `This ${body.mediaKind} file type or size is not supported. Choose a supported media format within the upload limit.`,
    });
    return;
  }

  try {
    await db.update(qtoneMediaAssetsTable)
      .set({ status: "failed", updatedAt: new Date() })
      .where(and(
        eq(qtoneMediaAssetsTable.ownerUserId, userId),
        eq(qtoneMediaAssetsTable.status, "pending"),
        lt(qtoneMediaAssetsTable.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
      ));
    const [usage] = await db.select({
      bytes: sql<number>`coalesce(sum(${qtoneMediaAssetsTable.fileSize}), 0)`,
    }).from(qtoneMediaAssetsTable).where(and(
      eq(qtoneMediaAssetsTable.ownerUserId, userId),
      or(
        eq(qtoneMediaAssetsTable.status, "ready"),
        eq(qtoneMediaAssetsTable.status, "pending"),
      ),
    ));
    if (Number(usage?.bytes ?? 0) + body.fileSize > CREATOR_QUOTA_BYTES) {
      res.status(400).json({ error: "This upload would exceed the initial 20 GiB creator storage limit." });
      return;
    }

    const { uploadUrl, objectPath } = await storage.createUpload();
    const cleanName = body.fileName
      .replace(/[\/\\\u0000-\u001f\u007f]/g, "_")
      .trim()
      .slice(0, 255) || "qtone-media";
    const [asset] = await db.insert(qtoneMediaAssetsTable).values({
      ownerUserId: userId,
      fileName: cleanName,
      fileSize: body.fileSize,
      contentType: mimeType,
      mediaKind: body.mediaKind,
      objectPath,
      status: "pending",
    }).returning({ id: qtoneMediaAssetsTable.id });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(RequestQtoneUploadUrlResponse.parse({
      assetId: asset.id,
      uploadUrl,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to create QTONE upload URL");
    res.status(503).json({ error: "Secure upload storage is temporarily unavailable." });
  }
});

router.post("/qtone/uploads/:assetId/complete", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  const parsed = CompleteQtoneUploadParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid upload identifier." });
    return;
  }
  try {
    const [asset] = await db.select().from(qtoneMediaAssetsTable)
      .where(and(
        eq(qtoneMediaAssetsTable.id, parsed.data.assetId),
        eq(qtoneMediaAssetsTable.ownerUserId, userId),
      ))
      .limit(1);
    if (!asset) {
      res.status(404).json({ error: "Upload not found." });
      return;
    }
    if (asset.status === "ready") {
      res.json(CompleteQtoneUploadResponse.parse(asset));
      return;
    }
    if (asset.status !== "pending") {
      res.status(400).json({ error: "This upload cannot be completed. Start a new upload." });
      return;
    }
    const file = await storage.getFile(asset.objectPath);
    const [metadata] = await file.getMetadata();
    const actualSize = Number(metadata.size ?? 0);
    const actualType = String(metadata.contentType ?? "").toLowerCase().split(";")[0].trim();
    if (actualSize !== asset.fileSize || actualType !== asset.contentType) {
      await storage.deleteFile(asset.objectPath).catch((error) => {
        req.log.error({ err: error, assetId: asset.id }, "Unable to remove invalid QTONE upload");
      });
      await db.update(qtoneMediaAssetsTable)
        .set({ status: "failed", updatedAt: new Date() })
        .where(eq(qtoneMediaAssetsTable.id, asset.id));
      res.status(400).json({ error: "Uploaded file size or media type did not match the upload request." });
      return;
    }
    const [ready] = await db.update(qtoneMediaAssetsTable)
      .set({ status: "ready", updatedAt: new Date() })
      .where(eq(qtoneMediaAssetsTable.id, asset.id))
      .returning();
    res.setHeader("Cache-Control", "private, no-store");
    res.json(CompleteQtoneUploadResponse.parse(ready));
  } catch (error) {
    if (error instanceof QtoneObjectNotFoundError) {
      res.status(404).json({ error: "The uploaded file was not found in storage." });
      return;
    }
    req.log.error({ err: error }, "Unable to verify QTONE upload");
    res.status(503).json({ error: "Upload verification failed. Please retry." });
  }
});

export default router;
