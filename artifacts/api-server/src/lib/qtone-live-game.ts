const VIMEO_API = "https://api.vimeo.com";
const VIMEO_ACCEPT = "application/vnd.vimeo.*+json;version=3.4";

export type QtoneLiveGameStatus = {
  configured: boolean;
  connected: boolean;
  accountName: string | null;
  message: string;
};

export type QtoneLiveGameStream = {
  embedUrl: string;
  rtmpUrl: string;
  streamKey: string;
};

export class QtoneLiveGameApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QtoneLiveGameApiError";
  }
}

function accessToken(): string | null {
  return process.env.VIMEO_ACCESS_TOKEN?.trim() || null;
}

function providerError(status: number): QtoneLiveGameApiError {
  if (status === 401) {
    return new QtoneLiveGameApiError(
      "The saved access token was rejected. Add a new token with the required Vimeo API scopes.",
    );
  }
  if (status === 403) {
    return new QtoneLiveGameApiError(
      "The token was accepted, but Live Events API access is not enabled for this account. Vimeo requires Enterprise or approved developer access.",
    );
  }
  if (status === 429) {
    return new QtoneLiveGameApiError(
      "The live streaming service is temporarily rate-limited. Please try again later.",
    );
  }
  return new QtoneLiveGameApiError(
    "The live streaming service could not complete this request. Check the account’s Live Events API access and try again.",
  );
}

async function apiRequest(path: string, init: RequestInit, token: string): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(new URL(path, VIMEO_API), {
      ...init,
      headers: {
        Authorization: `bearer ${token}`,
        Accept: VIMEO_ACCEPT,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new QtoneLiveGameApiError(
      "Could not reach the live streaming service. Please retry.",
    );
  }

  if (!response.ok) throw providerError(response.status);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new QtoneLiveGameApiError(
      "The live streaming service returned an unreadable response.",
    );
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new QtoneLiveGameApiError(
      "The live streaming service returned an unexpected response.",
    );
  }
  return data as Record<string, unknown>;
}

export async function getQtoneLiveGameStatus(): Promise<QtoneLiveGameStatus> {
  const token = accessToken();
  if (!token) {
    return {
      configured: false,
      connected: false,
      accountName: null,
      message: "The server-side access token is not configured.",
    };
  }
  try {
    const account = await apiRequest("/me?fields=name,uri", { method: "GET" }, token);
    return {
      configured: true,
      connected: true,
      accountName: typeof account.name === "string" ? account.name : null,
      message: "Access token accepted. Live Events API permission is checked when a stream is created.",
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      accountName: null,
      message: error instanceof QtoneLiveGameApiError
        ? error.message
        : "The live streaming account could not be checked.",
    };
  }
}

export async function createQtoneLiveGameStream(input: {
  title: string;
  streamTitle: string;
}): Promise<QtoneLiveGameStream> {
  const token = accessToken();
  if (!token) {
    throw new QtoneLiveGameApiError(
      "The server-side access token is not configured.",
    );
  }

  const created = await apiRequest(
    "/me/live_events?fields=link,uri,streamable_clip,stream_privacy.view",
    {
      method: "POST",
      body: JSON.stringify({
        title: input.title,
        stream_title: input.streamTitle,
      }),
    },
    token,
  );
  const uri = typeof created.uri === "string" ? created.uri : "";
  const eventId = uri.match(/\/live_events\/(\d+)/)?.[1] ??
    (typeof created.link === "string" ? created.link.match(/\/events?\/(\d+)/)?.[1] : undefined);
  if (!uri || !eventId) {
    throw new QtoneLiveGameApiError(
      "The live event was created, but its stream details could not be identified. Check the provider account before retrying.",
    );
  }

  const stream = await apiRequest(
    `/me/${uri.replace(/^\/+/, "")}?fields=rtmps_link,stream_key`,
    { method: "GET" },
    token,
  );
  const rtmpUrl = typeof stream.rtmps_link === "string" ? stream.rtmps_link : "";
  const streamKey = typeof stream.stream_key === "string" ? stream.stream_key : "";
  if (!rtmpUrl.startsWith("rtmps://") || !streamKey) {
    throw new QtoneLiveGameApiError(
      "The provider created the event but did not return secure stream credentials. Check the event in your live-stream account.",
    );
  }

  return {
    embedUrl: `https://vimeo.com/event/${eventId}/embed`,
    rtmpUrl,
    streamKey,
  };
}
