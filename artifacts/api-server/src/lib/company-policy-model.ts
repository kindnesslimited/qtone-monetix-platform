export const MONEY_SCALE = 100_000_000n;
export type UtilityCategory = "electricity" | "airtime" | "voiceDataBundle" | "mtnAirtime" | "airtelAirtime" | "startimes" | "rra" | "other";
export type CompanyPaymentPolicy = {
  accounts: { siga: string; besoft: string; main: string; creator: string };
  utilityCommissionBps: { electricity: number; mtnAirtime: number; airtelAirtime: number; startimes: number };
  airtimeAllocationBps?: { customerCashback: number; siga: number; besoft: number; creator?: number };
  utilityDirectAllocationBps?: {
    electricity: { customerCashback: number; creator: number; besoft: number };
    startimes: { customerCashback: number; creator: number; besoft: number };
  };
  sigaShareBps: number; besoftShareBps: number; creatorShareBps?: number; creatorContributionBps: number;
  subscriptionCreatorShareBps?: number;
  membershipPaymentMethods?: { besoft: boolean; stripe: boolean; paypal: boolean };
  customerMobileMoneyProviders?: { mopay: boolean; besoft: boolean };
  companyFundingMethod: "merchant_balance" | "payer_funded";
  productMappings: Array<{ productId: string; category: UtilityCategory }>;
  rraBands: Array<{ min: number; max: number | null; serviceCharge: number; agentEarning: number }>;
};
export function defaultCompanyPolicy(): CompanyPaymentPolicy {
  const commission = process.env.QTONE_CASHOUT_PAYER_MSISDN?.replace(/\D/g, "") ?? "";
  return {
    accounts: { siga: commission, besoft: commission, main: process.env.QTONE_UTILITY_SETTLEMENT_PAYEE_MSISDN?.replace(/\D/g, "") ?? "", creator: commission },
    utilityCommissionBps: { electricity: 150, mtnAirtime: 420, airtelAirtime: 550, startimes: 300 },
    airtimeAllocationBps: { customerCashback: 100, siga: 50, besoft: 75, creator: 100 },
    utilityDirectAllocationBps: {
      electricity: { customerCashback: 100, creator: 50, besoft: 0 },
      startimes: { customerCashback: 100, creator: 100, besoft: 100 },
    },
    sigaShareBps: 3000, besoftShareBps: 3000, creatorShareBps: 4000, creatorContributionBps: 0,
    subscriptionCreatorShareBps: 4000,
    membershipPaymentMethods: { besoft: true, stripe: true, paypal: true },
    // Both routes are approved; Rwanda checkouts prefer MoPay for new payments.
    customerMobileMoneyProviders: { mopay: true, besoft: true },
    companyFundingMethod: "payer_funded", productMappings: [],
    rraBands: ([
      [1, 1000, 160, 80], [1001, 10000, 300, 150], [10001, 40000, 500, 250],
      [40001, 75000, 1000, 500], [75001, 150000, 1500, 750], [150001, 500000, 2000, 1000],
      [500001, 1000000, 3000, 1500], [1000001, 5000000, 5000, 2500], [5000001, null, 10000, 5000],
    ] as Array<[number, number | null, number, number]>).map(([min, max, serviceCharge, agentEarning]) => ({ min, max, serviceCharge, agentEarning })),
  };
}
export function validateCompanyPolicy(policy: CompanyPaymentPolicy): void {
  if (policy.membershipPaymentMethods && (
    Object.keys(policy.membershipPaymentMethods).length !== 3 ||
    Object.values(policy.membershipPaymentMethods).some(value => typeof value !== "boolean")
  )) throw new Error("Choose enabled membership payment methods.");
  if (policy.customerMobileMoneyProviders && (
    Object.keys(policy.customerMobileMoneyProviders).length !== 2 ||
    Object.values(policy.customerMobileMoneyProviders).some(value => typeof value !== "boolean")
  )) throw new Error("Choose which customer Mobile Money providers are enabled.");
  const bps = [policy.sigaShareBps, policy.besoftShareBps, policy.creatorShareBps ?? 0, policy.subscriptionCreatorShareBps ?? 4000, policy.creatorContributionBps, ...Object.values(policy.utilityCommissionBps)];
  const airtimeBps = Object.values(policy.airtimeAllocationBps ?? { customerCashback: 100, siga: 50, besoft: 75, creator: 100 });
  const directAllocations = policy.utilityDirectAllocationBps ?? {
    electricity: { customerCashback: 100, creator: 50, besoft: 0 },
    startimes: { customerCashback: 100, creator: 100, besoft: 100 },
  };
  const directAllocationBps = [...Object.values(directAllocations.electricity), ...Object.values(directAllocations.startimes)];
  if (bps.some(n => !Number.isInteger(n) || n < 0 || n > 10000) ||
      airtimeBps.some(n => !Number.isInteger(n) || n < 0 || n > 10000) ||
      airtimeBps.reduce((sum, n) => sum + n, 0) > 10000 ||
      directAllocationBps.some(n => !Number.isInteger(n) || n < 0 || n > 10000) ||
      Object.values(directAllocations).some(allocation => Object.values(allocation).reduce((sum, n) => sum + n, 0) > 10000) ||
      policy.sigaShareBps + policy.besoftShareBps + (policy.creatorShareBps ?? 0) !== 10000 ||
      ((policy.creatorShareBps ?? 0) > 0 && policy.creatorContributionBps !== 0) ||
      Object.values(policy.utilityCommissionBps).some(n => n + policy.creatorContributionBps > 10000)) {
      throw new Error("Company commission shares must total 100%, and airtime allocations must fit within the customer payment.");
  }
  if (Object.values(policy.accounts).some(phone => !/^2507\d{8}$/.test(phone))) throw new Error("Enter valid Rwanda receiving numbers, starting 2507.");
  if (new Set(policy.productMappings.map(item => item.productId)).size !== policy.productMappings.length) throw new Error("A supplier product can have only one category.");
  let next = 1;
  if (!policy.rraBands.length) throw new Error("RRA charge bands are required.");
  policy.rraBands.forEach((band, index) => {
    if (![band.min, band.serviceCharge, band.agentEarning].every(Number.isSafeInteger) ||
        band.min !== next || band.serviceCharge < 0 || band.agentEarning < 0 ||
        band.agentEarning > band.serviceCharge ||
        (index === policy.rraBands.length - 1 ? band.max !== null : band.max === null) ||
        (band.max !== null && (!Number.isSafeInteger(band.max) || band.max < band.min))) {
      throw new Error("RRA bands must cover every whole RWF amount without gaps or overlaps, ending in an unlimited band.");
    }
    next = band.max === null ? next : band.max + 1;
  });
}
export function classifyUtility(
  policy: CompanyPaymentPolicy,
  order: { productId: string; productName: string; verticalId: string },
  splitAirtime = true,
): UtilityCategory {
  const verticalId = order.verticalId.toLowerCase();
  if (splitAirtime && verticalId === "airtime") return "airtime";
  if (splitAirtime && verticalId === "ers") return "voiceDataBundle";
  const mapped = policy.productMappings.find(item => item.productId === order.productId);
  if (mapped && (splitAirtime || mapped.category !== "airtime")) return mapped.category;
  const name = `${order.verticalId} ${order.productName}`.toLowerCase();
  if (/\brra\b/.test(name)) return "rra";
  if (/electric|cashpower|\beu?cl\b/.test(name)) return "electricity";
  if (/startimes|star times/.test(name)) return "startimes";
  if (/airtime/.test(name) && /airtel|tigo/.test(name)) return "airtelAirtime";
  if (/airtime/.test(name) && /\bmtn\b/.test(name)) return "mtnAirtime";
  return "other";
}
export function rraCharge(policy: CompanyPaymentPolicy, amount: number) {
  const band = policy.rraBands.find(item => amount >= item.min && (item.max === null || amount <= item.max));
  if (!band) throw new Error("No approved RRA charge band covers this amount.");
  return band;
}
export function companyAmounts(policy: CompanyPaymentPolicy, category: UtilityCategory, amount: number, supplierCost: number | null = null) {
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("Invalid whole RWF service amount.");
  const service = BigInt(amount) * MONEY_SCALE;
  let charge = 0n, agent = 0n, commission = 0n, creator = 0n, cashback = 0n, cost = 0n, tax = 0n;
  if (category === "rra") {
    const band = rraCharge(policy, amount);
    charge = BigInt(band.serviceCharge) * MONEY_SCALE;
    agent = BigInt(band.agentEarning) * MONEY_SCALE;
    tax = service;
  } else if (category === "airtime" || category === "voiceDataBundle") {
    // Missing creator shares in old encrypted order snapshots remain zero.
    const split = policy.airtimeAllocationBps ?? { customerCashback: 100, siga: 100, besoft: 100, creator: 0 };
    cashback = service * BigInt(split.customerCashback) / 10_000n;
    const sigaShare = service * BigInt(split.siga) / 10_000n;
    const besoftShare = service * BigInt(split.besoft) / 10_000n;
    const total = service;
    const creatorShare = service * BigInt(split.creator ?? 0) / 10_000n;
    const main = service - cashback - sigaShare - besoftShare - creatorShare;
    if (main < 0n) throw new Error("Cashback and company allocations exceed the collected amount.");
    return Object.fromEntries(Object.entries({
      service, total, commission: sigaShare + besoftShare + creatorShare, serviceCharge: charge, agent, tax, supplierCost: cost,
      siga: sigaShare, besoft: besoftShare, creator: creatorShare, cashback, main,
    }).map(([key, value]) => [key, value.toString()])) as Record<string, string>;
  } else if ((category === "electricity" || category === "startimes") && policy.utilityDirectAllocationBps?.[category]) {
    const split = policy.utilityDirectAllocationBps[category]!;
    cashback = BigInt(amount) * BigInt(split.customerCashback) / 10_000n * MONEY_SCALE;
    creator = BigInt(amount) * BigInt(split.creator) / 10_000n * MONEY_SCALE;
    const besoftShare = BigInt(amount) * BigInt(split.besoft) / 10_000n * MONEY_SCALE;
    commission = creator + besoftShare;
    const total = service;
    const main = total - cashback - creator - besoftShare;
    if (main < 0n) throw new Error("Cashback and utility allocations exceed the collected amount.");
    return Object.fromEntries(Object.entries({
      service, total, commission, serviceCharge: charge, agent, tax, supplierCost: cost,
      siga: 0n, besoft: besoftShare, creator, cashback, main,
    }).map(([key, value]) => [key, value.toString()])) as Record<string, string>;
  } else if (category === "other") {
    if (supplierCost === null) return null;
    if (!Number.isSafeInteger(supplierCost) || supplierCost < 0 || supplierCost > amount) throw new Error("Supplier cost must be between zero and the collected service amount.");
    cost = BigInt(supplierCost) * MONEY_SCALE;
    commission = service - cost;
  } else {
    commission = BigInt(amount) * BigInt(policy.utilityCommissionBps[category]) * 10_000n;
    creator = BigInt(amount) * BigInt(policy.creatorContributionBps) * 10_000n;
  }
  const shareBase = category === "rra" ? agent : commission;
  const siga = shareBase * BigInt(policy.sigaShareBps) / 10_000n;
  const creatorShare = shareBase * BigInt(policy.creatorShareBps ?? 0) / 10_000n;
  const besoft = shareBase - siga - creatorShare;
  creator += creatorShare;
  const total = service + charge;
  const main = total - tax - siga - besoft - creator;
  if (main < 0n) throw new Error("Approved allocations exceed the collection.");
  return Object.fromEntries(Object.entries({ service, total, commission, serviceCharge: charge, agent, tax, supplierCost: cost, siga, besoft, creator, cashback, main })
    .map(([key, value]) => [key, value.toString()])) as Record<string, string>;
}

