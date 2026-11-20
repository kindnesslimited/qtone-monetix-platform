import { Router, type IRouter } from "express";
import { pipeline } from "node:stream/promises";
import { brochureObject, brochureTypes } from "../lib/brochure-assets";

const router: IRouter = Router();

// Public, curated assets only; no user media paths or bucket names are accepted.
router.get("/brochures/:brand/:filename", async (req, res) => {
  try {
    const { brand, filename } = req.params;
    const file = brochureObject(brand, filename);
    if (!file) { res.status(404).json({ error: "Brochure not found." }); return; }
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    const mime = brochureTypes[filename.split(".").pop()!];
    res.set({
      "Content-Type": mime,
      "Content-Disposition": `${req.query.inline === "1" ? "inline" : "attachment"}; filename="${filename}"`,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Accept-Ranges": "bytes",
    });
    let start = 0;
    let end = size - 1;
    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!match || (!match[1] && !match[2])) {
        res.status(416).set("Content-Range", `bytes */${size}`).end(); return;
      }
      if (!match[1]) start = Math.max(0, size - Number(match[2]));
      else { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])); }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) {
        res.status(416).set("Content-Range", `bytes */${size}`).end(); return;
      }
      res.status(206).set("Content-Range", `bytes ${start}-${end}/${size}`);
    }
    res.set("Content-Length", String(end - start + 1));
    if (req.method === "HEAD") { res.end(); return; }
    await pipeline(file.createReadStream({ start, end }), res);
  } catch (error) {
    if (res.headersSent) { res.destroy(); return; }
    const missing = error instanceof Error && "code" in error && error.code === 404;
    req.log[missing ? "warn" : "error"]({ brand: req.params.brand }, "Brochure download unavailable");
    // Never cache a missing/unavailable asset as if it were a public document.
    res.removeHeader("Content-Length");
    res.removeHeader("Content-Disposition");
    res.removeHeader("Content-Type");
    res.set("Cache-Control", "no-store").status(missing ? 404 : 503).json({
      error: missing ? "This brochure is unavailable." : "Brochure downloads are temporarily unavailable. Please retry.",
    });
  }
});

export default router;
