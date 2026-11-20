import { test } from "node:test";
import { strict as assert } from "node:assert";
import { allocateCreatorPool, remainingFund } from "./qtone-reward-allocation";

test("only confirmed receipts not committed elsewhere can fund new rewards", () => {
  assert.equal(remainingFund(100, 40), 60);
  assert.equal(remainingFund(0, 0), 0);
  assert.equal(remainingFund(10, 40), 0);
  assert.equal(remainingFund(1, 0), 1);
  assert.throws(() => remainingFund(-1, 0));
  assert.throws(() => remainingFund(10, 0.5));
  assert.throws(() => remainingFund(Number.MAX_SAFE_INTEGER + 1, 0));
});

test("live estimates use view share and never exceed the unallocated fund", () => {
  const fund = remainingFund(1000, 600);
  const rows = allocateCreatorPool(fund, [
    { creatorId: "a", views: 3 }, { creatorId: "b", views: 1 },
  ]);
  assert.deepEqual(rows.map(row => row.amountMinor), [300, 100]);
  assert.equal(rows.reduce((sum, row) => sum + row.amountMinor, 0), fund);
});

test("one RWF is allocated even with multiple eligible creators", () => {
  const result = allocateCreatorPool(1, [{ creatorId: "a", views: 2 }, { creatorId: "b", views: 1 }]);
  assert.deepEqual(result.map(row => row.amountMinor), [1, 0]);
});
test("all funds are conserved and ties are deterministic", () => {
  const rows = [{ creatorId: "b", views: 1 }, { creatorId: "a", views: 1 }, { creatorId: "c", views: 1 }];
  const result = allocateCreatorPool(5, rows);
  assert.equal(result.reduce((sum, row) => sum + row.amountMinor, 0), 5);
  assert.equal(result.find(row => row.creatorId === "a")?.amountMinor, 2);
  assert.deepEqual(allocateCreatorPool(0, rows).map(row => row.amountMinor), [0, 0, 0]);
  assert.deepEqual(allocateCreatorPool(1, []), []);
});
test("unsafe amounts and duplicate recipients are rejected", () => {
  assert.throws(() => allocateCreatorPool(-1, []));
  assert.throws(() => allocateCreatorPool(1, [{ creatorId: "a", views: 0 }]));
  assert.throws(() => allocateCreatorPool(1, [{ creatorId: "a", views: 1 }, { creatorId: "a", views: 1 }]));
});
test("small pools conserve every unit across unequal audience shares", () => {
  for (let pool = 1; pool <= 100; pool++) {
    const result = allocateCreatorPool(pool, [
      { creatorId: "a", views: 83 }, { creatorId: "b", views: 11 }, { creatorId: "c", views: 6 },
    ]);
    assert.equal(result.reduce((sum, row) => sum + row.amountMinor, 0), pool);
    assert.ok(result.every(row => Number.isSafeInteger(row.amountMinor) && row.amountMinor >= 0));
  }
});
