import { useState } from "react";
import { getGetQtoneCreatorActivityQueryKey, useGetQtoneCreatorActivity } from "@workspace/api-client-react";
import { brandName } from "@/lib/platform-brand";

export function CreatorActivityReport({ handle }: { handle: string }) {
  const [open, setOpen] = useState(false);
  const report = useGetQtoneCreatorActivity(handle, { query: {
    queryKey: getGetQtoneCreatorActivityQueryKey(handle),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  } });
  const data = report.data;
  return <details className="creator-directory" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary data-testid="creator-reach-summary">
      {data
        ? `Reach · 30d · ${data.totalRecordedViews.toLocaleString()} views · ${data.uniqueVisitors.toLocaleString()} members · ${data.activePageViewers.toLocaleString()} now`
        : report.isError ? "Reach · unavailable" : "Reach · loading"}
    </summary>
    {report.isLoading && <p role="status">Loading…</p>}
    {report.isError && <p role="alert">Could not load reach. <button type="button" data-testid="button-retry-creator-reach" onClick={() => report.refetch()}>Retry</button></p>}
    {data && <>
      <dl className="creator-activity-totals">
        <div><dt>{brandName} views · 30 days</dt><dd data-testid="text-creator-total-views">{data.totalRecordedViews.toLocaleString()}</dd></div>
        <div><dt>Post views</dt><dd>{data.postViews.toLocaleString()}</dd></div>
        <div><dt>Post members</dt><dd>{data.postUniqueVisitors.toLocaleString()}</dd></div>
        <div><dt>Different {brandName} members</dt><dd data-testid="text-creator-unique-visitors">{data.uniqueVisitors.toLocaleString()}</dd></div>
        <div><dt>Eligible views</dt><dd data-testid="text-creator-eligible-views">{data.eligibleRewardViews.toLocaleString()}</dd></div>
        <div><dt>Eligible members</dt><dd>{data.eligibleUniqueMembers.toLocaleString()}</dd></div>
        <div><dt>On page now</dt><dd data-testid="text-creator-live-viewers">{data.activePageViewers.toLocaleString()}</dd></div>
        <div><dt>Social link clicks</dt><dd>{data.rawReferrals.toLocaleString()}</dd></div>
        <div><dt>Verified link visits</dt><dd>{data.verifiedQtoneLinkVisits.toLocaleString()}</dd></div>
        <div><dt>Playback sessions</dt><dd>{data.nativeSessions.toLocaleString()}</dd></div>
        <div><dt>Watched minutes</dt><dd>{(data.observedSeconds / 60).toFixed(1)}</dd></div>
        <div><dt>Completions</dt><dd>{data.completions.toLocaleString()}</dd></div>
        <div><dt>Verified external plays</dt><dd>Unavailable</dd></div>
      </dl>
      <p className="creator-directory__hint">Repeat and preview views are included from rollout onward. Only eligible visits earn. Social-link clicks are not external views.</p>
      {data.platforms.map(row => <p key={row.platform} data-testid={`text-social-clicks-${row.platform}`}>{row.platform.replaceAll("_", " ")} · {row.verifiedQtoneLinkVisits.toLocaleString()} verified / {row.referrals.toLocaleString()} clicks</p>)}
      <details>
        <summary>Top posts · last 30 days</summary>
        {data.posts.length ? data.posts.map(post => <p className="creator-directory__post-total" key={post.contentId} data-testid={`post-reach-${post.contentId}`}>
          <strong>{post.title}</strong> · {post.views.toLocaleString()} views · {post.uniqueVisitors.toLocaleString()} members · {post.eligibleViews.toLocaleString()} eligible
        </p>) : <p>No post views recorded in this period.</p>}
      </details>
      <details><summary>Recent visits · up to 100</summary>
        {data.recent.length ? data.recent.map(row => <article className="creator-directory__item" key={row.id}>
          <strong>{row.platform.replaceAll("_", " ")} · {new Date(row.occurredAt).toLocaleString()}</strong>
          <small>{row.memberReference} · {row.eligibilityReason.replaceAll("_", " ")}</small>
          <small>{row.verifiedQtoneLinkVisit ? `Verified ${brandName} link visit` : row.verificationReason.replaceAll("_", " ")}</small>
          <a href={row.destination} target="_blank" rel="noreferrer">{row.destination}</a>
        </article>) : <p>No outbound visits in this period.</p>}
      </details>
      <button className="button button-outline small-button" type="button" data-testid="button-refresh-creator-reach" onClick={() => report.refetch()}>Refresh</button>
    </>}
  </details>;
}
