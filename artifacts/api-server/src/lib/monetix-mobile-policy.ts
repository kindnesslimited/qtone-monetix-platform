export function monetixMobilePrice(value = process.env.MONETIX_MOBILE_PASS_TZS): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount >= 100 && amount <= 1_000_000 ? amount : null;
}

export function monetixMobilePhone(value: string): string | null {
  let phone = value.trim().replace(/[\s()+.-]/g, "");
  if (/^0[67]\d{8}$/.test(phone)) phone = `255${phone.slice(1)}`;
  return /^255[67]\d{8}$/.test(phone) ? phone : null;
}

export function monetixCountryPhone(value: string, country: "RW" | "TZ") {
  if (country === "TZ") return monetixMobilePhone(value);
  let phone = value.trim().replace(/[\s()+.-]/g, "");
  if (/^07\d{8}$/.test(phone)) phone = `250${phone.slice(1)}`;
  return /^2507\d{8}$/.test(phone) ? phone : null;
}
export function monetixCountryPrice(country: "RW" | "TZ") {
  return monetixMobilePrice(country === "RW" ? process.env.MONETIX_MOBILE_PASS_RWF : process.env.MONETIX_MOBILE_PASS_TZS);
}
export function monetixCollectionPayee(country: "RW" | "TZ") {
  const phone = (country === "RW" ? process.env.MONETIX_RW_COLLECTION_NUMBER : process.env.MONETIX_TZ_COLLECTION_NUMBER)?.replace(/[\s()+.-]/g, "");
  if (!phone || !monetixCountryPhone(phone, country)) throw new Error("Monetix collection account is not configured.");
  return phone;
}
