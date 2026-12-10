/** No caller-supplied URL or credentials may be forwarded to this client. */
export class AyrshareError extends Error {
  constructor(public readonly httpStatus: number, public readonly code?: number) {
    super("Ayrshare could not complete this operation.");
  }
}

export function ayrshareConfigured(): boolean {
  return Boolean(process.env.AYRSHARE_API_KEY?.trim() && process.env.SESSION_SECRET);
}

export async function ayrshareRequest(
  path: "/profiles" | "/profiles/link-sessions" | "/user" | "/post" | "/analytics/post",
  profileKey?: string,
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const apiKey = process.env.AYRSHARE_API_KEY?.trim();
  if (!apiKey) throw new AyrshareError(503);
  const response = await fetch(`https://api.ayrshare.com/api${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(profileKey ? { "Profile-Key": profileKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25_000),
    redirect: "error",
  });
  const raw: unknown = await response.json();
  const data = Array.isArray(raw) ? raw[0] : raw;
  if (!data || typeof data !== "object") throw new AyrshareError(502);
  const result = data as Record<string, unknown>;
  if (!response.ok || result.status === "error") {
    throw new AyrshareError(response.status, typeof result.code === "number" ? result.code : undefined);
  }
  return result;
}

export async function ayrshareDeletePost(profileKey: string, id: string): Promise<Record<string, unknown>> {
  const apiKey = process.env.AYRSHARE_API_KEY?.trim();
  if (!apiKey) throw new AyrshareError(503);
  const response = await fetch("https://api.ayrshare.com/api/post", {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Profile-Key": profileKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id }),
    signal: AbortSignal.timeout(25_000),
    redirect: "error",
  });
  const raw: unknown = await response.json();
  const data = Array.isArray(raw) ? raw[0] : raw;
  if (!data || typeof data !== "object") throw new AyrshareError(502);
  const result = data as Record<string, unknown>;
  if (!response.ok || result.status === "error") {
    throw new AyrshareError(response.status, typeof result.code === "number" ? result.code : undefined);
  }
  const platformErrors = Object.values(result).some(value =>
    value && typeof value === "object" && !Array.isArray(value) &&
    (value as Record<string, unknown>).status === "error");
  if (platformErrors) throw new AyrshareError(502);
  return result;
}

export async function ayrshareGetPost(profileKey: string, id: string): Promise<Record<string, unknown>> {
  const apiKey = process.env.AYRSHARE_API_KEY?.trim();
  if (!apiKey) throw new AyrshareError(503);
  const response = await fetch(`https://api.ayrshare.com/api/post/${encodeURIComponent(id)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}`, "Profile-Key": profileKey },
    signal: AbortSignal.timeout(25_000),
    redirect: "error",
  });
  const raw: unknown = await response.json();
  const data = Array.isArray(raw) ? raw[0] : raw;
  if (!data || typeof data !== "object") throw new AyrshareError(502);
  const result = data as Record<string, unknown>;
  if (!response.ok || result.status === "error") {
    throw new AyrshareError(response.status, typeof result.code === "number" ? result.code : undefined);
  }
  return result;
}

export function safeLinkingUrl(value: unknown): string {
  if (typeof value !== "string") throw new AyrshareError(502);
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "profile.ayrshare.com" || url.username || url.password) {
    throw new AyrshareError(502);
  }
  return value;
}

export function linkedAyrshareAccounts(data: Record<string, unknown>) {
  const active = new Set(Array.isArray(data.activeSocialAccounts) ? data.activeSocialAccounts : []);
  const names = Array.isArray(data.displayNames) ? data.displayNames : [];
  return [...active].filter((p): p is string => typeof p === "string").map(platform => {
    const row = names.find(n => n && typeof n === "object" && n.platform === platform);
    return {
      platform,
      displayName: row && typeof row.displayName === "string" ? row.displayName.slice(0, 200) : platform,
    };
  });
}
