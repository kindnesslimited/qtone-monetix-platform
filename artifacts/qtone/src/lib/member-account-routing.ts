type MemberProfileSummary = { username?: string | null };

/**
 * Send QTONE accounts without a saved username through the one-time setup
 * screen after sign-in. Existing usernames skip setup; Account settings remains
 * the place to edit one later.
 */
export async function memberSignInDestination(next: string, requireUsername: boolean): Promise<string> {
  if (!requireUsername) return next;

  try {
    const response = await fetch('/api/qtone/member/profile', {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return next;
    const profile = await response.json() as MemberProfileSummary;
    if (typeof profile.username === 'string' && profile.username.trim()) return next;
    return `/account?setup=username&next=${encodeURIComponent(next)}`;
  } catch {
    // A profile lookup failure must never prevent a successful sign-in.
    return next;
  }
}
