import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node's built-in TypeScript loader needs the .ts extension for this test import.
import { calculateAvailableUtilityCollections, classifyBeSoftSettlement } from "./qtone-settlement-rules.ts";

test("available settlement amount excludes paid and reserved funds", () => {
  assert.equal(calculateAvailableUtilityCollections(12_000, 2_000, 3_500), 6_500);
});

test("available settlement amount never goes below zero or accepts invalid totals", () => {
  assert.equal(calculateAvailableUtilityCollections(500, 500, 1), 0);
  assert.equal(calculateAvailableUtilityCollections(Number.NaN, 0, 0), 0);
});

test("a transfer is paid only when both BeSoft signals confirm success", () => {
  assert.equal(classifyBeSoftSettlement("succeeded", "paid"), "paid");
  assert.equal(classifyBeSoftSettlement("succeeded", null), "processing");
  assert.equal(classifyBeSoftSettlement(null, "paid"), "review");
});

test("conflicting provider results stay reserved for manual review", () => {
  assert.equal(classifyBeSoftSettlement("succeeded", "failed"), "review");
  assert.equal(classifyBeSoftSettlement("failed", "paid"), "review");
  assert.equal(classifyBeSoftSettlement(null, null), "review");
});

test("pending and confirmed failures are classified without treating pending as paid", () => {
  assert.equal(classifyBeSoftSettlement("pending", null), "awaiting_debit");
  assert.equal(classifyBeSoftSettlement("failed", null), "failed");
  assert.equal(classifyBeSoftSettlement(null, "failed"), "failed");
});
