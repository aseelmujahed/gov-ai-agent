// src/modules/decision/numberWord.parser.ts
function normalizeArabic(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)])
    .replace(/[؟?!.،,]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * يحاول يطلع رقم من:
 * - digits: "5", "٠٥"
 * - كلمات: "خمسة", "خمسه", "واحد", "اثنين", ...
 * - عبارات: "رقم خمسة", "الخامس", "الموعد الخامس"
 *
 * يرجّع number أو null
 */
export function parseArabicListNumber(raw: string): number | null {
  const t = normalizeArabic(raw);

  // 1) digits anywhere
  const m = t.match(/\b(\d{1,2})\b/);
  if (m) {
    const n = Number(m[1]);
    if (!Number.isNaN(n)) return n;
  }

  // 2) ordinal كلمات (الأول/الثاني/الثالث/الرابع/الخامس...)
  const ordMap: Record<string, number> = {
    "الاول": 1,
    "اول": 1,
    "الثاني": 2,
    "ثاني": 2,
    "الثالث": 3,
    "ثالث": 3,
    "الرابع": 4,
    "رابع": 4,
    "الخامس": 5,
    "خامس": 5,
    "السادس": 6,
    "سادس": 6,
    "السابع": 7,
    "سابع": 7,
    "الثامن": 8,
    "ثامن": 8,
    "التاسع": 9,
    "تاسع": 9,
    "العاشر": 10,
    "عاشر": 10,
  };

  for (const [k, v] of Object.entries(ordMap)) {
    if (t.includes(k)) return v;
  }

  // 3) cardinals كلمات (واحد/اثنين/ثلاثة/اربعة/خمسة...)
  const cardMap: Record<string, number> = {
    "واحد": 1,
    "1": 1,
    "اثنين": 2,
    "اتنين": 2,
    "اثنان": 2,
    "اتنان": 2,
    "اثنينن": 2, // احتياط
    "ثنين": 2,

    "ثلاثه": 3,
    "ثلاثة": 3,
    "تلاته": 3,
    "تلاتة": 3,

    "اربعه": 4,
    "اربعة": 4,
    "اربع": 4,
    "خمسه": 5,
    "خمسة": 5,

    "سته": 6,
    "ستة": 6,

    "سبعه": 7,
    "سبعة": 7,

    "ثمانيه": 8,
    "ثمانية": 8,
    "تمانيه": 8,
    "تمانية": 8,

    "تسعه": 9,
    "تسعة": 9,

    "عشره": 10,
    "عشرة": 10,
  };

  for (const [k, v] of Object.entries(cardMap)) {
    // كلمة كاملة أو ضمن عبارة "رقم خمسة"
    if (t === k || t.includes(` ${k}`) || t.includes(`${k} `) || t.includes(k)) {
      return v;
    }
  }

  return null;
}
