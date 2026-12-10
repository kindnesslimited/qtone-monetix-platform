import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Banknote, CheckCircle2, Download, KeyRound, Landmark, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import {
  getGetQtoneCompanyFinanceReportQueryKey,
  getGetQtoneCompanyPaymentPolicyQueryKey,
  getGetQtoneCreatorDashboardQueryKey,
  getGetQtoneMyCashoutsQueryKey,
  getListQtoneAdminCashoutsQueryKey,
  getListQtoneCashoutBatchesQueryKey,
  useConfirmQtoneCompanyPaymentPolicy,
  useGetQtoneCompanyFinanceReport,
  useGetQtoneCompanyPaymentPolicy,
  useProposeQtoneCompanyPaymentPolicy,
  useRecordQtoneCompanySupplierCost,
  useRefreshQtoneCompanySettlement,
  useStartQtoneCompanySettlement,
} from "@workspace/api-client-react";
import type {
  CompanyFinanceAuditEntry,
  CompanyFinanceReport,
  CompanyPaymentPolicy,
  CompanyPaymentPolicyView,
  CompanyPolicyChallenge,
  CompanySettlement,
} from "@workspace/api-client-react";
import { brandName, brandText, businessPartnerName } from "@/lib/platform-brand";
import "./company-finance.css";
import "./membership.css";
import { FundExchangePanel } from "./fund-exchange";
import auditProtectionSql from "../../../lib/db/src/schema/company-finance-audit.sql?raw";

type Party = "siga" | "besoft" | "main" | "creator";
const PARTIES: Party[] = ["siga", "besoft", "main", "creator"];
const PARTY_LABEL: Record<Party, string> = { siga: businessPartnerName, besoft: "BESOFT", main: "Main company", creator: "Creator fund" };
const UTIL_KEYS = ["mtnAirtime", "airtelAirtime"] as const;
const UTIL_LABEL: Record<(typeof UTIL_KEYS)[number], string> = { mtnAirtime: "MTN airtime", airtelAirtime: "Airtel airtime" };
const CATEGORIES = ["electricity", "airtime", "voiceDataBundle", "mtnAirtime", "airtelAirtime", "startimes", "rra", "other"] as const;
const MEMBER_METHODS = [["besoft", "Mobile money (BESOFT)"], ["stripe", "Card (Stripe)"], ["paypal", "PayPal"]] as const;
const PENDING = ["starting", "awaiting_debit", "processing", "review", "partial"];

function errorText(error: unknown): string {
  let raw = error instanceof Error ? error.message : "The request could not be completed.";
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data?: { error?: unknown } }).data;
    if (typeof data?.error === "string") raw = data.error;
  }
  if (/<(?:!doctype|html|body|script)\b/i.test(raw)) {
    return "The server could not complete this request. No unverified change was activated. Refresh and try again; if this continues, the administrator must check the payment-settings setup.";
  }
  return brandText(raw);
}
const fmt = (n: number | string) => {
  const v = typeof n === "string" ? Number(n) : n;
  return Number.isFinite(v) ? `${new Intl.NumberFormat("en-RW", { maximumFractionDigits: 0 }).format(v)} RWF` : `${n} RWF`;
};
const label = (s: string) => s.replaceAll("_", " ");
const when = (s: string) => new Date(s).toLocaleString();
const bpsPct = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const clone = (p: CompanyPaymentPolicy): CompanyPaymentPolicy => JSON.parse(JSON.stringify(p));
const newKey = () => crypto.randomUUID();

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  return now;
}

export function CompanyFinancePanel() {
  return brandName === "MONETIX" ? <FundExchangePanel admin/> : <QtoneCompanyFinancePanel/>;
}

function QtoneCompanyFinancePanel() {
  const policy = useGetQtoneCompanyPaymentPolicy({ query: { queryKey: getGetQtoneCompanyPaymentPolicyQueryKey(), refetchOnMount: "always" } });
  const report = useGetQtoneCompanyFinanceReport({ query: { queryKey: getGetQtoneCompanyFinanceReportQueryKey(), refetchOnMount: "always", staleTime: 15_000, refetchInterval: 15_000 } });
  return <section className="cf" aria-label="Company payment settings and finance reports" data-testid="company-finance-panel">
    <header className="cf-head">
      <div><div className="eyebrow">COMPANY FINANCE</div><h3><Landmark size={18}/> Payment &amp; commission settings</h3></div>
      <button className="button button-outline small-button" onClick={() => { policy.refetch(); report.refetch(); }} data-testid="button-cf-refresh"><RefreshCw size={14}/> Refresh</button>
    </header>
    {policy.isLoading ? <Skeleton rows={4}/> : policy.isError || !policy.data
      ? <p role="alert" className="cf-alert">Payment policy could not be loaded. <button className="text-button" onClick={() => policy.refetch()}>Retry</button></p>
      : <PolicyEditor view={policy.data}/>}
    {report.isLoading ? <Skeleton rows={6}/> : report.isError || !report.data
      ? <p role="alert" className="cf-alert">Finance report could not be loaded. <button className="text-button" onClick={() => report.refetch()}>Retry</button></p>
      : <>
        <ReportView report={report.data} policyVersion={policy.data?.version}/>
        <SettlementSection report={report.data} view={policy.data}/>
        <FundExchangePanel admin/>
        <AuditLog entries={report.data.audit}/>
      </>}
  </section>;
}

function Skeleton({ rows }: { rows: number }) {
  return <div className="cf-skel" aria-busy="true">{Array.from({ length: rows }, (_, i) => <span key={i}/>)}</div>;
}

/* ───────────── Policy editor + OTP approval ───────────── */

