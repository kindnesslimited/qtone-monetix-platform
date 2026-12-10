import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetQtoneDirectoryQueryKey,
  getGetQtoneCreatorActivityQueryKey,
  useGetQtoneDirectory,
  useGetQtoneCreatorActivity,
  useReviewQtoneDirectory,
} from "@workspace/api-client-react";
import { brandName } from "@/lib/platform-brand";
import "./CreatorDirectoryReview.css";

const label = (platform: string) => ({
  apple_music: "Apple Music", youtube_music: "YouTube Music", amazon_music: "Amazon Music",
  soundcloud: "SoundCloud", dailymotion: "Dailymotion",
}[platform] ?? platform.replaceAll("_", " ").replace(/\b\w/g, x => x.toUpperCase()));

export function CreatorDirectoryReview({ handle }: { handle: string }) {
  const query = useGetQtoneDirectory(handle);
  const activity = useGetQtoneCreatorActivity(handle, { query: {
    queryKey: getGetQtoneCreatorActivityQueryKey(handle),
    enabled: !!query.data?.canManage,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  } });
  const review = useReviewQtoneDirectory();
  const client = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");

  const act = (item: { platform: string; url: string }, action: "revoke") => {
    const note = notes[item.platform]?.trim() ?? "";
    if (note.length < 3) { setMessage("Add a short reason before removing a channel."); return; }
    if (!window.confirm(`Remove ${label(item.platform)} from your public profile?`)) return;
    setMessage("");
    review.mutate({ handle, data: { platform: item.platform, url: item.url, action, note } }, {
      onSuccess: async () => {
        setMessage("Channel removed from the public profile.");
        await client.invalidateQueries({ queryKey: getGetQtoneDirectoryQueryKey(handle) });
        await client.invalidateQueries({ queryKey: ["/api/qtone/creators", handle] });
        await client.invalidateQueries({ predicate: query => query.queryKey.some(key =>
          typeof key === "string" && key.startsWith("/api/qtone/creators/")) });
      },
      onError: () => setMessage("Could not save this change. Refresh and retry."),
    });
  };

  if (query.isLoading) return <details className="creator-directory"><summary>Link approvals</summary><p>Loading…</p></details>;
  if (query.isError) return <details className="creator-directory"><summary>Link approvals</summary><p role="alert">Could not load links. <button type="button" onClick={() => query.refetch()}>Retry</button></p></details>;
  if (!query.data?.canManage) return null;

  return <details className="creator-directory">
    <summary>
      {query.data.canReview ? "All Creator Channels" : "My Public Channels"} · {activity.data
        ? `${activity.data.totalRecordedViews.toLocaleString()} ${brandName} views · 30 days`
        : activity.isError ? "views unavailable" : "views loading"}
    </summary>
    <p className="creator-directory__hint">Saved public channels appear immediately. No ownership proof or administrator approval is required. Administrators can still remove unsafe or unrelated links.</p>
    {activity.isError && <p className="creator-directory__hint">View totals could not load. Try refreshing the page.</p>}
    <p className="creator-directory__hint">Clicks do not prove plays or earnings.</p>
    {query.data.links.map(item => <article className="creator-directory__item" key={`${item.platform}:${item.url}`}>
      <div><strong>{label(item.platform)}</strong><span className={`creator-directory__status is-${item.status}`}>{item.status === "rejected" || item.status === "revoked" ? "removed" : item.status === "approved" ? "live" : "not public"}</span></div>
      <a href={item.url} target="_blank" rel="noreferrer">{item.url}</a>
      {item.approvedUrl && item.approvedUrl !== item.url && <p>Current approved link: <a href={item.approvedUrl} target="_blank" rel="noreferrer">{item.approvedUrl}</a></p>}
      {item.note && <p>{item.note}</p>}
      {query.data.canReview && item.status !== "rejected" && item.status !== "revoked" && <div className="creator-directory__actions">
        <label><span>Reason for removal</span>
          <input value={notes[item.platform] ?? ""} onChange={event => setNotes(old => ({ ...old, [item.platform]: event.target.value }))} maxLength={1000}/>
        </label>
        <button type="button" disabled={review.isPending} onClick={() => act(item, "revoke")}>Remove channel</button>
      </div>}
    </article>)}
    {!query.data.links.length && <p>Save a social or music link in your profile to make it public immediately.</p>}
    {message && <p role="status">{message}</p>}
  </details>;
}
