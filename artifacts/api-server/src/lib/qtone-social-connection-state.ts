export const qtoneSocialProviders = [
  "youtube",
  "instagram",
  "tiktok",
  "facebook",
  "x",
  "snapchat",
] as const;

export type QtonePublicSocialProvider = (typeof qtoneSocialProviders)[number];
export type QtonePublicSocialConnectionState =
  | "not_connected"
  | "connected_not_synced"
  | "active"
  | "reconnect_required"
  | "select_page";

const statePriority: Record<QtonePublicSocialConnectionState, number> = {
  not_connected: 0,
  reconnect_required: 1,
  select_page: 2,
  connected_not_synced: 3,
  active: 4,
};

/** Return only public-safe connection states; never include account IDs or credentials. */
export function summarizeQtoneSocialConnections(
  connections: Array<{ provider: string; status: string; lastImportedAt?: Date | null }>,
): Record<QtonePublicSocialProvider, QtonePublicSocialConnectionState> {
  const result = Object.fromEntries(
    qtoneSocialProviders.map((provider) => [provider, "not_connected"]),
  ) as Record<QtonePublicSocialProvider, QtonePublicSocialConnectionState>;

  for (const connection of connections) {
    if (!qtoneSocialProviders.includes(connection.provider as QtonePublicSocialProvider)) continue;
    const provider = connection.provider as QtonePublicSocialProvider;
    const state: QtonePublicSocialConnectionState =
      connection.status === "active" && !connection.lastImportedAt
        ? "connected_not_synced"
        : connection.status === "active"
          ? "active"
        : connection.status === "select_page"
          ? "select_page"
          : "reconnect_required";
    if (statePriority[state] > statePriority[result[provider]]) result[provider] = state;
  }

  return result;
}
