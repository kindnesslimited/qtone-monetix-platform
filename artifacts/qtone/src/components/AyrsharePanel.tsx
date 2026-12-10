import { useEffect, useState } from "react";
import {
  useGetQtoneAyrshare, useConnectQtoneAyrshare, usePublishQtoneAyrshare,
  useRefreshQtoneAyrshareMetrics, useCancelQtoneAyrsharePublication,
  useListQtoneMyContent, type AyrsharePublicationInputPlatformsItem,
  getGetQtoneAyrshareQueryKey,
} from "@workspace/api-client-react";
import { ExternalLink, RefreshCw, Eye } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

const platforms: Record<string, string> = {
  instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok",
  youtube: "YouTube", snapchat: "Snapchat", twitter: "X",
};
function errorMessage(error: unknown): string {
  const data = (error as { data?: { error?: unknown } })?.data;
  return typeof data?.error === "string" ? data.error : "Could not complete this action. Please retry.";
}

/** Explicit creator authorization only; never uses the operator's primary account. */
export function AyrsharePanel() {
  const queryClient = useQueryClient();
  const [historyPage, setHistoryPage] = useState(1);
  const statusParams = { page: historyPage };
  const status = useGetQtoneAyrshare(statusParams, { query: { queryKey: getGetQtoneAyrshareQueryKey(statusParams), staleTime: 30_000, refetchOnWindowFocus: true } });
  const content = useListQtoneMyContent();
  const connect = useConnectQtoneAyrshare();
  const publish = usePublishQtoneAyrshare();
  const refreshMetrics = useRefreshQtoneAyrshareMetrics();
  const cancelPublication = useCancelQtoneAyrsharePublication();
  const [contentId, setContentId] = useState("");
  const [selected, setSelected] = useState<AyrsharePublicationInputPlatformsItem[]>([]);
  const [rights, setRights] = useState(false);
  const [publicPosting, setPublicPosting] = useState(false);
  const [publishMode, setPublishMode] = useState<"now" | "schedule">("now");
  const [scheduleLocal, setScheduleLocal] = useState("");
  const [notice, setNotice] = useState("");
  const posts = (content.data ?? []).filter(p => p.status === "published" && !p.sourcePlatform && p.contentType !== "audio");
  const accounts = (status.data?.accounts ?? []).filter(a => a.platform in platforms);
  const activeKey = accounts.map(a => a.platform).sort().join(",");
  useEffect(() => {
    setSelected(previous => previous.filter(p => activeKey.split(",").includes(p)));
  }, [activeKey]);

  const openConnect = () => {
    // Open during the click to avoid popup blocking while the API request runs.
    const tab = window.open("about:blank", "_blank");
    if (!tab) { setNotice("Allow a new tab to connect your social accounts."); return; }
    tab.opener = null;
    connect.mutate(undefined, {
      onSuccess: result => {
        try {
          const url = new URL(result.url);
          if (url.protocol !== "https:" || url.hostname !== "profile.ayrshare.com") throw new Error();
          tab.location.replace(url.href);
          setNotice("Connect your accounts in the private tab, then return and refresh.");
        } catch { tab.close(); setNotice("The connection link was invalid. Please retry."); }
      },
      onError: error => { tab.close(); setNotice(errorMessage(error)); },
    });
  };
  const send = () => {
    const scheduleDate = publishMode === "schedule" ? new Date(scheduleLocal) : null;
    if (publishMode === "schedule" && (!scheduleLocal || !Number.isFinite(scheduleDate?.getTime()) || scheduleDate!.getTime() < Date.now() + 2 * 60_000)) {
      setNotice("Choose a local date and time at least two minutes from now.");
      return;
    }
    const when = scheduleDate ? scheduleDate.toLocaleString() : "now";
    if (!window.confirm(`Send this post to the selected social accounts ${when}? It will be public there.`)) return;
    publish.mutate({ data: {
      contentId, platforms: selected, rightsConfirmed: rights, publicPostingConfirmed: publicPosting,
      ...(scheduleDate ? { scheduledAt: scheduleDate.toISOString() } : {}),
    } }, {
      onSuccess: result => {
        setNotice(result.message);
        if (result.state !== "unknown") { setSelected([]); setRights(false); setPublicPosting(false); setScheduleLocal(""); setPublishMode("now"); }
        void status.refetch();
      },
      onError: error => setNotice(errorMessage(error)),
    });
  };
  const refresh = () => refreshMetrics.mutate(undefined, {
    onSuccess: result => {
      setNotice(`Updated ${result.refreshed} posts; ${result.unavailable} do not have provider metrics yet.`);
      void status.refetch();
    },
    onError: error => setNotice(errorMessage(error)),
  });
  const cancel = (publicationId: string) => {
    if (!window.confirm("Cancel this scheduled social post?")) return;
    cancelPublication.mutate({ publicationId }, {
      onSuccess: async () => {
        setNotice("Scheduled post cancelled.");
        await queryClient.invalidateQueries({ queryKey: getGetQtoneAyrshareQueryKey() });
        void status.refetch();
      },
      onError: error => setNotice(errorMessage(error)),
    });
  };
  const busy = connect.isPending || publish.isPending || refreshMetrics.isPending || cancelPublication.isPending;
  const publications = status.data?.publications ?? [];
  const historyPages = status.data?.publicationTotalPages ?? 1;
  const currentHistoryPage = status.data?.publicationPage ?? 1;
  const externalViews = status.data?.totalViewCount ?? 0;
  const externalImpressions = status.data?.totalImpressionCount ?? 0;
  const minScheduleLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  return <section className="channel-provider-card" data-testid="ayrshare-panel">
    <div className="channel-provider-top"><h3>Social publishing</h3>
      <div className="channel-account-actions">
        <button type="button" className="icon-button" onClick={() => void status.refetch()} disabled={status.isFetching || busy} aria-label="Refresh social accounts"><RefreshCw size={16}/></button>
        <button type="button" className="icon-button" onClick={refresh} disabled={busy || !publications.length} aria-label="Refresh platform views"><Eye size={16}/></button>
      </div>
    </div>
    {status.isLoading ? <small role="status">Checking accounts…</small> : status.isError
      ? <p role="alert">{errorMessage(status.error)}</p>
      : <>
        <div className="channel-account-actions">
          <button type="button" className="button button-gold small-button" onClick={openConnect}
            disabled={busy || !status.data?.configured || status.data.profileState === "reconciliation_required" || status.data.profileState === "provisioning"}
            data-testid="button-ayrshare-connect">Connect social accounts <ExternalLink size={13}/></button>
          <small>{accounts.length ? `${accounts.length} connected` : "No publishing accounts connected"}</small>
        </div>
        {!status.data?.configured && <small>Ayrshare is not configured.</small>}
        {["provisioning", "reconciliation_required"].includes(status.data?.profileState ?? "") &&
          <p role="status">Profile setup needs administrator reconciliation. No duplicate profile will be created.</p>}
        {!!accounts.length && <div className="content-form">
          {content.isError ? <button type="button" className="text-button" onClick={() => void content.refetch()}>Retry your posts</button> :
            <label className="field full-field"><span>Your published post</span><select value={contentId} onChange={e => { setContentId(e.target.value); setRights(false); setPublicPosting(false); }} data-testid="select-ayrshare-post">
            <option value="">Select a post</option>{posts.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select></label>}
          <div className="channel-account-actions full-field">{accounts.map(account => {
            const platform = account.platform as AyrsharePublicationInputPlatformsItem;
            return <label key={platform} className="channel-account-actions" style={{ fontSize: 12 }}>
              <input type="checkbox" checked={selected.includes(platform)} onChange={e => setSelected(values => e.target.checked ? [...values, platform] : values.filter(v => v !== platform))}/>
              {platforms[platform]} · {account.displayName}
            </label>;
          })}</div>
          <label className="full-field" style={{ fontSize: 12 }}><input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)}/> I own the content and authorize external publication.</label>
          <label className="full-field" style={{ fontSize: 12 }}><input type="checkbox" checked={publicPosting} onChange={e => setPublicPosting(e.target.checked)}/> I understand this creates a public copy and may bypass QTONE member access.</label>
          <label className="field full-field"><span>Publish time</span><select value={publishMode} onChange={e => setPublishMode(e.target.value as "now" | "schedule")} data-testid="select-ayrshare-publish-mode">
            <option value="now">Publish now</option><option value="schedule">Schedule date and time</option>
          </select></label>
          {publishMode === "schedule" && <label className="field full-field"><span>Date and time · your device time</span>
            <input type="datetime-local" step="60" min={minScheduleLocal} value={scheduleLocal} onChange={e => setScheduleLocal(e.target.value)} data-testid="input-ayrshare-scheduled-at"/>
          </label>}
          <button type="button" className="button button-gold small-button" onClick={send}
            disabled={busy || !contentId || !selected.length || !rights || !publicPosting || publishMode === "schedule" && !scheduleLocal} data-testid="button-ayrshare-publish">
            {publish.isPending ? "Submitting…" : publishMode === "schedule" ? "Schedule post" : "Publish now"}</button>
        </div>}
      </>}
    {notice && <p role="status" style={{ fontSize: 12 }}>{notice}</p>}
    {!!publications.length && <details open><summary style={{ fontSize: 12 }}>Activity · {externalViews.toLocaleString()} network views · {externalImpressions.toLocaleString()} impressions</summary>
      <div className="ayrshare-activity-actions">
        <span><Eye size={13}/> Network metrics · latest 100 posts</span>
        <button type="button" className="text-button" onClick={refresh} disabled={busy}>Refresh</button>
      </div>
      {publications.map(p => <div key={p.id} className="ayrshare-publication-row" style={{ fontSize: 12, paddingBlock: 6 }}>
        <strong>{posts.find(post => post.id === p.contentId)?.title ?? "Post"} · {platforms[p.platform] ?? p.platform}</strong>
        <p>{p.state}{p.scheduledAt ? ` · ${new Date(p.scheduledAt).toLocaleString()}` : ""}</p>
        <small>Network views {p.viewCount?.toLocaleString() ?? "—"} · Impressions {p.impressionCount?.toLocaleString() ?? "—"}{p.metricsUpdatedAt ? ` · Updated ${new Date(p.metricsUpdatedAt).toLocaleString()}` : ""}</small>
        {p.state === "scheduled" && <button type="button" className="text-button" disabled={busy} onClick={() => cancel(p.id)}>Cancel scheduled post</button>}
        <p>{p.message}</p>
      </div>)}
      {historyPages > 1 && <div className="ayrshare-history-pagination">
        <button type="button" className="text-button" disabled={historyPage <= 1 || busy} onClick={() => setHistoryPage(page => Math.max(1, page - 1))}>Previous</button>
        <small>{currentHistoryPage} / {historyPages}</small>
        <button type="button" className="text-button" disabled={historyPage >= historyPages || busy} onClick={() => setHistoryPage(page => Math.min(historyPages, page + 1))}>Next</button>
      </div>}
      <small className="ayrshare-metrics-note">Network-reported totals; separate from QTONE views and qualified plays.</small>
    </details>}
    <details><summary style={{ fontSize: 12 }}>Details</summary><small>Original posts stay in your feed. Social platforms may take time to process posts. Imported content is not republished. Music distribution and camera live broadcasting are not provided by Ayrshare.</small></details>
  </section>;
}
