import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createMonetixAdminGift,
  createMonetixPlayPawaTest,
  getGetMonetixAdminGiftsQueryKey,
  getGetMonetixPlayPawaTestsQueryKey,
  getMonetixAdminGifts,
  getMonetixPlayPawaTests,
  refreshMonetixAdminGift,
  refreshMonetixPlayPawaTest,
  startMonetixAdminGift,
  type MonetixAdminGift,
  type MonetixAdminGiftInput,
  type MonetixPlayPawaTestTransfer,
} from "@workspace/api-client-react";
import { AlertTriangle, Gift, LoaderCircle, Plus, RefreshCw, Send, Trash2 } from "lucide-react";
import "./admin-gifts.css";

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message.replace(/^HTTP \d+/, fallback) : fallback;
}

function giftStatus(status: MonetixAdminGift["status"]): string {
  return ({
    draft: "Draft · not sent",
    starting: "Submitting",
    awaiting_payer: "Waiting for payer approval",
    processing: "Credit being checked",
    paid: "All credits confirmed",
    failed: "Failed",
    review: "Needs review",
  })[status];
}

function giftCreditStatus(status: MonetixAdminGift["recipientCredits"][number]["status"]): string {
  return ({
    not_started: "Not sent",
    pending: "Awaiting provider check",
    succeeded: "Provider confirmed",
    failed: "Provider failed",
    review: "Needs review",
  })[status];
}

function testStatus(status: MonetixPlayPawaTestTransfer["status"]): string {
  return ({
    starting: "Submitting live request",
    awaiting_payer: "Waiting for phone approval",
    processing: "Checking provider credits",
    paid: "Both credits provider-confirmed",
    failed: "Provider rejected request",
    review: "Needs manual review",
  })[status];
}

type GiftCountry = "RW" | "TZ";
type RecipientDraft = { id: number; phone: string; amount: string };

const GIFT_COUNTRIES: Array<{ code: GiftCountry; name: string; currency: string }> = [
  { code: "RW", name: "Rwanda", currency: "RWF" },
  { code: "TZ", name: "Tanzania", currency: "TZS" },
];

function normalizeGiftPhoneInput(value: string, country: GiftCountry): string {
  if (!/^\+?[\d\s().-]+$/.test(value.trim())) return "";
  const digits = value.replace(/\D/g, "");
  if (country === "RW") {
    if (/^2507\d{8}$/.test(digits)) return `+${digits}`;
    if (/^07\d{8}$/.test(digits)) return `+250${digits.slice(1)}`;
  } else {
    if (/^255[67]\d{8}$/.test(digits)) return `+${digits}`;
    if (/^0[67]\d{8}$/.test(digits)) return `+255${digits.slice(1)}`;
  }
  return "";
}

function normalizeRwandaTestInput(value: string): string {
  const normalized = normalizeGiftPhoneInput(value, "RW");
  return /^\+2507[89]\d{7}$/.test(normalized) ? normalized : "";
}

function normalizeMoPayGiftPayerInput(value: string, country: GiftCountry): string {
  const normalized = normalizeGiftPhoneInput(value, country);
  return country === "RW" && /^\+2507[89]\d{7}$/.test(normalized) ? normalized : "";
}

