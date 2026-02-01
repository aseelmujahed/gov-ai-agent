import { PASSPORT_ISSUANCE_KEYWORDS } from "./PASSPORT_ISSUANCE_KEYWORDS";

export type PassportIssuanceReason =
  | "LOST"
  | "DAMAGED"
  | "EXPIRED"
  | "RENEW"
  | "FIRST_TIME"
  | "DIPLOMATIC"
  | null;

export function detectPassportIssuanceReason(
  text: string
): PassportIssuanceReason {
  const normalized = text.trim();

  const contains = (words: string[]) =>
    words.some((w) => normalized.includes(w));

  if (contains(PASSPORT_ISSUANCE_KEYWORDS.DIPLOMATIC)) return "DIPLOMATIC";
  if (contains(PASSPORT_ISSUANCE_KEYWORDS.FIRST_TIME)) return "FIRST_TIME";
  if (contains(PASSPORT_ISSUANCE_KEYWORDS.LOST)) return "LOST";
  if (contains(PASSPORT_ISSUANCE_KEYWORDS.DAMAGED)) return "DAMAGED";
  if (contains(PASSPORT_ISSUANCE_KEYWORDS.EXPIRED)) return "EXPIRED";

  // 🆕 CHANGE semantically maps to RENEW (user has passport and wants to update it)
  if (contains(PASSPORT_ISSUANCE_KEYWORDS.CHANGE)) return "RENEW";
  if (contains(PASSPORT_ISSUANCE_KEYWORDS.RENEW)) return "RENEW";

  return null;
}
