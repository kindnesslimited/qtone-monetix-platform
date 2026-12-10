import test from "node:test";
import assert from "node:assert/strict";
import { formatMonetixReceiptNumber } from "./monetix-receipt-numbers";
import { getTableConfig } from "drizzle-orm/pg-core";
import { monetixReceiptNumbersTable, monetixReceiptNumberSequence } from "@workspace/db/schema";

test("formats internal Monetise receipts as exactly five digits", () => {
  assert.equal(formatMonetixReceiptNumber(1), "00001");
  assert.equal(formatMonetixReceiptNumber(99_999), "99999");
  assert.throws(() => formatMonetixReceiptNumber(0), /five digits/);
  assert.throws(() => formatMonetixReceiptNumber(100_000), /five digits/);
});

test("receipt records and their bounded sequence remain in the publish schema", () => {
  const table = getTableConfig(monetixReceiptNumbersTable);
  assert.equal(table.name, "monetix_receipt_numbers");
  assert.equal(table.columns.find(column => column.name === "transaction_key")?.primary, true);
  assert.equal(table.columns.find(column => column.name === "receipt_number")?.isUnique, true);
  assert.equal(table.checks[0]?.name, "monetix_receipt_numbers_receipt_number_check");
  assert.equal(monetixReceiptNumberSequence.seqName, "monetix_receipt_number_seq");
  assert.deepEqual(monetixReceiptNumberSequence.seqOptions, {
    increment: 1, minValue: 1, maxValue: 99_999, startWith: 1, cache: 1, cycle: false,
  });
});
