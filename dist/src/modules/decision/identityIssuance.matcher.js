import { IDENTITY_ISSUANCE_KEYWORDS } from "./identityIssuance.keywords";
export function detectIdentityIssuanceReason(text) {
    const normalized = text.trim();
    const contains = (words) => words.some((w) => normalized.includes(w));
    if (contains(IDENTITY_ISSUANCE_KEYWORDS.LOST))
        return "LOST";
    if (contains(IDENTITY_ISSUANCE_KEYWORDS.DAMAGED))
        return "DAMAGED";
    if (contains(IDENTITY_ISSUANCE_KEYWORDS.UPDATE))
        return "UPDATE";
    return null;
}
