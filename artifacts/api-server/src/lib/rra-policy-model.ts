export type RraMarket = "qtone" | "monetix";
export type RraRounding = "collection_remainder" | "admin_extra" | "besoft_extra";
export type RraBand = {
  min: number;
  max: number | null;
  serviceCharge: number;
  sharedAmount: number;
};
export type RraPolicy = {
  bands: RraBand[];
  allocationBps: { customerCashback: number; besoft: number; admin: number };
  rounding: RraRounding;
  recipients: { besoft: string; admin: string; main: string };
};
export type RraAmounts = {
  serviceAmount: number;
  serviceCharge: number;
  totalAmount: number;
  sharedAmount: number;
  customerCashback: number;
  besoft: number;
  admin: number;
  main: number;
};
export type RraPaymentCredit = {
  beneficiary: "cashback" | "besoft" | "admin" | "main";
  phone: string;
  typeId: 1 | 2;
  amount: number;
  message: string;
};

export const DEFAULT_RRA_BANDS: RraBand[] = [
  { min: 1, max: 1_000, serviceCharge: 160, sharedAmount: 80 },
  { min: 1_001, max: 10_000, serviceCharge: 300, sharedAmount: 150 },
  { min: 10_001, max: 40_000, serviceCharge: 500, sharedAmount: 250 },
  { min: 40_001, max: 75_000, serviceCharge: 1_000, sharedAmount: 500 },
  { min: 75_001, max: 150_000, serviceCharge: 1_500, sharedAmount: 750 },
  { min: 150_001, max: 500_000, serviceCharge: 2_000, sharedAmount: 1_000 },
  { min: 500_001, max: 1_000_000, serviceCharge: 3_000, sharedAmount: 1_500 },
  { min: 1_000_001, max: 5_000_000, serviceCharge: 5_000, sharedAmount: 2_500 },
  { min: 5_000_001, max: null, serviceCharge: 10_000, sharedAmount: 5_000 },
];

export function defaultRraPolicy(recipients: RraPolicy["recipients"]): RraPolicy {
  return {
    bands: DEFAULT_RRA_BANDS.map(band => ({ ...band })),
    // The supplied table amounts allocate each shared amount 50/25/25.
    allocationBps: { customerCashback: 5_000, besoft: 2_500, admin: 2_500 },
    rounding: "admin_extra",
    recipients: { ...recipients },
  };
}

export function validateRraPolicy(policy: RraPolicy): void {
  if (!policy || !Array.isArray(policy.bands) || policy.bands.length < 1 || policy.bands.length > 30) {
    throw new Error("Add between one and thirty RRA charge brackets.");
  }
  let previousMax = 0;
  policy.bands.forEach((band, index) => {
    if (!Number.isSafeInteger(band.min) || band.min !== previousMax + 1 ||
      (band.max !== null && (!Number.isSafeInteger(band.max) || band.max < band.min)) ||
      !Number.isSafeInteger(band.serviceCharge) || band.serviceCharge < 0 ||
      !Number.isSafeInteger(band.sharedAmount) || band.sharedAmount < 0 ||
      band.sharedAmount > band.serviceCharge ||
      (index < policy.bands.length - 1 && band.max === null) ||
      (index === policy.bands.length - 1 && band.max !== null)) {
      throw new Error("RRA brackets must be continuous, non-overlapping and end with one open-ended bracket.");
    }
    previousMax = band.max ?? band.min;
  });
  const rates = Object.values(policy.allocationBps ?? {});
  if (rates.length !== 3 || rates.some(rate => !Number.isInteger(rate) || rate < 0 || rate > 10_000) ||
    rates.reduce((sum, rate) => sum + rate, 0) !== 10_000) {
    throw new Error("Customer, BESOFT and Admin shares must total 100% of the shared amount.");
  }
  if (!["collection_remainder", "admin_extra", "besoft_extra"].includes(policy.rounding)) {
    throw new Error("Choose a supported whole-RWF rounding rule.");
  }
  if (![policy.recipients?.besoft, policy.recipients?.admin, policy.recipients?.main]
    .every(phone => typeof phone === "string" && /^2507\d{8}$/.test(phone))) {
    throw new Error("Enter valid Rwanda Mobile Money numbers for BESOFT, Admin and collection.");
  }
}

