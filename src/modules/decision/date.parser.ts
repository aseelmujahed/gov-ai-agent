//date.parser.ts
export type ParsedDateResult = {
  date: string; // ISO yyyy-mm-dd
};

const ARABIC_NUMBER_WORDS: Record<string, number> = {
  "واحد": 1,
  "واحدة": 1,
  "اثنين": 2,
  "تنين": 2,
  "اثنتين": 2,
  "تنتين": 2,
  "ثلاثة": 3,
  "تلات": 3,
  "تلاتة": 3,
  "أربعة": 4,
  "اربعة": 4,
  "خمسة": 5,
  "ستة": 6,
  "سبعة": 7,
  "ثمانية": 8,
  "تمانية": 8,
  "تسعة": 9,
  "عشرة": 10,
  "عشره": 10,
  "احدعش": 11,
  "احدعشر": 11,
  "اثناعش": 12,
  "تنعش": 12,
  "اثناعشر": 12,
};

function toIsoDate(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseDateFromText(text: string): ParsedDateResult | null {
  // --------------------------------------------------
  // 1️⃣ محاولة استخراج أرقام مكتوبة بالكلمات (عشرة، واحد)
  // --------------------------------------------------
  const normalized = text
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim();

  const tokens = normalized.split(/\s+/);
  const foundNumbers: number[] = [];

  for (const token of tokens) {
    if (ARABIC_NUMBER_WORDS[token] !== undefined) {
      foundNumbers.push(ARABIC_NUMBER_WORDS[token]);
    }
  }

  if (foundNumbers.length >= 2) {
    const day = foundNumbers[0];
    const month = foundNumbers[1];

    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return buildDate(day, month);
    }
  }

  // --------------------------------------------------
  // ⭐ Case: digits + arabic word (11 واحد)
  // --------------------------------------------------
  const digitMatch = normalized.match(/\b(\d{1,2})\b/);

  if (digitMatch && foundNumbers.length === 1) {
    const day = Number(digitMatch[1]);
    const month = foundNumbers[0];

    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return buildDate(day, month);
    }
  }

  // --------------------------------------------------
  // 2️⃣ fallback: أرقام (3012 / 9-1 / 91 / 9 1 / 20/5)
  // --------------------------------------------------
  // First, try to match patterns with separators on original text
  const separatorMatch = text.match(/(\d{1,2})\s*[\/\-]\s*(\d{1,2})/);
  if (separatorMatch) {
    const first = Number(separatorMatch[1]);
    const second = Number(separatorMatch[2]);

    // Assume DD/MM format (common in Arabic)
    let day = first;
    let month = second;

    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return buildDate(day, month);
    }
  }

  const digitsOnly = text.replace(/[^\d]/g, "");

  let day: number | null = null;
  let month: number | null = null;

  if (digitsOnly.length === 4) {
    day = Number(digitsOnly.slice(0, 2));
    month = Number(digitsOnly.slice(2, 4));
  } else if (digitsOnly.length === 3) {
    day = Number(digitsOnly.slice(0, 1));
    month = Number(digitsOnly.slice(1, 3));
  } else if (digitsOnly.length === 2) {
    day = Number(digitsOnly[0]);
    month = Number(digitsOnly[1]);
  } else {
    return null;
  }

  if (day < 1 || day > 31 || month < 1 || month > 12) return null;

  return buildDate(day, month);
}

// --------------------------------------------------
// Helpers
// --------------------------------------------------

function buildDate(day: number, month: number): ParsedDateResult {
  const now = new Date();
  let year = now.getFullYear();

  const candidate = new Date(year, month - 1, day);
  if (candidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
    year += 1;
  }

  return { date: toIsoDate(year, month, day) };
}