function PolicyEditor({ view }: { view: CompanyPaymentPolicyView }) {
  const qc = useQueryClient();
  const propose = useProposeQtoneCompanyPaymentPolicy();
  const confirm = useConfirmQtoneCompanyPaymentPolicy();
  const [draft, setDraft] = useState<CompanyPaymentPolicy>(() => clone(view.config));
  const [pending, setPending] = useState<{ challenge: CompanyPolicyChallenge; frozen: CompanyPaymentPolicy } | null>(null);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const now = useNow();
  const expired = pending ? new Date(pending.challenge.expiresAt).getTime() <= now : false;
  const locked = !!pending;
  const shown = pending ? pending.frozen : draft;

  const set = (fn: (p: CompanyPaymentPolicy) => void) => { if (locked) return; setDraft(cur => { const n = clone(cur); fn(n); return n; }); };
  const intVal = (v: string) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const pctToBps = (v: string) => Math.min(10000, Math.max(0, Math.round(Number(v || 0) * 100)));

  const validate = (p: CompanyPaymentPolicy): string | null => {
    if (PARTIES.some(k => !p.accounts[k].trim())) return "Enter all four settlement account numbers.";
    if (p.sigaShareBps + p.besoftShareBps + (p.creatorShareBps ?? 0) !== 10000) return `${businessPartnerName}, BESOFT and Creator Fund shares must balance before saving.`;
    if (p.airtimeAllocationBps.customerCashback + p.airtimeAllocationBps.siga + p.airtimeAllocationBps.besoft + (p.airtimeAllocationBps.creator ?? 0) > 10000) return "Airtime and bundle allocations cannot exceed 100%; the remainder is collected by the main account.";
    if ((["electricity", "startimes"] as const).some(category =>
      p.utilityDirectAllocationBps[category].customerCashback +
      p.utilityDirectAllocationBps[category].creator +
      p.utilityDirectAllocationBps[category].besoft > 10000)) {
      return "Electricity and StarTimes direct shares cannot exceed 100%; the remainder is collected by the main account.";
    }
    if (p.rraBands.length < 1) return "Add at least one RRA bracket.";
    for (const b of p.rraBands) {
      if (b.min < 1 || (b.max !== null && b.max < b.min)) return "Each RRA bracket needs min ≥ 1 and max ≥ min (or open-ended).";
      if (b.agentEarning > b.serviceCharge) return "Agent earning cannot exceed the bracket service charge.";
    }
    if (p.productMappings.some(m => !m.productId.trim())) return "Every supplier product mapping needs a product ID.";
    return null;
  };

  const request = (e: FormEvent) => {
    e.preventDefault();
    if (view.auditProtectionReady === false) return setNotice("Complete the one-time audit protection setup shown above, then refresh before requesting a code.");
    const err = validate(draft);
    if (err) return setNotice(err);
    const frozen = clone(draft);
    setNotice("");
    propose.mutate({ data: frozen }, {
      onSuccess: challenge => { setPending({ challenge, frozen }); setCode(""); setNotice(`Code sent to ${challenge.maskedEmail}.`); },
      onError: er => setNotice(errorText(er)),
    });
  };
  const verify = (e: FormEvent) => {
    e.preventDefault();
    if (!pending || expired || !/^\d{6}$/.test(code)) return;
    confirm.mutate({ data: { proposalId: pending.challenge.proposalId, code } }, {
      onSuccess: async result => {
        setPending(null); setCode(""); setDraft(clone(result.config));
        setNotice(`Policy version ${result.version} approved and ${result.active ? "active" : "recorded (not active)"}.`);
        qc.setQueryData(getGetQtoneCompanyPaymentPolicyQueryKey(), result);
        await Promise.all([
          qc.invalidateQueries({ queryKey: getGetQtoneCompanyPaymentPolicyQueryKey() }),
          qc.invalidateQueries({ queryKey: getGetQtoneCompanyFinanceReportQueryKey() }),
          qc.invalidateQueries({ queryKey: getListQtoneAdminCashoutsQueryKey() }),
          qc.invalidateQueries({ queryKey: getListQtoneCashoutBatchesQueryKey() }),
          qc.invalidateQueries({ queryKey: getGetQtoneMyCashoutsQueryKey() }),
          qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() }),
        ]);
      },
      onError: er => setNotice(errorText(er)),
    });
  };
  const discard = () => { setPending(null); setCode(""); setNotice("Approval cancelled. The draft is editable again; the earlier code cannot be reused for new changes."); };

  const changed = JSON.stringify(draft) !== JSON.stringify(view.config);

  return <div className="cf-block">
    <div className={`cf-state ${view.active ? "is-active" : "is-draft"}`} data-testid="status-policy">
      {view.active
        ? <><CheckCircle2 size={16}/> Active policy version {view.version}{view.approvedAt ? ` · approved ${when(view.approvedAt)}` : ""}</>
        : <><AlertTriangle size={16}/> Unapproved draft{view.version ? ` (version ${view.version})` : ""}. No commission policy is active until an emailed six-digit code is verified.</>}
    </div>
    {locked && <p className="cf-note"><KeyRound size={15}/> Changes are frozen while approval is pending. The code below approves exactly the values shown.</p>}

    {view.auditProtectionReady === false && <aside className="cf-alert" role="alert">
      <strong>One-time database setup required</strong>
      <p>Financial changes are blocked until the audit log is protected. No settings have changed and no transfer has started.</p>
      <ol>
        <li>In Replit, open Database → Production → SQL console.</li>
        <li>Copy and run the audit-protection SQL below. It adds protection; it does not delete records or transfer money.</li>
        <li>Return here, select Refresh, then request your email approval code.</li>
      </ol>
      <details><summary>Audit-protection SQL</summary>
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{auditProtectionSql}</pre>
        <button type="button" className="button button-outline small-button" onClick={async () => {
          try { await navigator.clipboard.writeText(auditProtectionSql); setNotice("Audit-protection SQL copied. Run it in the production database SQL console."); }
          catch { setNotice("Copy the SQL manually from the expanded instructions."); }
        }}>Copy setup SQL</button>
      </details>
    </aside>}
    <form onSubmit={request}>
      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Settlement accounts</legend>
        <div className="cf-grid">
          {PARTIES.map(k => <label className="field" key={k}><span>{PARTY_LABEL[k]} account</span>
            <input value={shown.accounts[k]} inputMode="tel" onChange={e => set(p => { p.accounts[k] = e.target.value; })} data-testid={`input-account-${k}`}/></label>)}
        </div>
      </fieldset>

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Airtime commission (% of service amount)</legend>
        <div className="cf-grid">
          {UTIL_KEYS.map(k => <label className="field" key={k}><span>{UTIL_LABEL[k]} <small>{shown.utilityCommissionBps[k]} bps</small></span>
            <input type="number" min="0" max="100" step="0.01" value={shown.utilityCommissionBps[k] / 100} onChange={e => set(p => { p.utilityCommissionBps[k] = pctToBps(e.target.value); })} data-testid={`input-commission-${k}`}/></label>)}
        </div>
        <p className="muted-label">Electricity and StarTimes use the direct allocations below, calculated from the full service amount.</p>
      </fieldset>

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Airtime and bundle direct split (% of service amount)</legend>
        <button type="button" className="button button-outline small-button" disabled={locked || propose.isPending}
          onClick={() => set(p => {
            p.airtimeAllocationBps = { ...p.airtimeAllocationBps, customerCashback: 100, siga: 50, besoft: 75, creator: 100 };
          })} data-testid="button-set-requested-airtime-split">
          Set requested airtime and bundle split
        </button>
        <div className="cf-grid">
          {([
            ["customerCashback", "Customer cashback"],
            ["siga", businessPartnerName],
            ["besoft", "BESOFT"],
            ["creator", "Creator Fund"],
          ] as const).map(([key, name]) => <label className="field" key={key}>
            <span>{name} <small>{shown.airtimeAllocationBps[key] ?? 0} bps</small></span>
            <input type="number" min="0" max="100" step="0.01" value={(shown.airtimeAllocationBps[key] ?? 0) / 100}
              onChange={e => set(p => { p.airtimeAllocationBps[key] = pctToBps(e.target.value); })}
              data-testid={`input-airtime-allocation-${key}`}/>
          </label>)}
          <div className="cf-derived">
            <span>Main collection remainder</span>
            <strong data-testid="text-airtime-main-remainder">
              {bpsPct(10000 - shown.airtimeAllocationBps.customerCashback - shown.airtimeAllocationBps.siga - shown.airtimeAllocationBps.besoft - (shown.airtimeAllocationBps.creator ?? 0))}
            </strong>
          </div>
        </div>
        <p className="muted-label">For Mobile Money airtime and voice/data bundle orders. Each percentage is rounded down to whole RWF; the remainder goes to the main collection account. Cashback is credited to the paying phone. Changes require email OTP approval and apply only to new orders.</p>
      </fieldset>

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Electricity and StarTimes direct split (% of service amount)</legend>
        {(["electricity", "startimes"] as const).map(category => {
          const categoryLabel = category === "startimes" ? "StarTimes" : "Electricity";
          const split = shown.utilityDirectAllocationBps[category];
          const remaining = 10000 - split.customerCashback - split.creator - split.besoft;
          return <div className="cf-direct-utility" key={category}>
            <h4>{categoryLabel}</h4>
            <div className="cf-grid">
              {([
                ["customerCashback", "Customer cashback"],
                ["creator", "Creator Fund"],
                ["besoft", "BESOFT"],
              ] as const).map(([key, name]) => <label className="field" key={key}>
                <span>{name} <small>{split[key]} bps</small></span>
                <input type="number" min="0" max="100" step="0.01" value={split[key] / 100}
                  onChange={e => set(p => { p.utilityDirectAllocationBps[category][key] = pctToBps(e.target.value); })}
                  data-testid={`input-${category}-allocation-${key}`}/>
              </label>)}
              <div className="cf-derived">
                <span>Main collection remainder</span>
                <strong data-testid={`text-${category}-main-remainder`}>{bpsPct(remaining)}</strong>
              </div>
            </div>
          </div>;
        })}
        <p className="muted-label">Configured cashback and company shares are shown in the policy fields above. Credits are sent only after successful payment, and some services require Mobile Money. Changes require email OTP approval and apply only to new orders.</p>
      </fieldset>

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Commission allocation</legend>
        <div className="cf-grid">
          <label className="field"><span>{businessPartnerName} share % <small>{shown.sigaShareBps} bps</small></span><input type="number" min="0" max="100" step="0.01" value={shown.sigaShareBps / 100} onChange={e => set(p => { p.sigaShareBps = pctToBps(e.target.value); })} data-testid="input-share-siga"/></label>
          <label className="field"><span>BESOFT share % <small>{shown.besoftShareBps} bps</small></span><input type="number" min="0" max="100" step="0.01" value={shown.besoftShareBps / 100} onChange={e => set(p => { p.besoftShareBps = pctToBps(e.target.value); })} data-testid="input-share-besoft"/></label>
          <label className="field"><span>Creator Fund share %</span><input type="number" min="0" max="100" step="0.01" value={(shown.creatorShareBps ?? 0) / 100} onChange={e => set(p => { p.creatorShareBps = pctToBps(e.target.value); p.creatorContributionBps = 0; })} data-testid="input-share-creator"/></label>
          {brandName === "QTONE" && <label className="field"><span>New QTONE subscriptions · net contribution % · USD held separately</span><input type="number" min="0" max="100" step="0.01" value={(shown.subscriptionCreatorShareBps ?? 0) / 100} onChange={e => set(p => { p.subscriptionCreatorShareBps = pctToBps(e.target.value); })} data-testid="input-subscription-creator-share"/></label>}
          <div className={`cf-derived ${shown.sigaShareBps + shown.besoftShareBps + (shown.creatorShareBps ?? 0) === 10000 ? "" : "cf-bad"}`}><span>Total earnings split</span><strong data-testid="text-split-sum">{bpsPct(shown.sigaShareBps + shown.besoftShareBps + (shown.creatorShareBps ?? 0))}</strong></div>
        </div>
        <p className="muted-label">Configured shares divide commissions and net earnings—not customer tax or supplier principal. Changes apply only to future transactions.</p>
      </fieldset>

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>RRA brackets (service charge &amp; agent earning, RWF)</legend>
        <div className="cf-table-wrap"><table className="cf-table cf-edit">
          <thead><tr><th>Min</th><th>Max (blank = open)</th><th>Service charge</th><th>Agent earning</th><th/></tr></thead>
          <tbody>{shown.rraBands.map((b, i) => <tr key={i}>
            <td data-label="Min"><input type="number" min="1" step="1" value={b.min} onChange={e => set(p => { p.rraBands[i].min = intVal(e.target.value); })} data-testid={`input-rra-min-${i}`}/></td>
            <td data-label="Max"><input type="number" min="1" step="1" value={b.max ?? ""} onChange={e => set(p => { p.rraBands[i].max = e.target.value === "" ? null : intVal(e.target.value); })} data-testid={`input-rra-max-${i}`}/></td>
            <td data-label="Service charge"><input type="number" min="0" step="1" value={b.serviceCharge} onChange={e => set(p => { p.rraBands[i].serviceCharge = intVal(e.target.value); })} data-testid={`input-rra-charge-${i}`}/></td>
            <td data-label="Agent earning"><input type="number" min="0" step="1" value={b.agentEarning} onChange={e => set(p => { p.rraBands[i].agentEarning = intVal(e.target.value); })} data-testid={`input-rra-agent-${i}`}/></td>
            <td><button type="button" className="cf-icon" aria-label="Remove bracket" disabled={shown.rraBands.length <= 1} onClick={() => set(p => { p.rraBands.splice(i, 1); })} data-testid={`button-rra-remove-${i}`}><Trash2 size={14}/></button></td>
          </tr>)}</tbody>
        </table></div>
        <button type="button" className="button button-outline small-button" disabled={shown.rraBands.length >= 30} onClick={() => set(p => { const last = p.rraBands[p.rraBands.length - 1]; p.rraBands.push({ min: last?.max ? last.max + 1 : 1, max: null, serviceCharge: 0, agentEarning: 0 }); })} data-testid="button-rra-add"><Plus size={14}/> Add bracket</button>
      </fieldset>

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Customer Mobile Money choices</legend>
        <div className="cf-switches">
          {([
            ["mopay", "M Mobile Money · MoPay / PlayPawa"],
            ["besoft", "B Mobile Money · BeSoft"],
          ] as const).map(([key, name]) => <label className="cf-switch" key={key}>
            <span><strong>{name}</strong></span>
            <input type="checkbox" role="switch" aria-label={name}
              checked={shown.customerMobileMoneyProviders?.[key] ?? true}
              onChange={event => set(policy => {
                policy.customerMobileMoneyProviders = {
                  mopay: policy.customerMobileMoneyProviders?.mopay ?? true,
                  besoft: policy.customerMobileMoneyProviders?.besoft ?? true,
                  [key]: event.target.checked,
                };
              })}
              data-testid={`switch-customer-provider-${key}`}/>
          </label>)}
        </div>
        <p className="muted-label">M Mobile Money is the default for new Rwanda payments when enabled. B Mobile Money remains an alternative; switch either provider on or off here. Existing payment attempts keep their original provider and status checks. Changes require email OTP approval.</p>
      </fieldset>

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Supplier product mappings</legend>
        {shown.productMappings.length === 0 && <p className="muted-label">No products mapped. Unmapped products are not covered by the policy.</p>}
        <div className="cf-maps">{shown.productMappings.map((m, i) => <div className="cf-map" key={i}>
          <input aria-label="Supplier product ID" placeholder="Supplier product ID" value={m.productId} maxLength={100} onChange={e => set(p => { p.productMappings[i].productId = e.target.value; })} data-testid={`input-map-product-${i}`}/>
          <select aria-label="Category" value={m.category} onChange={e => set(p => { p.productMappings[i].category = e.target.value as (typeof CATEGORIES)[number]; })} data-testid={`select-map-category-${i}`}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c === "voiceDataBundle" ? "Voice/data bundle" : c}</option>)}
          </select>
          <button type="button" className="cf-icon" aria-label="Remove mapping" onClick={() => set(p => { p.productMappings.splice(i, 1); })} data-testid={`button-map-remove-${i}`}><Trash2 size={14}/></button>
        </div>)}</div>
        <button type="button" className="button button-outline small-button" disabled={shown.productMappings.length >= 200} onClick={() => set(p => { p.productMappings.push({ productId: "", category: "other" }); })} data-testid="button-map-add"><Plus size={14}/> Add mapping</button>
      </fieldset>

      {brandName === "QTONE" && <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Membership payment methods (RWF1500 · 30 days)</legend>
        <div className="cf-switches">
          {MEMBER_METHODS.map(([k, name]) => <label className="cf-switch" key={k}>
            <span><strong>{name}</strong></span>
            <input type="checkbox" role="switch" aria-label={`${name} membership checkout`} checked={shown.membershipPaymentMethods?.[k] ?? true}
              onChange={e => set(p => { p.membershipPaymentMethods = { besoft: p.membershipPaymentMethods?.besoft ?? true, stripe: p.membershipPaymentMethods?.stripe ?? true, paypal: p.membershipPaymentMethods?.paypal ?? true, [k]: e.target.checked }; })}
              data-testid={`switch-membership-${k}`}/>
          </label>)}
        </div>
        <p className="muted-label">These switches control only NEW membership checkouts. Existing membership payments can still be checked and confirmed, and utility payment integrations are not affected. Changes require email OTP approval.</p>
      </fieldset>}

      <fieldset disabled={locked || propose.isPending} className="cf-fields">
        <legend>Company funding method</legend>
        <div className="cf-radio">
          {(["payer_funded", "merchant_balance"] as const).map(m => <label key={m} className={shown.companyFundingMethod === m ? "is-on" : ""}>
            <input type="radio" name="funding" checked={shown.companyFundingMethod === m} onChange={() => set(p => { p.companyFundingMethod = m; })} data-testid={`radio-funding-${m}`}/>
            <span><strong>{m === "payer_funded" ? "Payer-funded phone debit" : "Merchant balance"}</strong><small>{m === "payer_funded" ? `Company transfers are funded by one debit prompt on the ${businessPartnerName} funding phone.` : "In-app company transfers are disabled; settle from the provider balance outside this screen."}</small></span>
          </label>)}
        </div>
      </fieldset>

      {!locked && <div className="cf-actions">
        <button className="button button-gold" disabled={view.auditProtectionReady === false || propose.isPending || !changed && view.active} data-testid="button-request-otp">
          <ShieldCheck size={15}/> {propose.isPending ? "Sending code…" : "Request approval code"}
        </button>
        {changed && <button type="button" className="text-button" onClick={() => setDraft(clone(view.config))} data-testid="button-reset-draft">Discard edits</button>}
      </div>}
    </form>

    {pending && <form className="cf-otp" onSubmit={verify} data-testid="form-otp">
      <p>Code sent to <strong data-testid="text-otp-destination">{pending.challenge.maskedEmail}</strong>. {expired
        ? <strong className="cf-bad">This code expired at {when(pending.challenge.expiresAt)}. Request a fresh code.</strong>
        : <>Expires {when(pending.challenge.expiresAt)} ({Math.max(0, Math.ceil((new Date(pending.challenge.expiresAt).getTime() - now) / 1000))}s).</>}</p>
      <label className="field"><span>Six-digit code</span>
        <input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} disabled={expired} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} data-testid="input-otp"/></label>
      <div className="cf-actions">
        {expired
          ? <button type="button" className="button button-gold" disabled={propose.isPending} onClick={() => { const frozen = pending.frozen; propose.mutate({ data: frozen }, { onSuccess: challenge => { setPending({ challenge, frozen }); setCode(""); setNotice(`New code sent to ${challenge.maskedEmail}.`); }, onError: er => setNotice(errorText(er)) }); }} data-testid="button-otp-fresh">{propose.isPending ? "Sending…" : "Request fresh code"}</button>
          : <button className="button button-gold" disabled={confirm.isPending || code.length !== 6} data-testid="button-otp-verify">{confirm.isPending ? "Verifying…" : "Verify & activate"}</button>}
        <button type="button" className="text-button" onClick={discard} data-testid="button-otp-cancel">Cancel and edit</button>
      </div>
    </form>}
    {notice && <p className="cashout-result" role="status" data-testid="text-policy-notice">{notice}</p>}
  </div>;
}