export type UtilityPaymentCredit = {
  beneficiary: "cashback" | "siga" | "besoft" | "creator" | "main";
  phone: string;
  typeId: 1 | 2;
  amount: number;
  message: string;
};

export function summarizeUtilitySettlement(
  credits: Array<{ beneficiary: string; amount: number }>,
  providerProof: Array<{ beneficiary: string; reference: string | null; state: string }>,
) {
  const proofByBeneficiary = new Map(providerProof.map(item => [item.beneficiary, item]));
  const evidence: Record<string, { state: string; reference: string | null }> = {};
  let amount = 0;
  let allPaid = true;
  let needsReview = false;
  for (const credit of credits) {
    if (!Number.isSafeInteger(credit.amount) || credit.amount < 0) {
      throw new Error("Utility transfer amounts must be whole nonnegative RWF.");
    }
    if (credit.amount === 0) continue;
    amount += credit.amount;
    if (!Number.isSafeInteger(amount)) throw new Error("Utility transfer total is out of range.");
    const proof = proofByBeneficiary.get(credit.beneficiary);
    const state = proof?.state === "succeeded" ? "paid"
      : proof?.state === "failed" || proof?.state === "review" ? proof.state
        : "pending";
    evidence[credit.beneficiary] = { state, reference: proof?.reference ?? null };
    if (state !== "paid") allPaid = false;
    if (state === "failed" || state === "review") needsReview = true;
  }
  return {
    amount,
    evidence,
    status: allPaid && amount > 0 ? "paid" as const : needsReview ? "review" as const : "processing" as const,
  };
}

