// time.parser.test.ts
// =====================================
// Time Parser + Tests (Single File)
// =====================================

/* =========================
   Types
========================= */
type ParsedTimeResult = {
  dbTime: string;        // HH:mm (UTC)
  displayTime: string;  // h:mm
  period: "AM" | "PM";
};

/* =========================
   Config
========================= */
const LOCAL_TO_UTC_OFFSET = -2;

/* =========================
   Arabic Numbers
========================= */
const ARABIC_NUMBERS: Record<string, number> = {
  "وحدة": 1,
  "واحد": 1,
  "تنين": 2,
  "اثنين": 2,
  "تنتين": 2,
  "ثلاثة": 3,
  "تلاتة": 3,
  "أربعة": 4,
  "اربعة": 4,
  "خمسة": 5,
  "ستة": 6,
  "سبعة": 7,
  "ثمانية": 8,
  "تسعة": 9,
  "عشرة": 10,
  "عشره": 10,
  "حدعش": 11,
  "احدعش": 11,
  "اثناعش": 12,
};

/* =========================
   Main Parser
========================= */
export function parseTimeFromText(text: string): ParsedTimeResult | null {
  // 1️⃣ HH:mm format
  const hhmm = text.match(/(\d{1,2})\s*:\s*(\d{2})/);
  if (hhmm) {
    return buildTime(Number(hhmm[1]), Number(hhmm[2]));
  }

  // 2️⃣ Clean text
  const clean = text.replace(/[^\p{L}\p{N}\s\/]/gu, "").trim();

  let hour: number | null = null;
  let minute = 0;

  // 3️⃣ Hour (Arabic word)
  for (const word in ARABIC_NUMBERS) {
    if (clean.includes(word)) {
      hour = ARABIC_NUMBERS[word];
      break;
    }
  }

  // 3️⃣ Hour (number)
  if (!hour) {
    const num = clean.match(/\b(\d{1,2})\b/);
    if (num) hour = Number(num[1]);
  }

  if (!hour || hour < 1 || hour > 12) return null;

  // 4️⃣ Before (إلا)
  if (clean.includes("إلا") || clean.includes("الا")) {
    if (clean.includes("ربع")) minute = 45;
    else if (clean.includes("تلت")) minute = 40;
    else return null;

    hour -= 1;
    if (hour === 0) hour = 12;
  }
  // 5️⃣ After
  else {
    if (clean.includes("ونص") || clean.includes("نص") || clean.includes("1/2")) minute = 30;
    else if (clean.includes("ربع") || clean.includes("1/4")) minute = 15;
    else if (clean.includes("تلت") || clean.includes("1/3")) minute = 20;
  }

  return buildTime(hour, minute);
}

/* =========================
   Helpers
========================= */
function buildTime(hour: number, minute: number): ParsedTimeResult | null {
  if (minute < 0 || minute > 59) return null;

  const period = decidePeriod(hour);
  if (!period) return null;

  const hour24 = to24Hour(hour, period);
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

/* =========================
   Tests (Jest)
========================= */
describe("parseTimeFromText", () => {

  test("HH:mm format", () => {
    const r = parseTimeFromText("2:30");
    expect(r?.displayTime).toBe("2:30");
    expect(r?.period).toBe("PM");
    expect(r?.dbTime).toBe("12:30");
  });

  test("Arabic hour only", () => {
    const r = parseTimeFromText("تنتين");
    expect(r?.displayTime).toBe("2:00");
    expect(r?.period).toBe("PM");
  });

  test("Half hour (ونص)", () => {
    const r = parseTimeFromText("تنتين ونص");
    expect(r?.displayTime).toBe("2:30");
  });

  test("Quarter hour", () => {
    const r = parseTimeFromText("اربعة وربع");
    expect(r?.displayTime).toBe("4:15");
  });

  test("Before (إلا ربع)", () => {
    const r = parseTimeFromText("3 إلا ربع");
    expect(r?.displayTime).toBe("2:45");
  });

  test("Before (إلا تلت)", () => {
    const r = parseTimeFromText("5 الا تلت");
    expect(r?.displayTime).toBe("4:40");
  });

  test("Invalid hour returns null", () => {
    expect(parseTimeFromText("15")).toBeNull();
  });

  test("Nonsense text returns null", () => {
    expect(parseTimeFromText("بكرة")).toBeNull();
  });

  test("Assumed PM for 7", () => {
    const r = parseTimeFromText("7");
    expect(r?.period).toBe("PM");
  });

  test("8 is AM", () => {
  const r = parseTimeFromText("8");
  expect(r?.period).toBe("AM");
});

test("11 is AM", () => {
  const r = parseTimeFromText("11");
  expect(r?.period).toBe("AM");
});

test("12 is PM", () => {
  const r = parseTimeFromText("12");
  expect(r?.period).toBe("PM");
});

test("2 is PM", () => {
  const r = parseTimeFromText("2");
  expect(r?.period).toBe("PM");
});

test("7 is PM", () => {
  const r = parseTimeFromText("7");
  expect(r?.period).toBe("PM");
});



});
