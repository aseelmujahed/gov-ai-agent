// time.parser.ts
export type ParsedTimeResult = {
  dbTime: string;        // HH:mm (UTC)
  displayTime: string;  // h:mm
  period: "AM" | "PM";
};

const LOCAL_TO_UTC_OFFSET = 0;

const ARABIC_NUMBERS: Record<string, number> = {
  "وحدة": 1,
  "وحده": 1,
  "واحد": 1,
  "تنين": 2,
  "الثانيه": 2,
  "اثنين": 2,
  "تنتين": 2,
  "ثنتين": 2,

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

  "تلات": 3,
  "أربعة": 4,
  "الخامسة": 5,
  "السادسة": 6,
  "السابعة": 7,
  "الثامنة": 8,
  "التاسعة": 9,
  "العاشرة": 10,
  "حدعش": 11,
  "الحدعش": 11,
  "احدعش": 11,
  "الحدعشر": 11,
  "اثناعش": 12,
  "تنعش": 12,
  "الثانية عشرة": 12,
};

export function parseTimeFromText(text: string): ParsedTimeResult | null {

  // --------------------------------------------------
  // 1️⃣ HH:mm (2:30)
  // --------------------------------------------------
  const hhmm = text.match(/(\d{1,2})\s*:\s*(\d{2})/);
  if (hhmm) {
    return buildTime(Number(hhmm[1]), Number(hhmm[2]));
  }

  // --------------------------------------------------
  // 2️⃣ تنظيف النص
  // --------------------------------------------------
  const clean = text
    .replace(/[^\p{L}\p{N}\s\/]/gu, "")
    .trim();

  let hour: number | null = null;
  let minute = 0;

  // --------------------------------------------------
  // 3️⃣ استخراج الساعة (كلمة أو رقم)
  // --------------------------------------------------
  for (const word in ARABIC_NUMBERS) {
    if (clean.includes(word)) {
      hour = ARABIC_NUMBERS[word];
      break;
    }
  }

  if (!hour) {
    const num = clean.match(/\b(\d{1,2})\b/);
    if (num) hour = Number(num[1]);
  }

  if (!hour || hour < 1 || hour > 12) return null;

  // --------------------------------------------------
  // 4️⃣ دقائق: إلا (قبل)
  // --------------------------------------------------
  if (clean.includes("إلا") || clean.includes("الا")) {
    if (clean.includes("ربع")) minute = 60 - 15;
    else if (clean.includes("تلت")) minute = 60 - 20;
    else return null;

    hour -= 1;
    if (hour === 0) hour = 12;
  }

  // --------------------------------------------------
  // 5️⃣ دقائق: بعد
  // --------------------------------------------------
  else {
    if (clean.includes("ونص") || clean.includes("نص")) minute = 30;
    else if (clean.includes("ربع")) minute = 15;
    else if (clean.includes("1/4")) minute = 15;
    else if (clean.includes("تلت")) minute = 20;
    else if (clean.includes("1/3")) minute = 20;
    else if (clean.includes("1/2")) minute = 30;
  }
  return buildTime(hour, minute);
}

// Helpers

function buildTime(hour: number, minute: number): ParsedTimeResult | null {
  if (minute < 0 || minute > 59) return null;

  const period = decidePeriod(hour);
  if (!period) return null;

  let hour24 = to24Hour(hour, period);
  let utcHour = hour24 + LOCAL_TO_UTC_OFFSET;

  if (utcHour < 0) utcHour += 24;
  if (utcHour > 23) utcHour -= 24;

  return {
    dbTime: `${String(utcHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    displayTime: `${hour}:${String(minute).padStart(2, "0")}`,
    period,
  };
}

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