function PlayPawaTest() {
  const qc = useQueryClient();
  const queryKey = getGetMonetixPlayPawaTestsQueryKey();
  const query = useQuery({ queryKey, queryFn: () => getMonetixPlayPawaTests(), refetchInterval: 30_000 });
  const [phone, setPhone] = useState("");
  const [last4, setLast4] = useState("");
  const [ack, setAck] = useState(false);
  const [notice, setNotice] = useState("");
  const submit = useMutation({
    mutationFn: (data: { phoneNumber: string; confirmPhoneLast4: string; acknowledgeExactSplit: true }) =>
      createMonetixPlayPawaTest(data),
    onSuccess: async result => {
      setPhone("");
      setLast4("");
      setAck(false);
      setNotice(result.status === "awaiting_payer"
        ? "PlayPawa request submitted. Approve the RWF 100 debit prompt on your phone."
        : `PlayPawa request recorded: ${testStatus(result.status)}. Do not submit it again.`);
      await qc.invalidateQueries({ queryKey });
    },
    onError: error => setNotice(errorMessage(error, "The live test request was not submitted. Check the latest status before trying again.")),
  });
  const refresh = useMutation({
    mutationFn: (testId: string) => refreshMonetixPlayPawaTest(testId),
    onSuccess: async result => {
      setNotice(`Test ${result.maskedPhone}: ${testStatus(result.status)}.`);
      await qc.invalidateQueries({ queryKey });
    },
    onError: error => setNotice(errorMessage(error, "Existing provider references could not be checked. Do not send another request.")),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeRwandaTestInput(phone);
    const digits = normalized.replace(/\D/g, "");
    if (!ack || !normalized || last4 !== digits.slice(-4) || submit.isPending) return;
    if (!window.confirm(
      `Send one live PlayPawa request? It will debit RWF 100 from the number ending ${last4}, then credit RWF 98 as collection and RWF 2 as cashback to that same number. Review any provider fee on the phone prompt before approving.`,
    )) return;
    submit.mutate({ phoneNumber: normalized, confirmPhoneLast4: last4, acknowledgeExactSplit: true });
  };

  const tests = query.data?.tests ?? [];
  return <section className="ag-test" aria-label="PlayPawa live test" data-testid="section-playpawa-test">
    <div className="admin-section-heading">
      <div><div className="eyebrow">LIVE MOBILE MONEY TEST</div><h3>PlayPawa debit and cashback test</h3>
        <p>One RWF 100 debit, followed in the same request by RWF 98 collection and RWF 2 cashback credits to the same phone. Review any provider fee on the phone prompt before approving.</p>
      </div>
      <span className="muted-label">{tests.length} recent tests</span>
    </div>
    {!query.isLoading && query.isError && <div className="ag-state" role="alert">
      <span>PlayPawa test status could not be loaded.</span>
      <button type="button" className="button button-outline small-button" onClick={() => void query.refetch()} data-testid="button-playpawa-test-retry">Retry</button>
    </div>}
    {!query.isLoading && query.data && !query.data.providerConfigured && <p className="ag-state" role="status">PlayPawa is not configured. No test can be sent.</p>}
    {query.isLoading && <p className="ag-state"><LoaderCircle className="spin" size={16}/> Checking PlayPawa…</p>}
    {query.data?.providerConfigured && <form className="ag-test-form" onSubmit={onSubmit} data-testid="form-playpawa-live-test">
      <div className="ag-test-summary">
        <span><strong>Debit</strong> RWF 100</span>
        <span><strong>Collection credit</strong> RWF 98 · type 1</span>
        <span><strong>Cashback credit</strong> RWF 2 · type 2</span>
        <span><strong>Destination</strong> same number for both credits</span>
      </div>
      <div className="ag-fields ag-fields--confirm">
        <label className="field"><span>Rwanda Mobile Money number</span><input type="tel" required minLength={9} maxLength={16} placeholder="+2507…" value={phone} onChange={event => setPhone(event.target.value)} data-testid="input-playpawa-test-phone"/></label>
        <label className="field"><span>Re-enter final four digits</span><input type="password" required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={last4} onChange={event => setLast4(event.target.value.replace(/\D/g, "").slice(0, 4))} data-testid="input-playpawa-test-last4"/></label>
      </div>
      <label className="ag-ack"><input type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)} data-testid="checkbox-playpawa-test-confirm"/><span>I authorize one live RWF 100 debit and the exact RWF 98 and RWF 2 credits shown above. I will review any provider fee and approve the debit on my phone.</span></label>
      <button className="button button-gold" disabled={submit.isPending || !ack || !normalizeRwandaTestInput(phone) || last4.length !== 4} data-testid="button-playpawa-send-live-test">
        {submit.isPending ? <LoaderCircle className="spin" size={15}/> : <Send size={15}/>} {submit.isPending ? "Sending request…" : "Send live test request"}
      </button>
    </form>}
    {notice && <p className="ag-notice" role="status" data-testid="status-playpawa-test-notice">{notice}</p>}
    <div className="ag-list" aria-live="polite">
      {tests.map(item => <article className="ag-card" key={item.id} data-testid={`card-playpawa-test-${item.id}`}>
        <div className="ag-card-head">
          <div><strong>{item.maskedPhone} · RWF 100</strong><small>RWF 98 collection + RWF 2 cashback · PlayPawa</small></div>
          <span className={`ag-status ag-status--${item.status}`}>{testStatus(item.status)}</span>
        </div>
        <p className="ag-note">{item.status === "awaiting_payer"
          ? "Approve the Mobile Money prompt on the payer's phone, then check status."
          : item.status === "processing"
            ? "The collection has started; waiting for provider confirmation and financial references for both credits."
            : item.status === "paid"
              ? "The provider confirmed the collection and both credits with matching references. This does not independently verify the recipient's wallet balance."
              : item.status === "review"
                ? "Do not submit again. The original request needs reconciliation."
                : item.status === "failed"
                  ? "The provider rejected the request. Check the reason before any new test."
                  : "The provider request is being recorded."}</p>
        {item.collectionId && <p className="ag-reference">Collection ID: <code>{item.collectionId}</code></p>}
        {item.collectionTransferId && <p className="ag-reference">RWF 98 transfer ID: <code>{item.collectionTransferId}</code> · {item.collectionTransferStatus ?? "pending"}</p>}
        {item.collectionNetworkReference && <p className="ag-reference">RWF 98 Mobile Money reference: <code>{item.collectionNetworkReference}</code></p>}
        {item.cashbackTransferId && <p className="ag-reference">RWF 2 cashback transfer ID: <code>{item.cashbackTransferId}</code> · {item.cashbackTransferStatus ?? "pending"}</p>}
        {item.cashbackNetworkReference && <p className="ag-reference">Cashback Mobile Money reference: <code>{item.cashbackNetworkReference}</code></p>}
        {item.failureCode && <p className="ag-error">{item.failureCode.replaceAll("_", " ")}</p>}
        <small className="ag-date">Submitted {new Date(item.requestedAt).toLocaleString()}</small>
        {!["paid", "failed"].includes(item.status) && item.collectionId && item.collectionTransferId && item.cashbackTransferId &&
          <button type="button" className="button button-outline small-button" disabled={refresh.isPending} onClick={() => refresh.mutate(item.id)} data-testid={`button-playpawa-test-refresh-${item.id}`}>
            {refresh.isPending ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>} Check provider status
          </button>}
      </article>)}
    </div>
  </section>;
}