export function utilityPaymentCredits(
  policy: CompanyPaymentPolicy,
  amount: number,
  payer: string,
  category: "airtime" | "voiceDataBundle" | "electricity" | "startimes" = "airtime",
  roundingSeed = "",
): UtilityPaymentCredit[] {
  if ((category === "electricity" || category === "startimes") && !policy.utilityDirectAllocationBps?.[category]) {
    throw new Error("This utility does not have an approved direct payment split.");
  }
  const amounts = companyAmounts(policy, category, amount)!;
  const whole = wholeRwfUtilityAllocations(amounts, amount, roundingSeed);
  const serviceLabel = category === "airtime" ? "airtime"
    : category === "voiceDataBundle" ? "voice/data bundle"
      : category === "startimes" ? "StarTimes" : "electricity";
  const rows: UtilityPaymentCredit[] = [
    { beneficiary: "cashback" as const, phone: payer, typeId: 2 as const, amount: whole.cashback, message: `QTONE ${serviceLabel} cashback` },
    { beneficiary: "siga" as const, phone: policy.accounts.siga, typeId: 1 as const, amount: whole.siga, message: "QTONE SIGA share" },
    { beneficiary: "besoft" as const, phone: policy.accounts.besoft, typeId: 1 as const, amount: whole.besoft, message: "QTONE BESOFT share" },
    { beneficiary: "creator" as const, phone: policy.accounts.creator, typeId: 1 as const, amount: whole.creator, message: `QTONE ${serviceLabel} Creator Fund` },
    { beneficiary: "main" as const, phone: policy.accounts.main, typeId: 1 as const, amount: whole.main, message: "QTONE collection" },
  ].filter(row => row.amount > 0);
  if (rows.reduce((sum, row) => sum + row.amount, 0) !== amount) {
    throw new Error("Utility payment allocations do not equal the collected amount.");
  }
  return rows;
}

