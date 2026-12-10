import {
  getPlayPawaAccountBasicInfo,
  normalizePlayPawaMtnPhone,
  type PlayPawaAccountBasicInfo,
} from "./qtone-playpawa";

export type UtilityPayerVerification = {
  network: "MTN";
  verified: boolean;
  registeredName: string | null;
  reason: string | null;
};

type AccountLookup = (phone: string) => Promise<PlayPawaAccountBasicInfo>;

export async function verifyUtilityPayerName(
  phone: string,
  lookup: AccountLookup = getPlayPawaAccountBasicInfo,
): Promise<UtilityPayerVerification> {
  const normalizedPhone = normalizePlayPawaMtnPhone(phone);
  if (!normalizedPhone) {
    return {
      network: "MTN",
      verified: false,
      registeredName: null,
      reason: "This checkout accepts MTN Rwanda Mobile Money numbers only.",
    };
  }
  try {
    const account = await lookup(normalizedPhone);
    return {
      network: "MTN",
      verified: true,
      registeredName: account.registeredName,
      reason: null,
    };
  } catch {
    return {
      network: "MTN",
      verified: false,
      registeredName: null,
      reason: "MTN did not return a registered name. Check the debit number carefully.",
    };
  }
}
