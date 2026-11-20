export type NavigationDecision = "allowed" | "blocked" | "system-auth";
export type SocialBrowserProvider = "instagram" | "facebook" | "tiktok" | "youtube" | "x" | "snapchat";
export function navigationPolicy(value: string): NavigationDecision;
export function providerForUrl(value: string): SocialBrowserProvider | null;
export function addressDestination(value: string, provider?: SocialBrowserProvider): string | null;
export function historyAddress(value: string): string | null;
export function appendHistory(previous: string[], value: string): string[];
