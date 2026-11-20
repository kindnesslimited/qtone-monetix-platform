import { brandName, brandText } from '@/lib/platform-brand';
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BellRing, Check, Mail, MessageCircle, Send, Smartphone } from "lucide-react";
import {
  getGetQtoneAdminCommunicationsQueryKey,
  useCreateQtoneAdminCommunicationCampaign,
  useGetQtoneAdminCommunications,
  useSendQtoneAdminCommunicationBatch,
  useSubmitQtoneWhatsAppAdminTemplate,
} from "@workspace/api-client-react";
import { runCampaignBatches } from "@/lib/admin-campaign-runner";
import { AdminSmsSettings } from "./admin-sms-settings";

type Channel = "email" | "whatsapp" | "sms";

function errorMessageRaw(error: unknown): string {
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data?: { error?: unknown } }).data;
    if (typeof data?.error === "string") return data.error;
  }
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export function AdminCommunications() {
  const queryClient = useQueryClient();
  const dashboard = useGetQtoneAdminCommunications();
  const createCampaign = useCreateQtoneAdminCommunicationCampaign();
  const sendBatch = useSendQtoneAdminCommunicationBatch();
  const submitTemplate = useSubmitQtoneWhatsAppAdminTemplate();
  const [channels, setChannels] = useState<Channel[]>(["email"]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [activeCampaign, setActiveCampaign] = useState<string | null>(null);
  const stopRequested = useRef(false);
  const sendingAll = useRef(false);
  useEffect(() => () => { stopRequested.current = true; }, []);

  const refresh = () => queryClient.invalidateQueries({ queryKey: getGetQtoneAdminCommunicationsQueryKey() });
  const toggleChannel = (channel: Channel) => {
    if (channel === "sms") return;
    setChannels(current => current.includes(channel) ? current.filter(value => value !== channel) : [...current, channel]);
  };

  const queueCampaign = (event: FormEvent) => {
    event.preventDefault();
    if (!channels.length) {
      setNotice("Select email or WhatsApp before creating a campaign.");
      return;
    }
    const emailCount = channels.includes("email") ? (dashboard.data?.emailEligible ?? 0) : 0;
    const whatsappCount = channels.includes("whatsapp") ? (dashboard.data?.whatsappEligible ?? 0) : 0;
    const total = emailCount + whatsappCount;
    if (!window.confirm(`Queue this message for up to ${total} eligible creator accounts? It will not send until you press Send batch.`)) return;
    setNotice("");
    createCampaign.mutate({
      data: { channels, subject: subject.trim(), message: message.trim() },
    }, {
      onSuccess: async () => {
        setSubject("");
        setMessage("");
        setNotice("Campaign queued. Choose Send all queued to dispatch the audience, or send one batch. Nothing has been sent yet.");
        await refresh();
      },
      onError: error => setNotice(errorMessage(error)),
    });
  };

  const sendNextBatch = (campaignId: string) => {
    if (!window.confirm("Send up to 20 queued messages now?")) return;
    sendBatch.mutate({ campaignId }, {
      onSuccess: async result => {
        setNotice(`${result.accepted} accepted by the provider, ${result.failed} failed, ${result.remaining} still queued. ${result.blockedReason ?? ""}`);
        await refresh();
      },
      onError: error => setNotice(errorMessage(error)),
    });
  };

  const sendAllQueued = async (campaignId: string) => {
    if (sendingAll.current) return;
    if (!window.confirm("Send all queued messages for this campaign? Provider charges and limits apply. Dispatch pauses on failures. Keep this page open; closing it stops after the current batch.")) return;
    sendingAll.current = true;
    stopRequested.current = false;
    setActiveCampaign(campaignId);
    setNotice("Sending queued messages in batches. Keep this page open.");
    try {
      const result = await runCampaignBatches(
        () => sendBatch.mutateAsync({ campaignId }),
        {
          shouldStop: () => stopRequested.current,
          onProgress: async progress => {
            setNotice(`${progress.accepted} accepted, ${progress.failed} failed, ${progress.remaining} queued. Sending in batches…`);
            await refresh();
          },
        },
      );
      setNotice(`${result.paused ? "Paused." : "Dispatch finished."} ${result.accepted} accepted, ${result.failed} failed, ${result.remaining} queued. ${result.blockedReason ?? (result.failed ? "Review failed messages before continuing; they were not retried." : "")}`);
    } catch (error) {
      setNotice(`Dispatch stopped. ${errorMessage(error)} Refresh the report before resuming. A failed request was not automatically retried.`);
    } finally {
      sendingAll.current = false;
      setActiveCampaign(null);
      await refresh();
    }
  };

  const requestTemplate = () => submitTemplate.mutate(undefined, {
    onSuccess: async result => { setNotice(brandText(result.message)); await refresh(); },
    onError: error => setNotice(errorMessage(error)),
  });

  if (dashboard.isLoading) return <section className="admin-section"><p>Loading creator communication report…</p></section>;
  if (dashboard.isError || !dashboard.data) return <section className="admin-section"><div role="alert">Communication report could not be loaded. <button type="button" className="button button-outline small-button" onClick={() => dashboard.refetch()}>Retry</button></div></section>;
  const data = dashboard.data;
  const templatePending = data.whatsappTemplateStatus === "pending";
  const templateApproved = data.whatsappTemplateStatus === "approved";

  return <section className="admin-section admin-communications" aria-label="Creator communication and delivery usage">
    {brandName === "QTONE" && <AdminSmsSettings/>}
    <div className="admin-section-heading">
      <div><div className="eyebrow">CREATOR MESSAGES</div><h2>Communication & delivery report</h2>
        <p>No app-level total message cap. Queue an audience, then confirm Send all queued once. Provider limits, charges and consent still apply.</p></div>
      <span className="muted-label">{data.creatorCount} creator accounts</span>
    </div>

    {notice && <div className="notice" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}
      {activeCampaign && <button type="button" className="button button-outline small-button" onClick={() => {
        stopRequested.current = true;
        setNotice("Pausing after the current batch. Messages already submitted cannot be recalled.");
      }}>Pause after current batch</button>}

    <div className="admin-communication-stats">
      <article><Mail size={17}/><span>Email accepted</span><strong>{data.totals.emailAccepted}</strong><small>{data.totals.emailFailed} failed</small></article>
      <article><MessageCircle size={17}/><span>WhatsApp accepted</span><strong>{data.totals.whatsappAccepted}</strong><small>{data.totals.whatsappFailed} failed · {data.whatsappEligible} opted in</small></article>
      <article className="admin-communication-blocked"><Smartphone size={17}/><span>SMS gateway</span><strong>Unavailable</strong><small>{data.totals.smsAccepted} sent · {data.totals.smsFailed} failed</small></article>
      <article className="admin-communication-blocked"><AlertTriangle size={17}/><span>Inbound SMS</span><strong>Not supported</strong><small>{data.totals.smsInbound} received</small></article>
    </div>

    <div className="admin-communications-warning">
      <AlertTriangle size={18}/><div><strong>SMS is safely disabled.</strong> {data.smsBlockReason} A secure HTTPS gateway is required before sends can be enabled; this provider has no inbound route, so received SMS cannot be reported.</div>
    </div>

    <div className="admin-communications-template">
      <div><strong>WhatsApp template</strong><span>
        {templateApproved ? "Approved and ready for opted-in creators."
          : templatePending ? "Submitted; waiting for Meta approval."
            : "Not submitted or unavailable."}
      </span></div>
      {!templateApproved && <button type="button" className="button button-outline small-button" disabled={submitTemplate.isPending || templatePending} onClick={requestTemplate}>
        <BellRing size={14}/>{submitTemplate.isPending ? "Submitting…" : templatePending ? "Awaiting Meta" : "Submit template for approval"}
      </button>}
    </div>

    <form className="admin-communications-compose" onSubmit={queueCampaign}>
      <h3>Compose a creator announcement</h3>
      <div className="admin-communications-channels">
        <label><input type="checkbox" checked={channels.includes("email")} onChange={() => toggleChannel("email")}/> Email · up to {data.emailEligible}</label>
        <label className={!templateApproved ? "disabled" : ""}><input type="checkbox" checked={channels.includes("whatsapp")} disabled={!templateApproved} onChange={() => toggleChannel("whatsapp")}/> WhatsApp · {data.whatsappEligible} opted in</label>
        <label className="disabled"><input type="checkbox" disabled/> SMS · blocked</label>
      </div>
      <label className="field"><span>Email subject / WhatsApp heading</span><input required maxLength={180} value={subject} onChange={event => setSubject(event.target.value)} placeholder={`${brandName} creator update`}/></label>
      <label className="field"><span>Message</span><textarea required maxLength={1000} rows={4} value={message} onChange={event => setMessage(event.target.value)} placeholder="Write a clear message for creators."/></label>
      <p className="admin-communications-note">Email goes to creator accounts. WhatsApp is limited to creators who opted in and have a verified payout number. Provider acceptance is not proof of delivery.</p>
      <button type="submit" className="button button-gold" disabled={createCampaign.isPending || !channels.length}>
        <Send size={15}/>{createCampaign.isPending ? "Queueing…" : "Queue campaign"}
      </button>
    </form>

    <div className="admin-communications-history">
      <div className="admin-section-heading"><div><div className="eyebrow">AUDIT TRAIL</div><h3>Recent campaigns</h3></div><button type="button" className="button button-outline small-button" onClick={() => void refresh()}>Refresh</button></div>
      {data.campaigns.length ? data.campaigns.map(campaign => {
        const pending = campaign.email.queued + campaign.whatsapp.queued + campaign.sms.queued;
        return <article className="admin-communication-campaign" key={campaign.id}>
          <div className="admin-communication-campaign-head">
            <div><strong>{campaign.subject}</strong><span>{new Date(campaign.createdAt).toLocaleString()} · {campaign.status}</span></div>
            {pending > 0 && <div>
            <button type="button" className="button button-gold small-button" disabled={!!activeCampaign || sendBatch.isPending} onClick={() => void sendAllQueued(campaign.id)}>
              <Send size={13}/>{activeCampaign === campaign.id ? "Sending…" : `Send all queued · ${pending}`}
            </button>
            <button type="button" className="button button-outline small-button" disabled={!!activeCampaign || sendBatch.isPending} onClick={() => sendNextBatch(campaign.id)}>
              <Send size={13}/>{sendBatch.isPending ? "Sending…" : `Send batch · ${pending} queued`}
            </button></div>}
          </div>
          <p>{campaign.message}</p>
          <div className="admin-communication-channel-counts">
            <span>Email {campaign.email.accepted} accepted / {campaign.email.failed} failed / {campaign.email.queued} queued</span>
            <span>WhatsApp {campaign.whatsapp.accepted} accepted / {campaign.whatsapp.failed} failed / {campaign.whatsapp.queued} queued</span>
            <span>SMS {campaign.sms.accepted} accepted / {campaign.sms.failed} failed / {campaign.sms.smsInbound} received</span>
          </div>
        </article>;
      }) : <div className="empty-panel"><Check size={18}/><span>No campaigns sent yet.</span></div>}
    </div>
  </section>;
}

const errorMessage = (...args: Parameters<typeof errorMessageRaw>): string => brandText(errorMessageRaw(...args));
