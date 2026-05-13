export type ConfirmResult = "YES" | "NO" | "MODIFY" | "MODIFY_DATE" | "MODIFY_TIME" | "MODIFY_BOTH" | null;

export function parseConfirmation(text: string): ConfirmResult {
  const normalized = text.trim().toLowerCase();

  // ✅ Check for SPECIFIC modification intent FIRST
  // If user says "بدي أغير التاريخ", don't ask clarification - they already told us!

  // Check for "both" modification
  if (
    (normalized.includes("أغير") || normalized.includes("اغير") || normalized.includes("أعدل") || normalized.includes("اعدل") || normalized.includes("تغيير") || normalized.includes("تعديل")) &&
    (normalized.includes("الاثنين") || normalized.includes("الاتنين") || normalized.includes("كلهم") || normalized.includes("كل شي") || normalized.includes("الجهتين")||normalized.includes("جهتين")
  ||normalized.includes("كلاهما")|| normalized.includes("التنين") || normalized.includes("اثنين"))
  ) {
    return "MODIFY_BOTH";
  }

  // Check for date-specific modification
  if (
    (normalized.includes("أغير") || normalized.includes("اغير") || normalized.includes("أعدل") || normalized.includes("اعدل") || normalized.includes("تغيير") || normalized.includes("تعديل")) &&
    (normalized.includes("التاريخ") || normalized.includes("تاريخ") || normalized.includes("اليوم") || normalized.includes("يوم"))
  ) {
    return "MODIFY_DATE";
  }

  // Check for time-specific modification
  if (
    (normalized.includes("أغير") || normalized.includes("اغير") || normalized.includes("أعدل") || normalized.includes("اعدل") || normalized.includes("تغيير") || normalized.includes("تعديل")) &&
    (normalized.includes("الوقت") || normalized.includes("وقت") || normalized.includes("الساعة") || normalized.includes("ساعة"))
  ) {
    return "MODIFY_TIME";
  }

  // Generic modification request (no specific target mentioned)
  if (
    normalized.includes("أغير") ||
    normalized.includes("اغير") ||
    normalized.includes("أعدل") ||
    normalized.includes("اعدل") ||
    normalized.includes("تغيير") ||
    normalized.includes("تعديل") ||
    normalized.includes("موعد ثاني") ||
    normalized.includes("موعد تاني") ||
    normalized.includes("مش مناسب") ||
    normalized.includes("ما بناسب") ||
    normalized.includes("change") ||
    normalized.includes("modify")
  ) {
    return "MODIFY";
  }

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

export type ModificationTarget = "DATE" | "TIME" | "BOTH" | null;

export function parseModificationTarget(text: string): ModificationTarget {
  const normalized = text.trim().toLowerCase();

  // Check for "both" first
  if (
    normalized.includes("الاثنين") ||
    normalized.includes("الاتنين") ||
    normalized.includes("كلهم") ||
    normalized.includes("كلاهما") ||
    normalized.includes("كل شي") ||
    normalized.includes("كل اشي") ||
    normalized.includes("both")
  ) {
    return "BOTH";
  }

  // Check for date only
  if (
    normalized.includes("التاريخ") ||
    normalized.includes("تاريخ") ||
    normalized.includes("اليوم") ||
    normalized.includes("يوم") ||
    normalized.includes("date")
  ) {
    return "DATE";
  }

  // Check for time only
  if (
    normalized.includes("الوقت") ||
    normalized.includes("وقت") ||
    normalized.includes("الساعة") ||
    normalized.includes("ساعة") ||
    normalized.includes("time")
  ) {
    return "TIME";
  }

  return null;
}