/* ───────────── Report ───────────── */

function ReportView({ report, policyVersion }: { report: CompanyFinanceReport; policyVersion?: number }) {
  const t = report.totalsRwf;
  const paid = report.actualCompanyPaidRwf;
  const creatorAlloc = Number(t.creator ?? 0);
  const creatorRecv = Number(report.actualCreatorFundsReceivedRwf);
  const uncategorised = Object.keys(t).filter(k => !["siga", "besoft", "main", "creator", "commission", "cashback", "tax", "serviceCharge", "agent", "supplierCost", "service", "total"].includes(k));
  const unknown = report.rows.filter(r => r.supplierCost === null);

  const exportCsv = () => {
    const keys = Array.from(new Set(report.rows.flatMap(r => Object.keys(r.amountsRwf))));
    const head = ["orderId", "createdAt", "policyVersion", "category", "status", "serviceAmount", "collectedAmount", "supplierCost", "costReference", "collectionReference", "deliveryReference", ...keys];
    const esc = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const lines = [head.join(","), ...report.rows.map(r => [r.orderId, r.createdAt, r.policyVersion, r.category, r.status, r.serviceAmount, r.collectedAmount, r.supplierCost, r.costReference, r.collectionReference, r.deliveryReference, ...keys.map(k => r.amountsRwf[k])].map(esc).join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `company-finance-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return <div className="cf-block">
    <div className="cf-head"><div><div className="eyebrow">REPORT · {report.currencyCode}</div><h4>Company finance report</h4></div>
      <button className="button button-outline small-button" disabled={report.rows.length === 0} onClick={exportCsv} data-testid="button-export-csv"><Download size={14}/> CSV</button></div>
    <dl className="cf-totals">
      <div><dt>Total collections</dt><dd data-testid="text-total-collections">{fmt(report.totalCollectionsRwf)}</dd></div>
      <div><dt>Policy-covered collections</dt><dd data-testid="text-covered-collections">{fmt(report.policyCoveredCollectionsRwf)}</dd></div>
      <div><dt>Commission</dt><dd>{t.commission !== undefined ? fmt(t.commission) : "—"}</dd></div>
      <div className={report.unknownCostCount ? "is-warn" : ""}><dt>Orders with unknown supplier cost</dt><dd data-testid="text-unknown-cost">{report.unknownCostCount}</dd></div>
    </dl>
    <div className="cf-table-wrap"><table className="cf-table">
      <thead><tr><th>Recipient</th><th>Allocated</th><th>Actually paid / received</th><th>Difference</th><th>Available</th></tr></thead>
      <tbody>
        {(["siga", "besoft", "main"] as const).map(k => <tr key={k}>
          <td data-label="Recipient">{PARTY_LABEL[k]}</td>
          <td data-label="Allocated">{t[k] !== undefined ? fmt(t[k]) : "—"}</td>
          <td data-label="Paid">{paid[k] !== undefined ? fmt(paid[k]) : fmt(0)}</td>
          <td data-label="Difference">{t[k] !== undefined ? fmt(Number(t[k]) - Number(paid[k] ?? 0)) : "—"}</td>
          <td data-label="Available">{report.availableRwf[k] !== undefined ? fmt(report.availableRwf[k]) : "—"}</td>
        </tr>)}
        <tr>
          <td data-label="Recipient">Creator fund</td>
          <td data-label="Allocated">{t.creator !== undefined ? fmt(t.creator) : "—"}</td>
          <td data-label="Received">{fmt(report.actualCreatorFundsReceivedRwf)}</td>
          <td data-label="Difference" data-testid="text-creator-diff">{fmt(creatorAlloc - creatorRecv)}</td>
          <td data-label="Available">{report.availableRwf.creator !== undefined ? fmt(report.availableRwf.creator) : "—"}</td>
        </tr>
      </tbody>
    </table></div>
    <dl className="cf-totals cf-totals-sm">
      <div><dt>Service value</dt><dd>{t.service !== undefined ? fmt(t.service) : "—"}</dd></div>
      <div><dt>Ledger total</dt><dd>{t.total !== undefined ? fmt(t.total) : "—"}</dd></div>
      <div><dt>Confirmed supplier cost</dt><dd>{t.supplierCost !== undefined ? fmt(t.supplierCost) : "—"}</dd></div>
      <div><dt>Customer cashback allocated</dt><dd>{t.cashback !== undefined ? fmt(t.cashback) : "—"}</dd></div>
      <div><dt>RRA tax</dt><dd data-testid="text-rra-tax">{t.tax !== undefined ? fmt(t.tax) : "—"}</dd></div>
      <div><dt>RRA service charges</dt><dd data-testid="text-rra-service">{t.serviceCharge !== undefined ? fmt(t.serviceCharge) : "—"}</dd></div>
      <div><dt>RRA agent earnings</dt><dd data-testid="text-rra-agent">{t.agent !== undefined ? fmt(t.agent) : "—"}</dd></div>
      {uncategorised.map(k => <div key={k}><dt>{label(k)}</dt><dd>{fmt(t[k])}</dd></div>)}
    </dl>
    <p className="cf-note"><AlertTriangle size={15}/> Gross collections for orders without a confirmed supplier cost are never counted as other-services earnings. Settlement capability: <strong>{label(report.settlementCapability)}</strong>.</p>

    {unknown.length > 0 && <SupplierCostForm orders={unknown.map(r => ({ id: r.orderId, label: `${r.orderId.slice(0, 8)} · ${r.category} · ${fmt(r.collectedAmount)}` }))}/>}

    <h4 className="cf-sub">Ledger</h4>
    {report.rows.length === 0 ? <div className="cf-empty">No policy ledger rows yet. Rows appear once collections are recorded under an approved policy.</div>
      : <div className="cf-table-wrap"><table className="cf-table cf-ledger">
        <thead><tr><th>Time</th><th>Order</th><th>Policy</th><th>Category</th><th>Service / collected</th><th>Supplier cost</th><th>Collection ref</th><th>Delivery ref</th><th>Allocations</th><th>Status</th></tr></thead>
        <tbody>{report.rows.map(r => <tr key={r.orderId} data-testid={`row-ledger-${r.orderId}`}>
          <td data-label="Time">{when(r.createdAt)}</td>
          <td data-label="Order" className="cf-mono">{r.orderId}</td>
          <td data-label="Policy">v{r.policyVersion}{policyVersion !== undefined && r.policyVersion !== policyVersion ? " (older)" : ""}</td>
          <td data-label="Category">{r.category}</td>
          <td data-label="Service / collected">{fmt(r.serviceAmount)} / {fmt(r.collectedAmount)}</td>
          <td data-label="Supplier cost">{r.supplierCost === null ? <span className="cf-bad">Unknown</span> : <>{fmt(r.supplierCost)}<small className="cf-mono"> {r.costReference}</small></>}</td>
          <td data-label="Collection ref" className="cf-mono">{r.collectionReference}</td>
          <td data-label="Delivery ref" className="cf-mono">{r.deliveryReference}</td>
          <td data-label="Allocations"><span className="cf-alloc">{Object.entries(r.amountsRwf).map(([k, v]) => <small key={k}>{label(k)} {fmt(v)}</small>)}</span></td>
          <td data-label="Status"><span className={`status-tag status-${r.status}`}>{label(r.status)}</span></td>
        </tr>)}</tbody>
      </table></div>}
  </div>;
}

function SupplierCostForm({ orders }: { orders: { id: string; label: string }[] }) {
  const qc = useQueryClient();
  const record = useRecordQtoneCompanySupplierCost();
  const [orderId, setOrderId] = useState(orders[0]?.id ?? "");
  const [cost, setCost] = useState("");
  const [ref, setRef] = useState("");
  const [notice, setNotice] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const supplierCost = Number(cost);
    if (!orders.some(o => o.id === orderId)) return setNotice("Choose an order.");
    if (cost === "" || !Number.isSafeInteger(supplierCost) || supplierCost < 0) return setNotice("Enter the actual supplier cost as a whole RWF amount.");
    if (ref.trim().length < 3) return setNotice("Enter the supplier statement reference (at least 3 characters).");
    record.mutate({ data: { orderId, supplierCost, reference: ref.trim() } }, {
      onSuccess: data => { qc.setQueryData(getGetQtoneCompanyFinanceReportQueryKey(), data); setCost(""); setRef(""); setNotice("Supplier cost recorded."); setOrderId(data.rows.find(r => r.supplierCost === null)?.orderId ?? ""); },
      onError: er => setNotice(errorText(er)),
    });
  };
  return <form className="cf-cost" onSubmit={submit} data-testid="form-supplier-cost">
    <h4 className="cf-sub">Confirm supplier cost</h4>
    <div className="cf-grid">
      <label className="field"><span>Order</span><select value={orderId} onChange={e => setOrderId(e.target.value)} data-testid="select-cost-order">{orders.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
      <label className="field"><span>Actual supplier cost (RWF)</span><input type="number" min="0" step="1" required value={cost} onChange={e => setCost(e.target.value)} data-testid="input-cost-amount"/></label>
      <label className="field"><span>Statement reference</span><input required minLength={3} maxLength={200} value={ref} onChange={e => setRef(e.target.value)} data-testid="input-cost-reference"/></label>
    </div>
    <button className="button button-gold small-button" disabled={record.isPending} data-testid="button-cost-submit">{record.isPending ? "Saving…" : "Record actual cost"}</button>
    {notice && <p className="cashout-result" role="status">{notice}</p>}
  </form>;
}

/* ───────────── Settlement ───────────── */

function SettlementSection({ report, view }: { report: CompanyFinanceReport; view?: CompanyPaymentPolicyView }) {
  const enabled = !!view?.active && view.config.companyFundingMethod === "payer_funded";
  const unresolved = report.settlements.filter(s => s.status !== "paid" && s.status !== "failed");
  return <div className="cf-block">
    <div className="cf-head"><div><div className="eyebrow">ONE DEBIT · SEPARATE CREDITS</div><h4><Banknote size={16}/> Company transfers</h4></div></div>
    {!enabled
      ? <p className="cf-note"><AlertTriangle size={15}/> Company transfers are available only with an active approved policy whose funding method is payer-funded.{view && !view.active ? " The current policy is not yet approved." : ""}</p>
      : unresolved.length > 0
      ? <p className="cf-note" data-testid="text-transfer-blocked"><AlertTriangle size={15}/> A new transfer can start only after every earlier transfer is definitively paid or failed. Settlement {unresolved.map(s => `${s.id.slice(0, 8).toUpperCase()} (${label(s.status)})`).join(", ")} is unresolved — use “Check status” below. Checking never sends a new debit.</p>
      : <TransferForm report={report} view={view!}/>}
    <SettlementList settlements={report.settlements}/>
  </div>;
}

function TransferForm({ report, view }: { report: CompanyFinanceReport; view: CompanyPaymentPolicyView }) {
  const qc = useQueryClient();
  const start = useStartQtoneCompanySettlement();
  const [amounts, setAmounts] = useState<Record<Party, string>>({ siga: "", besoft: "", main: "", creator: "" });
  const [last4, setLast4] = useState("");
  const [ack, setAck] = useState(false);
  const [key, setKey] = useState(newKey);
  const [frozen, setFrozen] = useState<{ last4: string; amounts: Record<Party, number> } | null>(null);
  const uncertain = !!frozen;
  const [notice, setNotice] = useState("");
  const parsed = useMemo(() => Object.fromEntries(PARTIES.map(p => [p, amounts[p] === "" ? 0 : Number(amounts[p])])) as Record<Party, number>, [amounts]);
  const avail = (p: Party) => Math.max(0, Math.floor(Number(report.availableRwf[p] ?? 0)));
  const total = PARTIES.reduce((s, p) => s + (Number.isSafeInteger(parsed[p]) ? parsed[p] : 0), 0);
  const invalid = PARTIES.find(p => !Number.isSafeInteger(parsed[p]) || parsed[p] < 0 || parsed[p] > avail(p));
  const acc = view.config.accounts;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (frozen) {
      if (!window.confirm(`Resubmit the SAME request (same key, ${fmt(PARTIES.reduce((a, p) => a + frozen.amounts[p], 0))}, funding ending ${frozen.last4})? The server deduplicates it, so it cannot create a second debit.`)) return;
      send(frozen.last4, frozen.amounts);
      return;
    }
    if (invalid) return setNotice(`${PARTY_LABEL[invalid]} must be a whole RWF amount between 0 and ${fmt(avail(invalid))}.`);
    if (total < 1) return setNotice("Enter at least one amount.");
    if (!/^\d{4}$/.test(last4)) return setNotice("Enter the last four digits of the funding phone.");
    if (!ack) return setNotice("Acknowledge the single live debit first.");
    const lines = PARTIES.filter(p => parsed[p] > 0).map(p => `• ${PARTY_LABEL[p]} → ${acc[p]}: ${fmt(parsed[p])}`).join("\n");
    if (!window.confirm(`FINAL CONFIRMATION\n\nSend ONE LIVE Mobile Money debit prompt of ${fmt(total)} to the ${businessPartnerName} funding phone ending ${last4}.\n\nSeparate zero-fee credits:\n${lines}\n\nThis is a payer-funded phone debit, not a withdrawal from the provider merchant balance. Continue?`)) return;
    send(last4, parsed);
  };
  const send = (payerLast4: string, body: Record<Party, number>) => {
    setNotice("");
    setFrozen({ last4: payerLast4, amounts: body });
    start.mutate({ data: { idempotencyKey: key, confirmPayerLast4: payerLast4, amounts: body } }, {
      onSuccess: async s => {
        setAmounts({ siga: "", besoft: "", main: "", creator: "" }); setLast4(""); setAck(false); setKey(newKey()); setFrozen(null);
        setNotice(`Settlement ${s.id.slice(0, 8).toUpperCase()}: ${label(s.status)}. Waiting for the funding phone owner to approve the debit.`);
        await qc.invalidateQueries({ queryKey: getGetQtoneCompanyFinanceReportQueryKey() });
      },
      onError: async er => {
        setNotice(`${errorText(er)} The outcome may be uncertain. The same submission key, amounts and funding digits are frozen; no automatic retry was made. Check the settlements list first. Any resubmission reuses the same key and cannot create a second debit.`);
        await qc.invalidateQueries({ queryKey: getGetQtoneCompanyFinanceReportQueryKey() });
      },
    });
  };

  return <form className="cf-transfer" onSubmit={submit} data-testid="form-company-transfer">
    <p className="cf-note"><AlertTriangle size={15}/> These are payer-funded phone debits: the {businessPartnerName} funding phone ({acc.siga}) receives one approval prompt. Nothing is withdrawn from the provider merchant balance. Only zero-fee transfers are accepted.</p>
    <div className="cf-table-wrap"><table className="cf-table">
      <thead><tr><th>Recipient</th><th>Account</th><th>Available</th><th>Amount (RWF)</th></tr></thead>
      <tbody>{PARTIES.map(p => <tr key={p}>
        <td data-label="Recipient"><strong>{PARTY_LABEL[p]}</strong></td>
        <td data-label="Account" className="cf-mono">{acc[p]}</td>
        <td data-label="Available">{fmt(avail(p))}</td>
        <td data-label="Amount"><input type="number" min="0" max={avail(p)} step="1" value={amounts[p]} disabled={uncertain || start.isPending} onChange={e => { setAmounts(a => ({ ...a, [p]: e.target.value })); setAck(false); }} data-testid={`input-transfer-${p}`}/></td>
      </tr>)}</tbody>
    </table></div>
    <div className="cf-total-line"><span>Single debit total</span><strong data-testid="text-transfer-total">{fmt(total)}</strong></div>
    <label className="field"><span>Funding phone last 4</span><input inputMode="numeric" maxLength={4} value={frozen ? frozen.last4 : last4} disabled={uncertain} onChange={e => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} data-testid="input-transfer-last4"/></label>
    <label className="batch-ack"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} data-testid="checkbox-transfer-ack"/>
      <span>I understand this sends ONE LIVE debit of {fmt(total)} to the funding phone {acc.siga}, funding each recipient as a separate credit, and nothing is paid until the phone owner approves.</span></label>
    <div className="cf-actions">
      <button className="button button-gold" disabled={start.isPending || (!uncertain && (!ack || last4.length !== 4 || total < 1 || !!invalid))} data-testid="button-transfer-start">{start.isPending ? "Sending debit prompt…" : uncertain ? "Resubmit with same key" : "Send one debit prompt"}</button>
    </div>
    {notice && <p className="cashout-result" role="status" data-testid="text-transfer-notice">{notice}</p>}
  </form>;
}

function settlementNote(s: CompanySettlement): string {
  switch (s.status) {
    case "paid": return "Debit settled and every credit confirmed.";
    case "partial": return "Some credits confirmed, others not. Reconcile before any new transfer.";
    case "review": return "Outcome uncertain. Do not start another transfer for these amounts until reconciled.";
    case "failed": return `No transfer completed${s.failureCode ? ` (${s.failureCode})` : ""}.`;
    case "awaiting_debit": case "starting": return "Waiting for the funding phone owner to approve the debit.";
    case "processing": return "Debit approved; credits still pending.";
    default: return "";
  }
}

function SettlementList({ settlements }: { settlements: CompanySettlement[] }) {
  const qc = useQueryClient();
  const refresh = useRefreshQtoneCompanySettlement();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const check = (id: string) => {
    setBusy(id);
    refresh.mutate({ settlementId: id }, {
      onSuccess: async s => { setNotice(`Settlement ${s.id.slice(0, 8).toUpperCase()}: ${label(s.status)}.`); await qc.invalidateQueries({ queryKey: getGetQtoneCompanyFinanceReportQueryKey() }); },
      onError: er => setNotice(errorText(er)),
      onSettled: () => setBusy(null),
    });
  };
  return <>
    <h4 className="cf-sub">Settlements</h4>
    {notice && <p className="cashout-result" role="status">{notice}</p>}
    {settlements.length === 0 ? <div className="cf-empty">No company settlements yet.</div>
      : <div className="cf-settlements">{settlements.map(s => <article key={s.id} className={`cf-settle ${s.status === "paid" ? "is-paid" : PENDING.includes(s.status) ? "is-pending" : s.status === "failed" ? "is-failed" : ""}`} data-testid={`row-settlement-${s.id}`}>
        <div className="cf-settle-top">
          <div><strong>{s.id.slice(0, 8).toUpperCase()}</strong><small>{when(s.createdAt)} · funding ends {s.payerLast4}</small><small className="cf-mono">Debit ref: {s.providerReference ?? "not yet issued"}</small></div>
          <div className="cf-settle-num"><strong>{fmt(s.amount)}</strong><span className={`status-tag status-${s.status}`}>{label(s.status)}</span></div>
        </div>
        <ul className="cf-credits">{PARTIES.filter(p => s.amounts[p] > 0 || s.credits[p]).map(p => <li key={p}>
          <span>{PARTY_LABEL[p]}</span><span>{fmt(s.amounts[p])}</span>
          <span className={`status-tag status-${s.credits[p]?.state ?? "pending"}`}>{label(s.credits[p]?.state ?? "pending")}</span>
          <small className="cf-mono">{s.credits[p]?.reference ?? "no credit ref"}</small>
        </li>)}</ul>
        <p className="batch-note">{settlementNote(s)}</p>
        {PENDING.includes(s.status) && <button className="button button-outline small-button" disabled={refresh.isPending} onClick={() => check(s.id)} data-testid={`button-refresh-settlement-${s.id}`}><RefreshCw size={14}/> {busy === s.id ? "Checking…" : "Check status (no new debit)"}</button>}
      </article>)}</div>}
  </>;
}

/* ───────────── Audit ───────────── */

function show(v: unknown): string {
  if (v === undefined) return "—";
  if (v === null) return "none";
  return typeof v === "string" ? v : JSON.stringify(v, null, 1);
}

function AuditLog({ entries }: { entries: CompanyFinanceAuditEntry[] }) {
  return <div className="cf-block">
    <h4 className="cf-sub">Audit log</h4>
    {entries.length === 0 ? <div className="cf-empty">No finance audit entries yet.</div>
      : <div className="cf-audit">{entries.map(a => {
        const d = a.details as Record<string, unknown>;
        const prev = d.previous ?? d.before ?? d.old;
        const next = d.new ?? d.next ?? d.after;
        const rest = Object.fromEntries(Object.entries(d).filter(([k]) => !["previous", "before", "old", "new", "next", "after"].includes(k)));
        return <article key={a.id} data-testid={`row-audit-${a.id}`}>
          <header><strong>{label(a.action)}</strong><small>{when(a.createdAt)} · actor {a.actorId} · IP {a.ip}</small></header>
          {(prev !== undefined || next !== undefined) && <div className="cf-diff"><div><span>Previous</span><pre>{show(prev)}</pre></div><div><span>New</span><pre>{show(next)}</pre></div></div>}
          {Object.keys(rest).length > 0 && <pre className="cf-details">{JSON.stringify(rest, null, 1)}</pre>}
        </article>;
      })}</div>}
  </div>;
}
