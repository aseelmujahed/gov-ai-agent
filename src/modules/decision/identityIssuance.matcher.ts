import { IDENTITY_ISSUANCE_KEYWORDS } from "./identityIssuance.keywords";

export type IdentityIssuanceReason = "LOST" | "DAMAGED" | "UPDATE" | null;

export function normalize(text: string): string {
  return (text ?? "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)])
    .replace(/[؟?!.،,]/g, "")
    .replace(/\s+/g, " ");
}

export function detectIdentityIssuanceReason(
  text: string
): IdentityIssuanceReason {
  const normalized = normalize(text);

  const contains = (words: string[]) =>
    words.some((w) => normalized.includes(normalize(w)));

  if (contains(IDENTITY_ISSUANCE_KEYWORDS.LOST)) return "LOST";
  if (contains(IDENTITY_ISSUANCE_KEYWORDS.DAMAGED)) return "DAMAGED";
  if (contains(IDENTITY_ISSUANCE_KEYWORDS.UPDATE)) return "UPDATE";

  return null;
}
