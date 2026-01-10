export type ConfirmResult = "YES" | "NO" | null;

export function parseConfirmation(text: string): ConfirmResult {
  const normalized = text.trim().toLowerCase();

  if (
    normalized.includes("نعم") ||
    normalized.includes("اه") ||
    normalized.includes("أه") ||
    normalized.includes("تمام") ||
    normalized.includes("مزبوط") ||
    normalized.includes("صح") ||
    // English
    normalized === "yes" ||
    normalized === "y" ||
    normalized.includes("yes") ||
    normalized.includes("ok") ||
    normalized.includes("sure") ||
    normalized.includes("yeah")
  ) {
    return "YES";
  }

  if (
    normalized.includes("لا") ||
    normalized.includes("لأ") ||
    normalized.includes("مش") ||
    normalized.includes("غلط") ||
    normalized.includes("غير") ||
    // English
    normalized === "no" ||
    normalized === "n" ||
    normalized.includes("no") ||
    normalized.includes("nah") ||
    normalized.includes("nope")
  ) {
    return "NO";
  }

  return null;
}
