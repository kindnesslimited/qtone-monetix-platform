import test from "node:test";
import assert from "node:assert/strict";
import { utilityPaymentCredits, wholeRwfUtilityAllocations, summarizeUtilitySettlement, companyAmounts, defaultCompanyPolicy, validateCompanyPolicy, classifyUtility, MONEY_SCALE, moneyRwf, type CompanyPaymentPolicy } from "./company-policy-model";

// Pure arithmetic/validation fixtures. No provider calls, cash-outs or database writes.
const policy = () => ({
  ...defaultCompanyPolicy(),
  sigaShareBps: 5000, besoftShareBps: 5000, creatorShareBps: 0,
  accounts: { siga: "250780000000", besoft: "250780000000", main: "250790000000", creator: "250780000000" },
});
test("both approved providers are enabled and admin choices remain independently configurable", () => {
  const defaults = defaultCompanyPolicy();
  assert.deepEqual(defaults.customerMobileMoneyProviders, { mopay: true, besoft: true });
  const changed = policy();
  changed.customerMobileMoneyProviders = { mopay: true, besoft: false };
  assert.doesNotThrow(() => validateCompanyPolicy(changed));
});
test("confirmed company percentages and no additional creator contribution", () => {
  const p = policy(); validateCompanyPolicy(p);
  assert.deepEqual(p.utilityCommissionBps, { electricity: 150, mtnAirtime: 420, airtelAirtime: 550, startimes: 300 });
  assert.equal(p.creatorContributionBps, 0);
  for (const [category, expected] of [["mtnAirtime", "42"], ["airtelAirtime", "55"]] as const) {
    const result = companyAmounts(p, category, 1000)!;
    assert.equal(moneyRwf(result.commission), expected);
    assert.equal(BigInt(result.siga), BigInt(result.besoft));
    assert.equal(result.creator, "0");
  }
});
test("airtime applies approved cashback, company, Creator Fund and collection shares", () => {
  const p = policy();
  const result = companyAmounts(p, "airtime", 1000)!;
  assert.equal(moneyRwf(result.cashback), "10");
  assert.equal(moneyRwf(result.siga), "5");
  assert.equal(moneyRwf(result.besoft), "7.5");
  assert.equal(moneyRwf(result.creator), "10");
  assert.equal(moneyRwf(result.main), "967.5");
  assert.equal(moneyRwf(result.commission), "22.5");
  assert.equal(BigInt(result.cashback) + BigInt(result.siga) + BigInt(result.besoft) + BigInt(result.creator) + BigInt(result.main), BigInt(result.total));
  assert.deepEqual(utilityPaymentCredits(p, 1000, "250788000001").map(({ beneficiary, phone, typeId, amount }) =>
    ({ beneficiary, phone, typeId, amount })), [
    { beneficiary: "cashback", phone: "250788000001", typeId: 2, amount: 10 },
    { beneficiary: "siga", phone: p.accounts.siga, typeId: 1, amount: 5 },
    { beneficiary: "besoft", phone: p.accounts.besoft, typeId: 1, amount: 8 },
    { beneficiary: "creator", phone: p.accounts.creator, typeId: 1, amount: 10 },
    { beneficiary: "main", phone: p.accounts.main, typeId: 1, amount: 967 },
  ]);
  const exact = companyAmounts(p, "airtime", 1000)!;
  const tieA = wholeRwfUtilityAllocations(exact, 1000, "order-a");
  const tieB = wholeRwfUtilityAllocations(exact, 1000, "order-d");
  assert.equal(tieA.besoft + tieA.main, tieB.besoft + tieB.main);
  assert.notEqual(tieA.besoft, tieB.besoft, "equal fractional remainders should rotate with the order seed");
  for (let amount = 1; amount <= 1000; amount++) {
    assert.equal(utilityPaymentCredits(p, amount, "250788000001").reduce((sum, row) => sum + row.amount, 0), amount);
  }
});
test("voice and data bundles use the same Creator Fund split as airtime", () => {
  const p = policy();
  const result = companyAmounts(p, "voiceDataBundle", 1000)!;
  assert.equal(moneyRwf(result.cashback), "10");
  assert.equal(moneyRwf(result.siga), "5");
  assert.equal(moneyRwf(result.besoft), "7.5");
  assert.equal(moneyRwf(result.creator), "10");
  assert.equal(moneyRwf(result.main), "967.5");
  const credits = utilityPaymentCredits(p, 1000, "250788000001", "voiceDataBundle");
  assert.deepEqual(credits.map(({ beneficiary, phone, typeId, amount }) =>
    ({ beneficiary, phone, typeId, amount })), [
    { beneficiary: "cashback", phone: "250788000001", typeId: 2, amount: 10 },
    { beneficiary: "siga", phone: p.accounts.siga, typeId: 1, amount: 5 },
    { beneficiary: "besoft", phone: p.accounts.besoft, typeId: 1, amount: 8 },
    { beneficiary: "creator", phone: p.accounts.creator, typeId: 1, amount: 10 },
    { beneficiary: "main", phone: p.accounts.main, typeId: 1, amount: 967 },
  ]);
  assert.match(credits[0].message, /voice\/data bundle cashback/);
  assert.equal(credits.reduce((sum, item) => sum + item.amount, 0), 1000);
});
test("StarTimes pays 1% cashback, 1% to Creator Fund and 1% to BESOFT", () => {
  const p = policy();
  const result = companyAmounts(p, "startimes", 1000)!;
  assert.equal(moneyRwf(result.cashback), "10");
  assert.equal(moneyRwf(result.creator), "10");
  assert.equal(moneyRwf(result.besoft), "10");
  assert.equal(moneyRwf(result.siga), "0");
  assert.equal(moneyRwf(result.main), "970");
  assert.deepEqual(utilityPaymentCredits(p, 1000, "250788000001", "startimes").map(({ beneficiary, phone, typeId, amount }) =>
    ({ beneficiary, phone, typeId, amount })), [
    { beneficiary: "cashback", phone: "250788000001", typeId: 2, amount: 10 },
    { beneficiary: "besoft", phone: p.accounts.besoft, typeId: 1, amount: 10 },
    { beneficiary: "creator", phone: p.accounts.creator, typeId: 1, amount: 10 },
    { beneficiary: "main", phone: p.accounts.main, typeId: 1, amount: 970 },
  ]);
});
test("electricity pays 1% cashback, 0.5% to Creator Fund and the remainder to main", () => {
  const p = policy();
  const result = companyAmounts(p, "electricity", 1000)!;
  assert.equal(moneyRwf(result.cashback), "10");
  assert.equal(moneyRwf(result.creator), "5");
  assert.equal(moneyRwf(result.besoft), "0");
  assert.equal(moneyRwf(result.siga), "0");
  assert.equal(moneyRwf(result.main), "985");
  assert.deepEqual(utilityPaymentCredits(p, 1000, "250788000001", "electricity").map(({ beneficiary, phone, typeId, amount }) =>
    ({ beneficiary, phone, typeId, amount })), [
    { beneficiary: "cashback", phone: "250788000001", typeId: 2, amount: 10 },
    { beneficiary: "creator", phone: p.accounts.creator, typeId: 1, amount: 5 },
    { beneficiary: "main", phone: p.accounts.main, typeId: 1, amount: 985 },
  ]);
});
test("electricity and StarTimes whole-RWF transfers always conserve the collection", () => {
  const p = policy();
  for (const category of ["electricity", "startimes"] as const) {
    for (let amount = 1; amount <= 1000; amount++) {
      const credits = utilityPaymentCredits(p, amount, "250788000001", category);
      assert.equal(credits.reduce((sum, credit) => sum + credit.amount, 0), amount);
    }
  }
});
test("airtime and bundle settlement reserve incomplete credits and record paid evidence", () => {
  const credits = [
    { beneficiary: "cashback", amount: 10 }, { beneficiary: "siga", amount: 5 },
    { beneficiary: "besoft", amount: 8 }, { beneficiary: "creator", amount: 10 },
    { beneficiary: "main", amount: 967 },
  ];
  const partial = summarizeUtilitySettlement(credits, [
    { beneficiary: "cashback", reference: "CB1", state: "succeeded" },
    { beneficiary: "siga", reference: "S1", state: "succeeded" },
    { beneficiary: "besoft", reference: null, state: "pending" },
  ]);
  assert.equal(partial.status, "processing");
  assert.equal(partial.amount, 1000);
  assert.equal(partial.evidence.siga.state, "paid");
  assert.equal(partial.evidence.main.state, "pending");
  const failed = summarizeUtilitySettlement(credits, [
    { beneficiary: "cashback", reference: "CB1", state: "succeeded" },
    { beneficiary: "siga", reference: "S1", state: "succeeded" },
    { beneficiary: "besoft", reference: "B1", state: "failed" },
    { beneficiary: "main", reference: "M1", state: "succeeded" },
  ]);
  assert.equal(failed.status, "review");
  const paid = summarizeUtilitySettlement(credits, credits.map(credit => ({
    beneficiary: credit.beneficiary, reference: `${credit.beneficiary}-ref`, state: "succeeded",
  })));
  assert.equal(paid.status, "paid");
});
test("fractional RWF entitlements remain exact despite identical receiving numbers", () => {
  const p = policy();
  delete p.utilityDirectAllocationBps;
  const amounts = companyAmounts(p, "electricity", 1)!;
  assert.equal(moneyRwf(amounts.siga), "0.0075");
  assert.equal(moneyRwf(amounts.besoft), "0.0075");
  assert.equal(BigInt(amounts.siga) + BigInt(amounts.besoft) + BigInt(amounts.main), MONEY_SCALE);
});
test("all nine RRA charge brackets cover both boundaries and keep tax separate", () => {
  const p = policy();
  for (const band of p.rraBands) for (const amount of [band.min, band.max ?? band.min + 1_000_000]) {
    const result = companyAmounts(p, "rra", amount)!;
    assert.equal(moneyRwf(result.tax), String(amount));
    assert.equal(moneyRwf(result.serviceCharge), String(band.serviceCharge));
    assert.equal(moneyRwf(result.agent), String(band.agentEarning));
    assert.equal(BigInt(result.siga) + BigInt(result.besoft), BigInt(result.agent));
    assert.equal(BigInt(result.total), BigInt(result.tax) + BigInt(result.siga) + BigInt(result.besoft) + BigInt(result.main));
  }
});
test("other services require actual cost and share net earnings rather than gross", () => {
  assert.equal(companyAmounts(policy(), "other", 1000), null);
  const result = companyAmounts(policy(), "other", 1000, 800)!;
  assert.equal(moneyRwf(result.siga), "100"); assert.equal(moneyRwf(result.besoft), "100");
  assert.equal(moneyRwf(result.main), "800");
  assert.throws(() => companyAmounts(policy(), "other", 1000, 1001));
});
test("company splits, rate bounds, destination formats and contiguous RRA bands are enforced", () => {
  const badShare = policy(); badShare.sigaShareBps = 5001;
  assert.throws(() => validateCompanyPolicy(badShare));
  const gap = policy(); gap.rraBands[1].min += 1;
  assert.throws(() => validateCompanyPolicy(gap));
  const tooMuch = policy(); tooMuch.utilityCommissionBps.electricity = 10000; tooMuch.creatorContributionBps = 1;
  assert.throws(() => validateCompanyPolicy(tooMuch));
  const tooMuchDirect = policy(); tooMuchDirect.utilityDirectAllocationBps!.electricity.creator = 10000;
  assert.throws(() => validateCompanyPolicy(tooMuchDirect));
  const badPhone = policy(); badPhone.accounts.siga = "invalid";
  assert.throws(() => validateCompanyPolicy(badPhone));
});
test("a future explicitly approved creator percentage is separate from company commission shares", () => {
  const p = policy(); p.creatorContributionBps = 200; validateCompanyPolicy(p);
  const result = companyAmounts(p, "mtnAirtime", 1000)!;
  assert.equal(moneyRwf(result.siga), "21"); assert.equal(moneyRwf(result.besoft), "21");
  assert.equal(moneyRwf(result.creator), "20"); assert.equal(moneyRwf(result.main), "938");
});
test("unknown supplier products are not assigned an invented network commission", () => {
  const p = policy(), order = { verticalId: "airtime", productId: "unknown", productName: "Phone recharge" };
  assert.equal(classifyUtility(p, order), "airtime");
  assert.equal(classifyUtility(p, order, false), "other");
  assert.equal(classifyUtility(p, { ...order, verticalId: "ers", productName: "Voice and Data Bundles" }), "voiceDataBundle");
  p.productMappings = [{ productId: "unknown", category: "mtnAirtime" }];
  assert.equal(classifyUtility(p, order), "airtime");
  assert.equal(classifyUtility(p, order, false), "mtnAirtime");
});
test("every eligible utility allocation conserves the entire collection exactly", () => {
  for (let amount = 1; amount <= 1000; amount += 7) for (const category of ["electricity", "mtnAirtime", "airtelAirtime", "startimes"] as const) {
    const a = companyAmounts(policy(), category, amount)!;
    assert.equal(BigInt(a.siga) + BigInt(a.besoft) + BigInt(a.main) + BigInt(a.creator) + BigInt(a.cashback), BigInt(a.total));
  }
});
test("new policy shares earnings 30% SIGA, 30% BESOFT and 40% Creator Fund", () => {
  const p = { ...policy(), sigaShareBps: 3000, besoftShareBps: 3000, creatorShareBps: 4000 };
  validateCompanyPolicy(p);
  assert.equal(defaultCompanyPolicy().creatorShareBps, 4000);
  const mtn = companyAmounts(p, "mtnAirtime", 1000)!;
  assert.equal(moneyRwf(mtn.commission), "42");
  assert.equal(moneyRwf(mtn.siga), "12.6");
  assert.equal(moneyRwf(mtn.besoft), "12.6");
  assert.equal(moneyRwf(mtn.creator), "16.8");
  assert.equal(moneyRwf(mtn.main), "958");
  const other = companyAmounts(p, "other", 2000, 1000)!;
  assert.equal(moneyRwf(other.siga), "300");
  assert.equal(moneyRwf(other.besoft), "300");
  assert.equal(moneyRwf(other.creator), "400");
  assert.equal(moneyRwf(other.main), "1000");
  const rra = companyAmounts(p, "rra", 1000)!;
  assert.equal(moneyRwf(rra.tax), "1000");
  assert.equal(moneyRwf(rra.siga), "24");
  assert.equal(moneyRwf(rra.besoft), "24");
  assert.equal(moneyRwf(rra.creator), "32");
  assert.equal(moneyRwf(rra.main), "80");
});
test("three-way split preserves fractions and does not add a second creator charge", () => {
  const p = { ...policy(), sigaShareBps: 3000, besoftShareBps: 3000, creatorShareBps: 4000 };
  for (const category of ["electricity", "mtnAirtime", "airtelAirtime", "startimes"] as const) {
    for (let amount = 1; amount < 1000; amount += 7) {
      const a = companyAmounts(p, category, amount)!;
      assert.equal(BigInt(a.siga) + BigInt(a.besoft) + BigInt(a.creator), BigInt(a.commission));
       assert.equal(BigInt(a.siga) + BigInt(a.besoft) + BigInt(a.creator) + BigInt(a.main) + BigInt(a.cashback), BigInt(a.total));
    }
  }
  p.creatorContributionBps = 200;
  assert.throws(() => validateCompanyPolicy(p));
});
test("historical policy snapshots without creatorShareBps retain their original entitlements", () => {
  const p: CompanyPaymentPolicy = policy(); delete p.creatorShareBps;
  validateCompanyPolicy(p);
  const a = companyAmounts(p, "mtnAirtime", 1000)!;
  assert.equal(moneyRwf(a.siga), "21");
  assert.equal(moneyRwf(a.besoft), "21");
  assert.equal(moneyRwf(a.creator), "0");
});

test("legacy airtime snapshots without an explicit Creator Fund share stay unchanged", () => {
  const p = policy();
  p.airtimeAllocationBps = { customerCashback: 100, siga: 100, besoft: 100 };
  const result = companyAmounts(p, "airtime", 1000)!;
  assert.equal(moneyRwf(result.cashback), "10");
  assert.equal(moneyRwf(result.siga), "10");
  assert.equal(moneyRwf(result.besoft), "10");
  assert.equal(moneyRwf(result.creator), "0");
  assert.equal(moneyRwf(result.main), "970");
});
