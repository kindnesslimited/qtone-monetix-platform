import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  useGetCentralSocialBrowser, getGetCentralSocialBrowserQueryKey, useResetCentralSocialBrowser, type CentralSocialPlatform,
} from "@workspace/api-client-react";
import { SocialBrowser } from "./SocialBrowser";
import { brandName } from "@/lib/platform-brand";
import "./AdminCentralBrowser.css";

const HOMES: Record<CentralSocialPlatform, string> = {
  instagram: "https://www.instagram.com/", facebook: "https://www.facebook.com/",
  tiktok: "https://www.tiktok.com/", x: "https://x.com/",
};

/** One private operator profile shared by the two brands, not four creator
 * integrations and not an unrestricted browser offered to members. */
export function AdminCentralBrowser() {
  const query = useGetCentralSocialBrowser({ query: { queryKey: getGetCentralSocialBrowserQueryKey(), refetchInterval: 15_000 } });
  const reset = useResetCentralSocialBrowser();
  const [platform, setPlatform] = useState<CentralSocialPlatform | null>(null);
  const [message, setMessage] = useState("");
  const [resetRevision, setResetRevision] = useState<string | null>(null);
  const status = query.data;
  const operatorWindow = new URLSearchParams(window.location.search).get("operatorWindow") === "1";
  const privateWindowUrl = `${import.meta.env.BASE_URL}admin?section=browser&operatorWindow=1${brandName === "MONETIX" ? "&platform=monetix" : ""}`;
  useEffect(() => {
    if (resetRevision && status && status.revision !== resetRevision && !status.cleanupPending) {
      setMessage("Previous central logins cleared.");
      setResetRevision(null);
    }
  }, [resetRevision, status]);
  useEffect(() => {
    if (message !== "Previous central logins cleared.") return;
    const timer = setTimeout(() => setMessage(""), 7000);
    return () => clearTimeout(timer);
  }, [message]);
  const close = () => { setPlatform(null); void query.refetch(); };
  const clear = () => {
    if (!window.confirm("Clear the central social logins for BOTH QTONE and Monetix? This closes the operator browser. Members' private profiles will not be changed.")) return;
    setPlatform(null);
    setMessage("");
    setResetRevision(status?.revision ?? null);
    reset.mutate(undefined, {
      onSuccess: () => { setMessage("Previous central logins cleared."); setResetRevision(null); void query.refetch(); },
      onError: () => { setMessage("Reset is not fully confirmed. Refresh status to check cleanup."); void query.refetch(); },
    });
  };

  return <section className="central-operator" aria-label="Central social browser" data-testid="admin-central-browser">
    <header className="central-operator__heading">
      <h2>Central accounts</h2>
      <span className="central-operator__badge">Members: off</span>
      <button type="button" className="button button-outline small-button" onClick={() => void query.refetch()} disabled={query.isFetching}>Refresh</button>
      {!operatorWindow && <a href={privateWindowUrl} target="_blank" rel="noopener noreferrer" className="button button-outline small-button" onClick={close} data-testid="central-private-tab">Private sign-in tab</a>}
    </header>
    {query.isLoading && <p role="status">Checking storage…</p>}
    {query.isError && <p role="alert">Central browser status could not load. Retry with Refresh.</p>}
    {status && <>
      <div className="central-operator__status">
        <span>{status.cleanupPending ? "Clearing old logins…" : status.profileState === "empty" ? "No saved session" : "Session saved · login unverified"}</span>
        {status.operatorSessionActive && <span>Operator browser open</span>}
      </div>
      {status.privateAdminSignInRequired
        ? <Link href="/admin/login" className="button button-outline small-button">Private admin sign-in</Link>
        : <div className="central-operator__actions">
          {!platform && status.providers.map(provider => <button key={provider.platform} type="button"
            className="button button-outline small-button" data-testid={`central-open-${provider.platform}`}
            disabled={reset.isPending || status.cleanupPending}
            onClick={() => { setMessage(""); setPlatform(provider.platform); }}>{provider.name}</button>)}
          <button type="button" className="button button-outline small-button" disabled={reset.isPending} onClick={clear}>
            {reset.isPending ? "Clearing…" : "Clear central logins"}
          </button>
        </div>}
      {platform && !status.privateAdminSignInRequired && <div className="central-operator__viewer">
        <SocialBrowser platform={platform} centralOperatorPlatform={platform} initialUrl={HOMES[platform]}
          creatorLabel="Central accounts · operator only" onClose={close}/>
      </div>}
      <details className="central-operator__details"><summary>Details</summary>
        <p>One encrypted operator profile serves QTONE and Monetix. Sign in on the actual social websites and complete their MFA yourself. Private member profiles are separate.</p>
        <p>Use Private sign-in tab to open the operator page separately, then select a platform and sign in on its actual website. It still uses the protected central browser; logging in separately at instagram.com in your local browser does not copy that login here.</p>
        <p>Saved state is not proof of a valid social login. One operator controls this profile at a time; use its tabs for the four platforms.</p>
        <p>Shared member access is not enabled. It still needs platform permission and verified protection against private screens and account-changing actions. This operator setup is not the completed member experience.</p>
        {status.providers.map(provider => <p key={provider.platform}><strong>{provider.name}:</strong> {provider.reason}</p>)}
        <p>Central pages are limited to the four social providers and their listed account domains. A blocked external sign-in provider must not be bypassed. Public third-party content may retain its own colors.</p>
      </details>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