const TRANSFER_BENEFICIARIES = ["cashback", "siga", "besoft", "creator", "main"] as const;
type TransferBeneficiary = (typeof TRANSFER_BENEFICIARIES)[number];

/**
 * Provider transfers accept whole RWF, while ledger percentages can be fractional.
 * Round down each exact entitlement, then assign the remaining whole RWF to the
 * largest fractional remainders. A seed rotates exact ties so repeated small
 * purchases do not always favor the same recipient. Ledger settlement snapshots
 * must record these actual whole-RWF credits; historical orders keep their frozen
 * policy and their own deterministic seed.
 */
export function wholeRwfUtilityAllocations(
  amounts: Record<string, string>,
  totalRwf: number,
  roundingSeed = "",
): Record<TransferBeneficiary, number> {
  if (!Number.isSafeInteger(totalRwf) || totalRwf < 1) throw new Error("Invalid whole-RWF collection amount.");
  const totalUnits = BigInt(totalRwf) * MONEY_SCALE;
  const exact = Object.fromEntries(TRANSFER_BENEFICIARIES.map(key => {
    const value = BigInt(amounts[key] ?? "0");
    if (value < 0n) throw new Error("Utility allocation cannot be negative.");
    return [key, value];
  })) as Record<TransferBeneficiary, bigint>;
  if (TRANSFER_BENEFICIARIES.reduce((sum, key) => sum + exact[key], 0n) !== totalUnits) {
    throw new Error("Utility allocations do not equal the collected amount.");
  }
  const rounded = Object.fromEntries(TRANSFER_BENEFICIARIES.map(key =>
    [key, Number(exact[key] / MONEY_SCALE)])) as Record<TransferBeneficiary, number>;
  const floorTotal = TRANSFER_BENEFICIARIES.reduce((sum, key) => sum + rounded[key], 0);
  const remaining = totalRwf - floorTotal;
  const rotation = roundingSeed
    ? Array.from(roundingSeed).reduce((sum, char) => (sum * 33 + char.charCodeAt(0)) >>> 0, 5381) % TRANSFER_BENEFICIARIES.length
    : 0;
  const candidates = TRANSFER_BENEFICIARIES
    .map((key, index) => ({ key, index, fraction: exact[key] % MONEY_SCALE }))
    .filter(item => item.fraction > 0n)
    .sort((a, b) => a.fraction === b.fraction
      ? ((a.index - rotation + TRANSFER_BENEFICIARIES.length) % TRANSFER_BENEFICIARIES.length) -
        ((b.index - rotation + TRANSFER_BENEFICIARIES.length) % TRANSFER_BENEFICIARIES.length)
      : a.fraction > b.fraction ? -1 : 1);
  if (remaining < 0 || remaining > candidates.length) {
    throw new Error("Whole-RWF rounding could not balance the utility collection.");
  }
  for (let i = 0; i < remaining; i++) rounded[candidates[i]!.key] += 1;
  return rounded;
}
export function moneyRwf(units: string | bigint): string {
  const n = BigInt(units), sign = n < 0n ? "-" : "", abs = n < 0n ? -n : n;
  const fraction = (abs % MONEY_SCALE).toString().padStart(8, "0").replace(/0+$/, "");
  return `${sign}${abs / MONEY_SCALE}${fraction ? `.${fraction}` : ""}`;
}