export function rraBandForAmount(policy: RraPolicy, amount: number): RraBand | null {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 2_000_000_000) return null;
  return policy.bands.find(band => amount >= band.min && (band.max === null || amount <= band.max)) ?? null;
}

export function rraChargeQuote(policy: RraPolicy, serviceAmount: number): RraAmounts | null {
  validateRraPolicy(policy);
  const band = rraBandForAmount(policy, serviceAmount);
  if (!band) return null;
  const totalAmount = serviceAmount + band.serviceCharge;
  if (!Number.isSafeInteger(totalAmount) || totalAmount > 2_147_483_647) {
    throw new Error("The RRA total exceeds the supported RWF payment limit.");
  }
  const shares = [
    { key: "customerCashback" as const, bps: policy.allocationBps.customerCashback },
    { key: "besoft" as const, bps: policy.allocationBps.besoft },
    { key: "admin" as const, bps: policy.allocationBps.admin },
  ];
  const floorAmounts = Object.fromEntries(shares.map(({ key, bps }) => [
    key, Math.floor(band.sharedAmount * bps / 10_000),
  ])) as Pick<RraAmounts, "customerCashback" | "besoft" | "admin">;
  const floorTotal = floorAmounts.customerCashback + floorAmounts.besoft + floorAmounts.admin;
  const fractional = shares.map(({ key, bps }, index) => ({
    key, index, remainder: band.sharedAmount * bps % 10_000,
  })).filter(item => item.remainder > 0);
  const preferred = policy.rounding === "admin_extra" ? "admin"
    : policy.rounding === "besoft_extra" ? "besoft" : null;
  fractional.sort((a, b) => b.remainder - a.remainder ||
    (a.key === preferred ? -1 : b.key === preferred ? 1 : a.index - b.index));
  const extras = policy.rounding === "collection_remainder" ? 0 : band.sharedAmount - floorTotal;
  for (let index = 0; index < extras; index++) {
    const recipient = fractional[index];
    if (recipient) floorAmounts[recipient.key] += 1;
  }
  const distributed = floorAmounts.customerCashback + floorAmounts.besoft + floorAmounts.admin;
  return {
    serviceAmount,
    serviceCharge: band.serviceCharge,
    totalAmount,
    sharedAmount: band.sharedAmount,
    ...floorAmounts,
    main: totalAmount - distributed,
  };
}

export function rraPaymentCredits(
  policy: RraPolicy,
  amounts: RraAmounts,
  payer: string,
  customerDestination: { kind: "payer" } | { kind: "configured"; phone: string } = { kind: "payer" },
  brand: "QTONE" | "MONETIX" = "QTONE",
): RraPaymentCredit[] {
  const customerPhone = customerDestination.kind === "configured" ? customerDestination.phone : payer;
  if (![payer, customerPhone, policy.recipients.besoft, policy.recipients.admin, policy.recipients.main]
    .every(phone => /^2507\d{8}$/.test(phone))) {
    throw new Error("RRA Mobile Money recipients must be valid Rwanda numbers.");
  }
  const allRows: RraPaymentCredit[] = [
    { beneficiary: "cashback", phone: customerPhone, typeId: customerDestination.kind === "payer" ? 2 : 1,
      amount: amounts.customerCashback, message: `${brand} RRA customer cashback` },
    { beneficiary: "besoft", phone: policy.recipients.besoft, typeId: 1,
      amount: amounts.besoft, message: `${brand} RRA BESOFT share` },
    { beneficiary: "admin", phone: policy.recipients.admin, typeId: 1,
      amount: amounts.admin, message: `${brand} RRA Admin share` },
    { beneficiary: "main", phone: policy.recipients.main, typeId: 1,
      amount: amounts.main, message: `${brand} RRA collection remainder` },
  ];
  const rows = allRows.filter(row => row.amount > 0);
  if (rows.reduce((sum, row) => sum + row.amount, 0) !== amounts.totalAmount) {
    throw new Error("RRA credits do not equal the total customer charge.");
  }
  return rows;
}

export function rraSettlementIdempotencyKey(market: RraMarket, orderId: string) {
  return `${market}-rra-${orderId}`;
}
