export type PaidRadioProduct = {
  slug: "bb-kigali-fm" | "efm-tanzania";
  amount: number;
  currency: "RWF" | "TZS";
  country: "RW" | "TZ";
  collectionMethod: "mtn_momo_collection" | "azam_pay_collection";
  payoutMethod: "mtn_momo_disbursement" | "azam_pay_disbursement";
  ownerPayoutEnv: string;
  monetixPayoutEnv: string;
  sharedWalletApproved: boolean;
};

export const PAID_RADIO_PRODUCTS: Record<PaidRadioProduct["slug"], PaidRadioProduct> = {
  "bb-kigali-fm": {
    slug: "bb-kigali-fm",
    amount: 1000,
    currency: "RWF",
    country: "RW",
    collectionMethod: "mtn_momo_collection",
    payoutMethod: "mtn_momo_disbursement",
    ownerPayoutEnv: "BESOFT_BB_KIGALI_OWNER_MSISDN",
    monetixPayoutEnv: "BESOFT_MONETIX_PAYOUT_MSISDN",
    sharedWalletApproved: true,
  },
  "efm-tanzania": {
    slug: "efm-tanzania",
    amount: 500,
    currency: "TZS",
    country: "TZ",
    collectionMethod: "azam_pay_collection",
    payoutMethod: "azam_pay_disbursement",
    ownerPayoutEnv: "BESOFT_EFM_OWNER_MSISDN",
    monetixPayoutEnv: "BESOFT_TANZANIA_MONETIX_PAYOUT_MSISDN",
    sharedWalletApproved: false,
  },
};

export function normalizeMsisdn(value: string): string | null {
  if (!/^\+?[\d\s().-]+$/.test(value)) return null;
  const normalized = value.replace(/\D/g, "");
  return normalized.length >= 10 && normalized.length <= 15 ? normalized : null;
}

export function phoneIsValid(country: PaidRadioProduct["country"], value: string): boolean {
  return country === "RW" ? /^2507\d{8}$/.test(value) : /^255[67]\d{8}$/.test(value);
}
