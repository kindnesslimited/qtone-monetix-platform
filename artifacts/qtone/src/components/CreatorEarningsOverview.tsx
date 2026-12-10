import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Download, Eye, PlayCircle, RefreshCw, UserRound } from "lucide-react";
import type { QtoneCreatorDashboard, QtoneManagedContent } from "@workspace/api-client-react";
import { brandName } from "@/lib/platform-brand";
import "./CreatorEarningsOverview.css";

export type CreatorEarningsOverviewProps = {
  dashboard: QtoneCreatorDashboard;
  content: QtoneManagedContent[];
  onRefresh: () => void;
  refreshing: boolean;
  payoutControls: ReactNode;
};

type RewardPeriod = {
  id: string;
  periodName: string;
  startsAt: string;
  endsAt: string;
  currencyCode: string;
  currencyExponent: number;
  qualifiedViews: number;
  amountMinor: number;
  status: string;
  availableMinor: number;
  reservedMinor: number;
  paidMinor: number;
};

type ReportId = "income" | "audience" | "periods" | "content" | "rules";
const REPORTS: { id: ReportId; label: string }[] = [
  { id: "income", label: "Income" },
  { id: "audience", label: "Audience" },
  { id: "periods", label: "Periods" },
  { id: "content", label: "By post" },
  { id: "rules", label: "Rules" },
];

type EarningsRow = QtoneCreatorDashboard["earnings"][number] & { reservedMinor?: number };

const num = new Intl.NumberFormat();

function money(minor: number, exponent: number, code: string) {
  const value = (minor ?? 0) / 10 ** (exponent ?? 0);
  return `${code} ${value.toLocaleString(undefined, { minimumFractionDigits: exponent, maximumFractionDigits: exponent })}`;
}

function plainAmount(minor: number, exponent: number) {
  return ((minor ?? 0) / 10 ** (exponent ?? 0)).toFixed(exponent ?? 0);
}

