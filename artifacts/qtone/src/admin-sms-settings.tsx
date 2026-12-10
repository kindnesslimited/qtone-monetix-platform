import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetQtoneAdminSmsQueryKey, useGetQtoneAdminSms, useUpdateQtoneSmsSender } from "@workspace/api-client-react";

export function AdminSmsSettings() {
  const client = useQueryClient();
  const query = useGetQtoneAdminSms({ query: { queryKey: getGetQtoneAdminSmsQueryKey() } });
  const update = useUpdateQtoneSmsSender({ mutation: { retry: false } });
  const [draft, setDraft] = useState<{
    senderId: "IZERE" | "BEPAY";
    phoneOtpSmsEnabled: boolean;
    phoneOtpWhatsAppEnabled: boolean;
    phoneOtpSmsTemplate: string;
    emailOtpSubject: string;
    emailOtpTemplate: string;
  } | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (query.data) setDraft({
      senderId: query.data.senderId,
      phoneOtpSmsEnabled: query.data.phoneOtpSmsEnabled,
      phoneOtpWhatsAppEnabled: query.data.phoneOtpWhatsAppEnabled,
      phoneOtpSmsTemplate: query.data.phoneOtpSmsTemplate,
      emailOtpSubject: query.data.emailOtpSubject,
      emailOtpTemplate: query.data.emailOtpTemplate,
    });
  }, [query.data]);
  if (query.isLoading) return <p>Loading customer OTP settings…</p>;
  if (query.isError || !query.data) return <div className="notice" role="alert">
    OTP settings could not be loaded. <button type="button" onClick={() => void query.refetch()}>Retry</button>
  </div>;
  const data = query.data;
  if (!draft) return <p>Loading customer OTP settings…</p>;
  const previewText = draft.phoneOtpSmsTemplate.replaceAll("{{code}}", "123456");
  const changed = draft.senderId !== data.senderId ||
    draft.phoneOtpSmsEnabled !== data.phoneOtpSmsEnabled ||
    draft.phoneOtpWhatsAppEnabled !== data.phoneOtpWhatsAppEnabled ||
    draft.phoneOtpSmsTemplate !== data.phoneOtpSmsTemplate ||
    draft.emailOtpSubject !== data.emailOtpSubject ||
    draft.emailOtpTemplate !== data.emailOtpTemplate;
  return <section className="admin-communication-form" aria-label="QTONE OTP settings">
    <h3>QTONE customer OTP settings</h3>
    <p>SMS is used only for phone verification codes. Utility receipt SMS is disabled; previous receipt requests below are historical records.</p>
    <div className="ut-row">
      <label className="field"><span>OTP SMS sender ID</span>
        <select value={draft.senderId} onChange={event => setDraft({ ...draft, senderId: event.target.value as "IZERE" | "BEPAY" })}>
          <option value="IZERE">IZERE · Galaxy</option><option value="BEPAY">BEPAY · Swiftcome</option>
        </select>
      </label>
    </div>
    <div className="otp-admin-settings" data-testid="qtone-admin-phone-otp-settings">
      <h4>Customer phone verification</h4>
      <p>Keep at least one phone code channel on. Email sign-in remains available. WhatsApp requires its approved Meta authentication template.</p>
      <label><input type="checkbox" checked={draft.phoneOtpSmsEnabled}
        onChange={event => setDraft({ ...draft, phoneOtpSmsEnabled: event.target.checked })}/> Allow SMS codes</label>
      <label><input type="checkbox" checked={draft.phoneOtpWhatsAppEnabled}
        onChange={event => setDraft({ ...draft, phoneOtpWhatsAppEnabled: event.target.checked })}/> Allow WhatsApp codes</label>
      <label className="field"><span>SMS code message · use {"{{code}}"} once</span>
        <textarea rows={3} maxLength={160} value={draft.phoneOtpSmsTemplate}
          onChange={event => setDraft({ ...draft, phoneOtpSmsTemplate: event.target.value })}/>
      </label>
      <small>Preview ({previewText.length}/160): {previewText}</small>
      <small>For safety, the code is always generated and verified by QTONE; the message must keep “Do not share”.</small>
      <small>WhatsApp uses Meta’s approved authentication template. Its wording must be changed and re-approved in Meta, not edited here.</small>
      <label className="field"><span>Email code subject</span>
        <input maxLength={120} value={draft.emailOtpSubject}
          onChange={event => setDraft({ ...draft, emailOtpSubject: event.target.value })}/>
      </label>
      <label className="field"><span>Email code message · use {"{{code}}"} once</span>
        <textarea rows={4} maxLength={1000} value={draft.emailOtpTemplate}
          onChange={event => setDraft({ ...draft, emailOtpTemplate: event.target.value })}/>
      </label>
    </div>
    <div className="ut-row">
      <button type="button" className="button button-primary"
        disabled={update.isPending || !changed || (!draft.phoneOtpSmsEnabled && !draft.phoneOtpWhatsAppEnabled)}
        onClick={() => update.mutate({ data: {
          senderId: draft.senderId,
          phoneOtpSmsEnabled: draft.phoneOtpSmsEnabled,
          phoneOtpWhatsAppEnabled: draft.phoneOtpWhatsAppEnabled,
          phoneOtpSmsTemplate: draft.phoneOtpSmsTemplate,
          emailOtpSubject: draft.emailOtpSubject,
          emailOtpTemplate: draft.emailOtpTemplate,
        } }, {
          onSuccess: result => {
            client.setQueryData(getGetQtoneAdminSmsQueryKey(), result);
            setDraft({
              senderId: result.senderId,
              phoneOtpSmsEnabled: result.phoneOtpSmsEnabled,
              phoneOtpWhatsAppEnabled: result.phoneOtpWhatsAppEnabled,
              phoneOtpSmsTemplate: result.phoneOtpSmsTemplate,
              emailOtpSubject: result.emailOtpSubject,
              emailOtpTemplate: result.emailOtpTemplate,
            });
            setNotice("Customer OTP settings saved and recorded in the admin audit log.");
          },
          onError: () => setNotice("OTP settings could not be confirmed. Refresh before trying again."),
       })}>{update.isPending ? "Saving…" : "Save OTP settings"}</button>
       <span>Current OTP sender: <strong>{data.senderId}</strong></span>
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    <p role="status"><strong>{data.configured ? "Gateway configured." : "Setup incomplete."}</strong> {data.configurationMessage}</p>
    {data.providers.map(provider => <p key={provider.provider}>
      <strong>{provider.senderId} · {provider.provider === "galaxy" ? "Galaxy" : "Swiftcome"}: </strong>
      {provider.configured ? "Configured. " : "Setup incomplete. "}{provider.configurationMessage}
    </p>)}
    <p><small>{data.provider === "galaxy"
      ? "Galaxy uses HTTP: the gateway credential, destination and message are sent unencrypted, as approved by the system owner."
      : "Swiftcome uses its configured HTTPS endpoint."} Outbound only; received SMS and delivery confirmations are not verified.</small></p>
    <div className="admin-communication-stats">
      <article><span>Historical receipt requests</span><strong>{data.totals.requests}</strong><small>Not sent by current checkout</small></article>
      <article><span>Submitted</span><strong>{data.totals.submitted}</strong><small>Delivery not verified</small></article>
      <article><span>Rejected</span><strong>{data.totals.failed}</strong><small>{data.totals.sending} in progress</small></article>
      <article><span>Needs review</span><strong>{data.totals.unknown}</strong><small>Do not resend automatically</small></article>
    </div>
    {data.recent.length > 0 && <div style={{ overflowX: "auto", maxWidth: "100%" }}>
      <table><caption>Historical utility receipt SMS requests</caption><thead><tr>
        <th>Order</th><th>Sender</th><th>Provider</th><th>Request status</th><th>Attempts</th><th>Gateway HTTP</th><th>Updated</th>
      </tr></thead><tbody>{data.recent.map(row => <tr key={row.id}>
        <td title={row.orderId}>{row.orderId.slice(0, 8)}</td><td>{row.senderId}</td>
        <td>{row.provider === "galaxy" ? "Galaxy" : "Swiftcome"}</td>
        <td>{row.status}{row.failureCode && <small> · {row.failureCode}</small>}</td>
        <td>{row.attempts}</td><td>{row.httpStatus ?? "—"}</td><td>{new Date(row.updatedAt).toLocaleString()}</td>
      </tr>)}</tbody></table>
    </div>}
  </section>;
}
