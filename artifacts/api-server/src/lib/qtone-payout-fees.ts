import { db, qtoneCreatorPayoutFeeRulesTable } from "@workspace/db";

export type QtonePayoutFeeRule = {
  countryCode: string;
  countryName: string;
  currencyCode: string;
  amountMinor: number;
  currencyExponent: number;
  paymentMethod: string;
  updatedBy: string | null;
  updatedAt: Date | null;
};

export const DEFAULT_QTONE_PAYOUT_FEE_RULES: QtonePayoutFeeRule[] = [
  { countryCode: "RW", countryName: "Rwanda", currencyCode: "RWF", amountMinor: 100, currencyExponent: 0, paymentMethod: "mtn_momo_collection", updatedBy: null, updatedAt: null },
  { countryCode: "BI", countryName: "Burundi", currencyCode: "EUR", amountMinor: 30, currencyExponent: 2, paymentMethod: "card", updatedBy: null, updatedAt: null },
  { countryCode: "CD", countryName: "Democratic Republic of the Congo", currencyCode: "EUR", amountMinor: 30, currencyExponent: 2, paymentMethod: "card", updatedBy: null, updatedAt: null },
  { countryCode: "TZ", countryName: "Tanzania", currencyCode: "TZS", amountMinor: 100, currencyExponent: 0, paymentMethod: "azam_pay_collection", updatedBy: null, updatedAt: null },
  { countryCode: "UG", countryName: "Uganda", currencyCode: "EUR", amountMinor: 30, currencyExponent: 2, paymentMethod: "card", updatedBy: null, updatedAt: null },
  { countryCode: "KE", countryName: "Kenya", currencyCode: "EUR", amountMinor: 30, currencyExponent: 2, paymentMethod: "card", updatedBy: null, updatedAt: null },
  { countryCode: "DEFAULT", countryName: "All other countries", currencyCode: "EUR", amountMinor: 30, currencyExponent: 2, paymentMethod: "card", updatedBy: null, updatedAt: null },
];

export async function listQtonePayoutFeeRules(): Promise<QtonePayoutFeeRule[]> {
  const saved = await db.select().from(qtoneCreatorPayoutFeeRulesTable);
  const byCountry = new Map(DEFAULT_QTONE_PAYOUT_FEE_RULES.map((rule) => [rule.countryCode, rule]));
  for (const rule of saved) byCountry.set(rule.countryCode, rule);
  return [...byCountry.values()].sort((a, b) => {
    if (a.countryCode === "DEFAULT") return 1;
    if (b.countryCode === "DEFAULT") return -1;
    return a.countryName.localeCompare(b.countryName);
  });
}

export async function getQtonePayoutFeeRule(countryCode: string): Promise<QtonePayoutFeeRule | undefined> {
  const rules = await listQtonePayoutFeeRules();
  const defaultRule = rules.find((rule) => rule.countryCode === "DEFAULT");
  return rules.find((rule) => rule.countryCode === countryCode) ??
    (defaultRule ? { ...defaultRule, countryCode, countryName: countryCode } : undefined);
}

export function majorAmountFromPayoutFee(rule: Pick<QtonePayoutFeeRule, "amountMinor" | "currencyExponent">): number {
  return rule.amountMinor / 10 ** rule.currencyExponent;
}

