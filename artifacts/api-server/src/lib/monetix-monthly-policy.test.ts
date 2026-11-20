import test from "node:test";
import assert from "node:assert/strict";
import { monthlyWindow, monthReleaseAt, splitMonetixRevenue, proportionalMonetixShares, monthlyHash } from "./monetix-monthly-policy";
import { monetixCountryPhone, monetixCountryPrice, monetixCollectionPayee } from "./monetix-mobile-policy";

test("Monetix divides confirmed revenue 50/25/25 without losing minor units", () => {
  assert.deepEqual(splitMonetixRevenue(200000), { creator: 100000, besoft: 50000, dm: 50000 });
  for (let amount=0; amount<1000; amount++) {
    const split = splitMonetixRevenue(amount);
    assert.equal(split.creator + split.besoft + split.dm, amount);
    assert.ok(Math.abs(split.creator - amount*.5) <= 1);
  }
  assert.deepEqual(splitMonetixRevenue(1), { creator: 1, besoft: 0, dm: 0 });
  for (const bad of [-1,1.2,Number.MAX_SAFE_INTEGER+1,Infinity]) assert.throws(() => splitMonetixRevenue(bad));
});
test("creator proportional visit allocation preserves the fund with no threshold", () => {
  assert.deepEqual(proportionalMonetixShares(100000, [{ id:"a",views:5000 },{ id:"b",views:20000 }]).map(r=>r.amountMinor),[20000,80000]);
  assert.equal(proportionalMonetixShares(1,[{id:"a",views:1},{id:"b",views:1}]).reduce((s,r)=>s+r.amountMinor,0),1);
  assert.deepEqual(proportionalMonetixShares(500,[]),[]);
  assert.throws(()=>proportionalMonetixShares(10,[{id:"x",views:0}]));
});
test("latest collection must mature 30 days AND month must close", () => {
  assert.equal(monthReleaseAt("2026-10",["2026-10-31T12:00:00.000Z"]).toISOString(),"2026-11-30T12:00:00.000Z");
  assert.equal(monthReleaseAt("2026-10",["2026-10-01T00:00:00.000Z"]).toISOString(),"2026-11-01T00:00:00.000Z");
  assert.equal(monthlyWindow("2026-12").end.toISOString(),"2027-01-01T00:00:00.000Z");
  for (const bad of ["2026-13","2026-00","bad","2026-1"]) assert.throws(()=>monthlyWindow(bad));
});
test("statement hash detects changed collections and is deterministic", () => {
  assert.equal(monthlyHash({ amount:100 }),monthlyHash({ amount:100 }));
  assert.notEqual(monthlyHash({ amount:100 }),monthlyHash({ amount:99 }));
});
test("Monetix country routes validate phone and dedicated receiving accounts", () => {
  assert.equal(monetixCountryPhone("0788312608","RW"),"250788312608");
  assert.equal(monetixCountryPhone("0743234753","TZ"),"255743234753");
  assert.equal(monetixCountryPhone("255743234753","RW"),null);
  assert.equal(monetixCountryPhone("250788312608","TZ"),null);
  assert.equal(monetixCountryPrice("RW"),1500);
  assert.equal(monetixCountryPrice("TZ"),500);
  assert.match(monetixCollectionPayee("RW"),/^2507\d{8}$/);
  assert.match(monetixCollectionPayee("TZ"),/^255[67]\d{8}$/);
});
