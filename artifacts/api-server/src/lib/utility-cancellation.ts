/** Provider submission is the point after which local cancellation is unsafe. */
export function utilityCancellationAllowed(row: {
  status: string; paymentStatus: string; collectionConfirmed: boolean;
  providerPaymentTransactionId: string | null; efasheExecutionStartedAt: Date | null;
}): boolean {
  return row.status === "quoted" && row.paymentStatus === "pending" && !row.collectionConfirmed &&
    row.providerPaymentTransactionId === null && row.efasheExecutionStartedAt === null;
}
