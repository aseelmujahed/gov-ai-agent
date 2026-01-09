// time.parser.ts
export type ParsedTimeResult = {
  dbTime: string;        // HH:mm (UTC)
  displayTime: string;  // h:mm (Local)
  period: "AM" | "PM";  // لتجنّب اجتهاد TTS
};

const LOCAL_TO_UTC_OFFSET = -2;

const ARABIC_NUMBERS: Record<string, number> = {
  "وحدة": 1,
  "واحد": 1,
  "تنين": 2,
  "اثنين": 2,
  "تنتين": 2,
  "ثلاثة": 3,
  "أربعة": 4,
  "خمسة": 5,
  "ستة": 6,
  "سبعة": 7,
  "ثمانية": 8,
  "تسعة": 9,
  "عشرة": 10,
  "عشره": 10,
};

export function parseTimeFromText(text: string): ParsedTimeResult | null {

  // --------------------------------------------------
  // 1️⃣ HH:mm (مثل 2:30)
  // --------------------------------------------------
  const hhmm = text.match(/(\d{1,2})\s*:\s*(\d{2})/);
  if (hhmm) {
    let hour = Number(hhmm[1]);
    const minute = Number(hhmm[2]);

    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;

    const originalHour = hour;

    const period = decidePeriod(originalHour);
    if (!period) return null;

    let hour24 = to24Hour(originalHour, period);

    let utcHour = hour24 + LOCAL_TO_UTC_OFFSET;
    if (utcHour < 0) utcHour += 24;
    if (utcHour > 23) utcHour -= 24;

    return {
      dbTime: `${String(utcHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      displayTime: `${originalHour}:${String(minute).padStart(2, "0")}`,
      period,
    };
  }

  // --------------------------------------------------
  // 2️⃣ تنظيف النص (يدعم العربي)
  // --------------------------------------------------
  const clean = text
    .replace(/[^\p{L}\p{N}\s\/]/gu, "")
    .trim();

  let hour: number | null = null;
  let minute = 0;

  // --------------------------------------------------
  // 3️⃣ رقم + 1/2
  // --------------------------------------------------
  const halfMatch = clean.match(/(\d{1,2})\s*1\/2/);
  if (halfMatch) {
    hour = Number(halfMatch[1]);
    minute = 30;
  }

  // --------------------------------------------------
  // 4️⃣ رقم + ونص
  // --------------------------------------------------
  if (!hour) {
    const withHalfWord = clean.match(/(\d{1,2}).*(ونص|نص)/);
    if (withHalfWord) {
      hour = Number(withHalfWord[1]);
      minute = 30;
    }
  }

  // --------------------------------------------------
  // 5️⃣ كلمة عربية
  // --------------------------------------------------
  if (!hour) {
    for (const word in ARABIC_NUMBERS) {
      if (clean.includes(word)) {
        hour = ARABIC_NUMBERS[word];
        if (clean.includes("ونص") || clean.includes("نص")) minute = 30;
        break;
      }
    }
  }

  // --------------------------------------------------
  // 6️⃣ رقم فقط
  // --------------------------------------------------
  if (!hour) {
    const numOnly = clean.match(/(\d{1,2})/);
    if (numOnly) hour = Number(numOnly[1]);
  }

  if (!hour || hour < 1 || hour > 12) return null;

  const originalHour = hour;

  const period = decidePeriod(originalHour);
  if (!period) return null;

  let hour24 = to24Hour(originalHour, period);

  let utcHour = hour24 + LOCAL_TO_UTC_OFFSET;
  if (utcHour < 0) utcHour += 24;
  if (utcHour > 23) utcHour -= 24;

  return {
    dbTime: `${String(utcHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    displayTime: `${originalHour}:${String(minute).padStart(2, "0")}`,
    period,
  };
}

// --------------------------------------------------
// Helpers
// --------------------------------------------------

function decidePeriod(hour: number): "AM" | "PM" | null {
  if (hour >= 8 && hour <= 11) return "AM";
  if (hour === 12) return "PM";
  if (hour >= 1 && hour <= 7) return "PM";
  return null;
}

function to24Hour(hour: number, period: "AM" | "PM"): number {
  if (period === "PM" && hour < 12) return hour + 12;
  if (period === "AM" && hour === 12) return 0;
  return hour;
}