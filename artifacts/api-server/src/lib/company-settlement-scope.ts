import { and, like, ne, notLike, or } from "drizzle-orm";
import { companySettlementsTable as settlements, companyUtilityLedgerTable as ledger } from "@workspace/db";

// approvedBy is a server-assigned, immutable discriminator: automatic utility
// settlements use system:<market>-<utility>-..., while reviewed company batches
// use the authenticated administrator's ID. Do not classify by an administrator's
// freely chosen idempotency key. These scopes also cover existing stored rows
// without rewriting financial history or requiring deployment-time DDL.
export const qtoneCompanyLedgerScope = ne(ledger.category, "rra");
export const qtoneCompanySettlementScope = or(
  notLike(settlements.approvedBy, "system:%"),
  and(like(settlements.approvedBy, "system:qtone-%"),
    ne(settlements.approvedBy, "system:qtone-rra-payment")),
);
export const companyTransferBatchScope = notLike(settlements.approvedBy, "system:%");
export function isCompanyTransferBatch(row: { approvedBy: string }) {
  return !row.approvedBy.startsWith("system:");
}
