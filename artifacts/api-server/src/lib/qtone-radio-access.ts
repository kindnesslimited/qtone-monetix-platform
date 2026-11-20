/**
 * Match the server-verified admin exemption used by /qtone/preview/start.
 * No membership cookie or reward-eligible purchase is created by this grant.
 * Callbacks must use the authenticated request, never client-supplied roles.
 */
export async function qtoneRadioDeadline(input: {
  market: "qtone" | "monetix";
  existingDeadline: Date | null;
  userId: () => Promise<string | undefined>;
  isAdmin: () => Promise<boolean>;
  now?: number;
}): Promise<Date | null> {
  if (input.market === "qtone" && await input.userId() && await input.isAdmin()) {
    return new Date((input.now ?? Date.now()) + 6 * 60 * 60 * 1000);
  }
  return input.existingDeadline;
}
