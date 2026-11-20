import type { MonetixMonthlyReport } from "@workspace/api-zod";

/** Keep the creator statement personal; finance totals and allocations are admin-only. */
export function monetixCreatorReport(report: MonetixMonthlyReport, creatorId: string): MonetixMonthlyReport {
  const suffix = `:creator:${creatorId}`;
  const groups = report.groups.map(group => ({
    ...group,
    totalMinor: 0,
    creatorFundMinor: 0,
    besoftMinor: 0,
    dmMinor: 0,
    videoMinor: 0,
    otherMinor: 0,
    recipients: group.recipients.filter(recipient => recipient.key.endsWith(suffix)),
  })).filter(group => group.recipients.length > 0);

  return {
    ...report,
    canApprove: false,
    statementHash: "",
    approvedBy: null,
    groups,
    transactions: [],
    payments: report.payments.filter(payment => payment.recipientKey.endsWith(suffix))
      .map(payment => ({ ...payment, recordedBy: "", evidenceNote: "" })),
  };
}