function dateOnly(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function label(v: string) {
  return v.replace(/[_-]+/g, " ");
}

function csvCell(value: unknown) {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(name: string, rows: unknown[][]) {
  const text = "\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CreatorEarningsOverview({ dashboard, content, onRefresh, refreshing, payoutControls }: CreatorEarningsOverviewProps) {
  const [report, setReport] = useState<ReportId>("income");
  const reports = REPORTS.filter((r) => r.id !== "audience" || dashboard.audience);
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let t = -1;
    if (e.key === "ArrowRight") t = (i + 1) % reports.length;
    else if (e.key === "ArrowLeft") t = (i - 1 + reports.length) % reports.length;
    else if (e.key === "Home") t = 0;
    else if (e.key === "End") t = reports.length - 1;
    if (t < 0) return;
    e.preventDefault();
    setReport(reports[t].id);
    document.getElementById(`qeo-tab-${reports[t].id}`)?.focus();
  };
  const panel = (id: ReportId) => ({ id: `qeo-panel-${id}`, role: "tabpanel", "aria-labelledby": `qeo-tab-${id}`, hidden: report !== id, "data-testid": `panel-report-${id}` } as const);
  const periods: RewardPeriod[] = (dashboard as QtoneCreatorDashboard & { rewardPeriods?: RewardPeriod[] }).rewardPeriods ?? [];
  const earnings = dashboard.earnings as EarningsRow[];
  const imported = content.filter((c) => c.sourcePlatform);
  const importedBy = imported.reduce<Record<string, number>>((acc, c) => {
    const k = c.sourcePlatform as string;
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
  const sortedContent = [...content].sort((a, b) => b.views - a.views);
  const stamp = new Date().toISOString().slice(0, 10);
  const slug = brandName.toLowerCase();

  const exportPeriods = () =>
    downloadCsv(`${slug}-reward-periods-${stamp}.csv`, [
      ["period_id", "period", "starts_at", "ends_at", "status", "currency", "recorded_visits", "amount", "available", "reserved", "paid"],
      ...periods.map((p) => [
        p.id, p.periodName, p.startsAt, p.endsAt, p.status, p.currencyCode, p.qualifiedViews,
        plainAmount(p.amountMinor, p.currencyExponent), plainAmount(p.availableMinor, p.currencyExponent),
        plainAmount(p.reservedMinor, p.currencyExponent), plainAmount(p.paidMinor, p.currencyExponent),
      ]),
    ]);

  const exportContent = () =>
    downloadCsv(`${slug}-content-views-${stamp}.csv`, [
      ["content_id", "title", "type", "status", "source", "source_url", "views", "recorded_visits", "created_at"],
      ...sortedContent.map((c) => [
        c.id, c.title, c.contentType, c.status, c.sourcePlatform ?? brandName, c.sourceUrl ?? "", c.views, c.qualifiedViews, c.createdAt,
      ]),
    ]);

  return (
    <section className="qeo" aria-label="Creator views and earnings">
      <header className="qeo__head">
        <div>
          <p className="qeo__eyebrow">{brandName} studio · views and income</p>
          <h2 className="qeo__title">{dashboard.creator.displayName}</h2>
          <p className="qeo__handle">@{dashboard.creator.handle}</p>
        </div>
        <button type="button" className="qeo__btn qeo__btn--ghost" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}>
          <RefreshCw size={15} className={refreshing ? "qeo__spin" : ""} aria-hidden="true" />
          {refreshing ? "Refreshing" : "Refresh"}
        </button>
      </header>

      <div className="qeo__tabs" role="tablist" aria-label="Studio reports">
        {reports.map((r, i) => (
          <button key={r.id} id={`qeo-tab-${r.id}`} type="button" role="tab" aria-selected={report === r.id} aria-controls={`qeo-panel-${r.id}`}
            tabIndex={report === r.id ? 0 : -1} className={`qeo__tab${report === r.id ? " is-on" : ""}`}
            onClick={() => setReport(r.id)} onKeyDown={(e) => onTabKey(e, i)} data-testid={`tab-report-${r.id}`}>{r.label}</button>
        ))}
      </div>
      <div {...panel("income")} className="qeo__panel"><div className="qeo__payout" id="creator-cashout">
        <div className="qeo__payout-intro">
          <h3>Income and payout</h3>
          <p>Earnings and eligible balances can accrue without payout details. To request a cash-out, verify a payout number first. Visits share confirmed Creator Fund money; visits alone do not create a payable balance. Estimates are not withdrawable.</p>
        </div>
        {earnings.length === 0 ? (
          <p className="qeo__muted">No earnings recorded in any currency yet.</p>
        ) : (
          <div className="qeo__currencies">
            {earnings.map((e) => (
              <dl className="qeo__currency" key={e.currencyCode}>
                <div className="qeo__currency-main">
                  <dt>Available · {e.currencyCode}</dt>
                  <dd>{money(e.availableMinor, e.currencyExponent, e.currencyCode)}</dd>
                </div>
                {e.liveEstimateMinor !== undefined && <div><dt>Current estimate · included above</dt><dd>{money(e.liveEstimateMinor, e.currencyExponent, e.currencyCode)}</dd></div>}
                <div><dt>Period estimate</dt><dd>{money(e.estimatedMinor, e.currencyExponent, e.currencyCode)}</dd></div>
                <div><dt>Confirmed</dt><dd>{money(e.confirmedMinor, e.currencyExponent, e.currencyCode)}</dd></div>
                <div><dt>Reserved</dt><dd>{money(e.reservedMinor ?? 0, e.currencyExponent, e.currencyCode)}</dd></div>
                <div><dt>Paid</dt><dd>{money(e.paidMinor, e.currencyExponent, e.currencyCode)}</dd></div>
              </dl>
            ))}
          </div>
        )}
        <div className="qeo__slot">{payoutControls}</div>
      </div>
      <div className="qeo__views">
        <div className="qeo__view">
          <UserRound size={16} aria-hidden="true" />
          <span className="qeo__view-label">Eligible profile visits</span>
          <strong data-testid="text-profile-views">{num.format(dashboard.creator.profileViews)}</strong>
          <span className="qeo__view-note">Only views meeting reward rules</span>
        </div>
        <div className="qeo__view qeo__view--key">
          <Eye size={16} aria-hidden="true" />
          <span className="qeo__view-label">{brandName} views</span>
          <strong data-testid="text-total-views">{num.format(dashboard.totalViews)}</strong>
          <span className="qeo__view-note">Recorded profile, channel, and post visits</span>
        </div>
        <div className="qeo__view">
          <PlayCircle size={16} aria-hidden="true" />
          <span className="qeo__view-label">Eligible views</span>
          <strong data-testid="text-eligible-views">{num.format(dashboard.qualifiedViews)}</strong>
          <span className="qeo__view-note">Only views meeting reward rules</span>
        </div>
        <div className="qeo__view">
          <PlayCircle size={16} aria-hidden="true" />
          <span className="qeo__view-label">Published posts</span>
          <strong data-testid="text-published-posts">{num.format(dashboard.publishedContent)}</strong>
          <span className="qeo__view-note">View activity shown in Studio</span>
        </div>
      </div>
      </div>

      {dashboard.audience && <section {...panel("audience")} className="qeo__block" id="creator-audience">
        <div className="qeo__block-head"><h3>Your member audience</h3></div>
        <div className="qeo__views">
          <div className="qeo__view"><span>Different content members</span><strong>{num.format(dashboard.audience.uniqueContentMembers)}</strong><small>Distinct {brandName} members</small></div>
          <div className="qeo__view"><span>Different profile members</span><strong>{num.format(dashboard.audience.uniqueProfileMembers)}</strong><small>Distinct {brandName} members</small></div>
          <div className="qeo__view"><span>Eligible members</span><strong>{num.format(dashboard.audience.uniqueQualifiedMembers)}</strong><small>Distinct reward-qualified visitors</small></div>
        </div>
        <p className="qeo__muted">This report summarizes activity recorded for your account. Totals may update as activity is reviewed.</p>
        <details><summary>Daily audience · last 30 days (UTC)</summary><div className="qeo__table-wrap"><table className="qeo__table">
          <thead><tr><th>Date</th><th>Post visits</th><th>Different members</th><th>Recorded visits</th></tr></thead>
          <tbody>{[...dashboard.audience.daily].reverse().map(day => <tr key={day.date}>
            <td data-l="Date">{day.date}</td><td data-l="Post visits">{num.format(day.contentViews)}</td>
            <td data-l="Different members">{num.format(day.uniqueMembers)}</td><td data-l="Eligible views">{num.format(day.qualifiedPlays)}</td>
          </tr>)}</tbody>
        </table></div></details>
        <p className="qeo__muted">To reach more members: share your creator profile, invite people to follow you, and publish regularly. Compare different-member counts with total views to see whether your audience is growing.</p>
      </section>}
      <div {...panel("rules")} className="qeo__rules">
        <h3>Income and payouts</h3>
        <ul>
          <li>Your Studio shows visit reports, estimates, confirmed amounts and payout status.</li>
          <li>Estimates may change. Only amounts marked Available can be requested.</li>
          <li>Payout requests require verified payment details and administrator review. Paid means the provider confirmed the credit.</li>
          <li>Reserved amounts are held for a payout request in progress.</li>
        </ul>
      </div>

      <section {...panel("periods")} className="qeo__block">
        <div className="qeo__block-head">
          <h3>Reward period ledger</h3>
          <button type="button" className="qeo__btn" onClick={exportPeriods} disabled={periods.length === 0}>
            <Download size={15} aria-hidden="true" /> CSV
          </button>
        </div>
        {periods.length === 0 ? (
          <p className="qeo__empty">No earnings period has been recorded yet. Period statements appear when review is complete.</p>
        ) : (
          <div className="qeo__table-wrap">
            <table className="qeo__table">
              <thead>
                <tr><th>Period</th><th>Status</th><th className="n">Eligible views</th><th className="n">Amount</th><th className="n">Available</th><th className="n">Reserved</th><th className="n">Paid</th></tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <tr key={p.id}>
                    <td data-l="Period"><strong>{p.periodName}</strong><span className="qeo__sub">{dateOnly(p.startsAt)} – {dateOnly(p.endsAt)}</span></td>
                    <td data-l="Status"><span className={`qeo__pill qeo__pill--${p.status}`}>{label(p.status)}</span></td>
                    <td data-l="Eligible views" className="n">{num.format(p.qualifiedViews)}</td>
                    <td data-l="Amount" className="n">{money(p.amountMinor, p.currencyExponent, p.currencyCode)}</td>
                    <td data-l="Available" className="n">{money(p.availableMinor, p.currencyExponent, p.currencyCode)}</td>
                    <td data-l="Reserved" className="n">{money(p.reservedMinor, p.currencyExponent, p.currencyCode)}</td>
                    <td data-l="Paid" className="n">{money(p.paidMinor, p.currencyExponent, p.currencyCode)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section {...panel("content")} className="qeo__block">
        <div className="qeo__block-head">
          <h3>Views by content</h3>
          <button type="button" className="qeo__btn" onClick={exportContent} disabled={content.length === 0}>
            <Download size={15} aria-hidden="true" /> CSV
          </button>
        </div>
        <p className="qeo__counts">
          {num.format(dashboard.publishedContent)} published · {num.format(dashboard.pendingReview)} in review · {num.format(imported.length)} imported
          {Object.entries(importedBy).map(([k, v]) => ` · ${label(k)} ${num.format(v)}`).join("")}
        </p>
        {content.length === 0 ? (
          <p className="qeo__empty">No posts yet. Uploaded and imported posts will be listed here with their views.</p>
        ) : (
          <div className="qeo__table-wrap">
            <table className="qeo__table">
              <thead>
                <tr><th>Post</th><th>Source</th><th>Status</th><th className="n">Total views</th><th className="n">Eligible views</th></tr>
              </thead>
              <tbody>
                {sortedContent.map((c) => (
                  <tr key={c.id}>
                    <td data-l="Post"><strong>{c.title}</strong><span className="qeo__sub">{label(c.contentType)} · {dateOnly(c.createdAt)}</span></td>
                    <td data-l="Source">{c.sourcePlatform ? `Imported · ${label(c.sourcePlatform)}` : brandName}</td>
                    <td data-l="Status"><span className={`qeo__pill qeo__pill--${c.status}`}>{label(c.status)}</span></td>
                    <td data-l="Views" className="n">{num.format(c.views)}</td>
                    <td data-l="Eligible views" className="n">{num.format(c.qualifiedViews)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
