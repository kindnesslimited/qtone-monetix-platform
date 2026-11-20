export const QTONE_UTILITY_ACCESS_MS = 30 * 24 * 60 * 60 * 1000;

export function qtoneUtilityAccessExpiresAt(deliveredAt = new Date()): Date {
  return new Date(deliveredAt.getTime() + QTONE_UTILITY_ACCESS_MS);
}

export function hasActiveCreatorPageAccess(
  expiresAt: Date | null | undefined,
  now = new Date(),
): boolean {
  return Boolean(expiresAt && expiresAt.getTime() > now.getTime());
}
