import { Router, type IRouter } from "express";
import { GetMobileMoneyConnectionResponse } from "@workspace/api-zod";
import { requireAdmin } from "../middlewares/requireAdmin";
import { getBeSoftConnection } from "../lib/besoft";

const router: IRouter = Router();

router.get("/radio/mobile-money/connection", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetMobileMoneyConnectionResponse.parse(await getBeSoftConnection()));
});

export default router;