function GiftStart({ gift, onDone }: { gift: MonetixAdminGift; onDone: (text: string) => void }) {
  const qc = useQueryClient();
  const [payerLast4, setPayerLast4] = useState("");
  const [recipientLast4s, setRecipientLast4s] = useState<string[]>(() => gift.recipientCredits.map(() => ""));
  const [ack, setAck] = useState(false);
  const start = useMutation({
    mutationFn: () => startMonetixAdminGift(gift.id, {
      confirmPayerLast4: payerLast4,
      confirmRecipientLast4s: recipientLast4s,
    }),
    onSuccess: async result => {
      setPayerLast4("");
      setRecipientLast4s(gift.recipientCredits.map(() => ""));
      setAck(false);
      onDone(result.status === "awaiting_payer"
        ? `MoPay gift request submitted. ${giftStatus(result.status)}. The payer must approve the Mobile Money prompt.`
        : `MoPay gift request submitted. Status: ${giftStatus(result.status)}. Check the original request; do not send it again.`);
      await qc.invalidateQueries({ queryKey: getGetMonetixAdminGiftsQueryKey() });
    },
    onError: error => onDone(errorMessage(error, "Gift request could not be submitted. Check status before trying again.")),
  });
  const recipientCodesMatch = recipientLast4s.length === gift.recipientCredits.length &&
    recipientLast4s.every((value, index) => value.length === 4 && value === gift.recipientCredits[index]?.maskedPhone.slice(-4));
  return <form className="ag-start" onSubmit={(event: FormEvent) => {
    event.preventDefault();
    if (!ack || payerLast4.length !== 4 || !recipientCodesMatch || start.isPending) return;
    if (!window.confirm(`Send one MoPay ${gift.amount} ${gift.currencyCode} debit prompt to the payer and credit ${gift.recipientCredits.length} approved Revenue Share recipients? Review every recipient and amount. The payer must approve the prompt on their phone.`)) return;
    start.mutate();
  }}>
    <p className="ag-note">MoPay Revenue Share type-1 credits require authorized payees. A separate provider GET must confirm the exact debit and every recipient credit before the gift is marked complete. This confirms provider disbursement, not the recipient's wallet balance. The payer should cancel if the prompt amount differs or shows an extra fee. Uncertain requests are never resent.</p>
    <label className="field ag-confirm-payer"><span>Payer phone last 4</span><input required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={payerLast4} onChange={event => setPayerLast4(event.target.value.replace(/\D/g, "").slice(0, 4))} data-testid={`input-gift-payer-last4-${gift.id}`}/></label>
    <div className="ag-start-recipients">
      {gift.recipientCredits.map((recipient, index) => <label className="field ag-confirm-recipient" key={`${recipient.maskedPhone}-${index}`}>
        <span>{recipient.maskedPhone} · {recipient.amount.toLocaleString()} {gift.currencyCode} · phone last 4</span>
        <input required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={recipientLast4s[index] ?? ""} onChange={event => {
          const value = event.target.value.replace(/\D/g, "").slice(0, 4);
          setRecipientLast4s(current => current.map((item, itemIndex) => itemIndex === index ? value : item));
        }} data-testid={`input-gift-recipient-last4-${gift.id}-${index}`}/>
      </label>)}
    </div>
    <label className="ag-ack"><input type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)}/><span>I reviewed the payer, all recipient numbers and amounts, and confirm the recipients are authorized for Revenue Share type-1 transfers. The payer must approve the prompt.</span></label>
    <button className="button button-gold small-button" disabled={start.isPending || !ack || payerLast4.length !== 4 || !recipientCodesMatch} data-testid={`button-gift-send-${gift.id}`}>
      {start.isPending ? <LoaderCircle className="spin" size={15}/> : <Send size={15}/>} Send one debit prompt
    </button>
  </form>;
}

