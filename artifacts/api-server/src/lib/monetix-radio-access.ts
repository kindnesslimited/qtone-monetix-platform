import type { Request } from "express";
import { getQtoneUserId } from "./qtone-auth";
import { activeMonetixCardPass } from "./monetix-card-passes";
import { LIVE_STATION_SLUG } from "./live-radio";

export async function monetixMemberPassExpiry(
  req: Request,
  stationSlug: string,
): Promise<Date | null> {
  if (stationSlug !== LIVE_STATION_SLUG) return null;
  const userId = await getQtoneUserId(req);
  if (!userId) return null;

  const pass = await activeMonetixCardPass(userId);
  const expiresAt = pass?.accessExpiresAt;
  return expiresAt && expiresAt.getTime() > Date.now() ? expiresAt : null;
}