export function AdminGifts() {
  const qc = useQueryClient();
  const queryKey = getGetMonetixAdminGiftsQueryKey();
  const giftsQuery = useQuery({ queryKey, queryFn: () => getMonetixAdminGifts(), refetchInterval: 30_000 });
  const [giftName, setGiftName] = useState("");
  const [country, setCountry] = useState<GiftCountry>("RW");
  const [payerPhone, setPayerPhone] = useState("");
  const [recipients, setRecipients] = useState<RecipientDraft[]>([{ id: 1, phone: "", amount: "" }]);
  const nextRecipientId = useRef(2);
  const [notice, setNotice] = useState("");
  const create = useMutation({
    mutationFn: (data: MonetixAdminGiftInput) => createMonetixAdminGift(data),
    onSuccess: async () => {
      setGiftName("");
      setPayerPhone("");
      setRecipients([{ id: nextRecipientId.current++, phone: "", amount: "" }]);
      setNotice("Gift draft created. No debit has been requested yet.");
      await qc.invalidateQueries({ queryKey });
    },
    onError: error => setNotice(errorMessage(error, "Gift draft could not be created.")),
  });
  const refresh = useMutation({
    mutationFn: (giftId: string) => refreshMonetixAdminGift(giftId),
    onSuccess: async result => {
      setNotice(`${result.giftName}: ${giftStatus(result.status)}.`);
      await qc.invalidateQueries({ queryKey });
    },
    onError: error => setNotice(errorMessage(error, "The provider status could not be checked. No new debit was sent.")),
  });
  const routes = giftsQuery.data?.routes ?? [];
  const route = routes.find(item => item.countryCode === country);
  const countryInfo = GIFT_COUNTRIES.find(item => item.code === country)!;
  const normalizedPayer = normalizeMoPayGiftPayerInput(payerPhone, country);
  const normalizedRecipients = recipients.map(recipient => ({
    phone: normalizeGiftPhoneInput(recipient.phone, country),
    amount: Number(recipient.amount),
  }));
  const totalAmount = normalizedRecipients.reduce((sum, recipient) =>
    Number.isSafeInteger(recipient.amount) && recipient.amount > 0 ? sum + recipient.amount : sum, 0);
  const recipientNumbersUnique = new Set(normalizedRecipients.map(recipient => recipient.phone)).size === recipients.length;
  const creditsValid = normalizedRecipients.length >= 1 && normalizedRecipients.length <= 20 &&
    normalizedRecipients.every(recipient => recipient.phone && Number.isSafeInteger(recipient.amount) && recipient.amount > 0) &&
    recipientNumbersUnique && Number.isSafeInteger(totalAmount) && totalAmount <= 1_000_000_000_000;
  const giftFormValid = !!route && !!normalizedPayer && creditsValid && giftName.trim().length >= 2;

  useEffect(() => {
    if (routes.length && !routes.some(item => item.countryCode === country)) {
      setCountry(routes.some(item => item.countryCode === "RW") ? "RW" : "TZ");
    }
  }, [routes, country]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!route || !giftFormValid) {
      setNotice("Check the Rwanda MTN payer number, recipient numbers, and each whole-unit amount.");
      return;
    }
    create.mutate({
      giftName: giftName.trim(),
      countryCode: country,
      payerPhone: normalizedPayer,
      recipientCredits: normalizedRecipients.map(recipient => ({
        phone: recipient.phone,
        amount: recipient.amount,
      })),
    });
  };
  const gifts = giftsQuery.data?.gifts ?? [];
  const updateRecipient = (id: number, change: Partial<Pick<RecipientDraft, "phone" | "amount">>) =>
    setRecipients(current => current.map(recipient => recipient.id === id ? { ...recipient, ...change } : recipient));

  return <section className="admin-section ag" aria-label="Send a gift" data-testid="section-admin-gifts">
    <div className="admin-section-heading">
      <div><div className="eyebrow">MOBILE MONEY</div><h2><Gift size={20}/> Send a gift</h2><p>Create a named gift for one payer and multiple recipients. The payer approves one debit on their phone.</p></div>
      <span className="muted-label">{gifts.length} recent gifts</span>
    </div>
    {giftsQuery.isLoading ? <p className="ag-state"><LoaderCircle className="spin" size={16}/> Loading available routes…</p>
      : giftsQuery.isError ? <div className="ag-state" role="alert"><span>Gift routes could not be loaded.</span><button className="button button-outline small-button" onClick={() => void giftsQuery.refetch()}>Retry</button></div>
      : <form className="ag-form" onSubmit={submit} data-testid="form-admin-gift">
        <div className="ag-fields">
          <label className="field"><span>Gift name</span><input required minLength={2} maxLength={100} value={giftName} onChange={event => setGiftName(event.target.value)} placeholder="Example: Birthday gift" data-testid="input-gift-name"/></label>
          <label className="field"><span>Country</span><select required value={country} onChange={event => setCountry(event.target.value as GiftCountry)} data-testid="select-gift-country">
            {GIFT_COUNTRIES.map(option => <option key={option.code} value={option.code} disabled={!routes.some(item => item.countryCode === option.code)}>{option.name}</option>)}
          </select></label>
          <label className="field"><span>Payer MTN phone</span><input type="tel" required autoComplete="tel" minLength={9} maxLength={20} placeholder={country === "RW" ? "+250 78… or +250 79…" : "+255 6… or +255 7…"} value={payerPhone} onChange={event => setPayerPhone(event.target.value)} data-testid="input-gift-payer"/></label>
        </div>
        <div className="ag-recipient-heading">
          <div><strong>Recipients</strong><small>Set a phone and credit amount for each recipient.</small></div>
          <button type="button" className="button button-outline small-button" disabled={recipients.length >= 20} onClick={() => setRecipients(current => [...current, { id: nextRecipientId.current++, phone: "", amount: "" }])} data-testid="button-gift-add-recipient"><Plus size={14}/> Add recipient</button>
        </div>
        <div className="ag-recipient-list">
          {recipients.map((recipient, index) => {
            const normalizedPhone = normalizeGiftPhoneInput(recipient.phone, country);
            return <div className="ag-recipient-row" key={recipient.id} data-testid={`gift-recipient-row-${index}`}>
              <label className="field"><span>Recipient {index + 1} phone</span><input type="tel" required autoComplete="tel" minLength={9} maxLength={20} placeholder={country === "RW" ? "+250 7…" : "+255 6… or +255 7…"} value={recipient.phone} onChange={event => updateRecipient(recipient.id, { phone: event.target.value })} aria-invalid={!!recipient.phone && !normalizedPhone} data-testid={`input-gift-recipient-${index}`}/></label>
              <label className="field"><span>Credit amount ({countryInfo.currency})</span><input type="number" required min="1" max="1000000000000" step="1" value={recipient.amount} onChange={event => updateRecipient(recipient.id, { amount: event.target.value })} data-testid={`input-gift-recipient-amount-${index}`}/></label>
              <button type="button" className="button button-outline small-button ag-remove-recipient" disabled={recipients.length === 1} aria-label={`Remove recipient ${index + 1}`} onClick={() => setRecipients(current => current.filter(item => item.id !== recipient.id))} data-testid={`button-gift-remove-recipient-${index}`}><Trash2 size={15}/></button>
            </div>;
          })}
        </div>
        <div className="ag-total" aria-live="polite"><span>One debit total</span><strong>{totalAmount.toLocaleString()} {countryInfo.currency}</strong></div>
        {!route && <p className="ag-state" role="status"><AlertTriangle size={16}/> No MoPay gift route is available for {countryInfo.name}. This integration currently supports Rwanda only; no payment can be created for this country.</p>}
        {route && <p className="ag-note">The MoPay route is available for Rwanda only. Tanzania is not supported by this MoPay integration. Each credit uses Revenue Share type 1 and recipients must be authorized payees. Creating a draft sends no money; after review, one debit is submitted with all credits, and the payer approves the prompt on their phone. Cancel if the prompt adds a fee. Separate provider GET checks must confirm the debit and every credit; uncertain requests are never retried.</p>}
        <button className="button button-gold" disabled={create.isPending || !giftFormValid} data-testid="button-gift-create">{create.isPending ? "Saving draft…" : "Create gift draft"}</button>
      </form>}
    {notice && <p className="ag-notice" role="status" data-testid="status-gift-notice">{notice}</p>}
    <div className="ag-list" aria-live="polite">
      {gifts.map(gift => <article className="ag-card" key={gift.id} data-testid={`card-gift-${gift.id}`}>
        <div className="ag-card-head">
          <div><strong>{gift.giftName}</strong><small>{gift.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })} {gift.currencyCode} · {gift.countryCode} · {gift.provider}</small></div>
          <span className={`ag-status ag-status--${gift.status}`}>{giftStatus(gift.status)}</span>
        </div>
        <div className="ag-phone-row"><span>Payer <b>{gift.maskedPayerPhone}</b></span><span>{gift.recipientCredits.length} recipient{gift.recipientCredits.length === 1 ? "" : "s"}</span></div>
        <div className="ag-credit-list">
          {gift.recipientCredits.map((recipient, index) => <div className="ag-credit-row" key={`${recipient.maskedPhone}-${index}`}>
            <span><b>{recipient.maskedPhone}</b><small>{recipient.amount.toLocaleString()} {gift.currencyCode} · {giftCreditStatus(recipient.status)}</small></span>
            {recipient.reference && <code title="Provider transfer reference">{recipient.reference}</code>}
          </div>)}
        </div>
        {gift.providerTransactionId && <p className="ag-reference">Provider collection ID: <code>{gift.providerTransactionId}</code></p>}
        {gift.debitReference && <p className="ag-reference">Debit reference: <code>{gift.debitReference}</code></p>}
        {gift.failureCode && <p className="ag-error">{gift.failureCode.replaceAll("_", " ")}</p>}
        {gift.status === "paid" && gift.provider === "PlayPawa (MoPay)" && <p className="ag-note">Separate MoPay GET checks confirmed the debit and every Revenue Share transfer. This is provider confirmation, not an independent recipient-wallet receipt.</p>}
        <small className="ag-date">Created {new Date(gift.requestedAt).toLocaleString()}</small>
        {gift.status === "draft" && gift.provider === "PlayPawa (MoPay)" ? <details className="ag-disclosure">
          <summary>Review and send</summary>
          <GiftStart gift={gift} onDone={setNotice}/>
        </details> : gift.status === "draft"
          ? <p className="ag-note">This is an unsent draft on the old BeSoft route. Create a new MoPay draft to send it.</p>
          : !["paid", "failed"].includes(gift.status) && gift.providerTransactionId
            ? <button type="button" className="button button-outline small-button" disabled={refresh.isPending} onClick={() => refresh.mutate(gift.id)} data-testid={`button-gift-refresh-${gift.id}`}>
              {refresh.isPending ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>} Check status
            </button>
            : null}
      </article>)}
    </div>
    <PlayPawaTest/>
  </section>;
}
