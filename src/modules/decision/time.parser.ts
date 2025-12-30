export type ParsedTimeResult = {
  dbTime: string;        // HH:mm → للتخزين
  displayTime: string;  // h:mm  → للمستخدم
};

const TIME_REGEX = /(\d{1,2})(?::(\d{2}))?/;

export function parseTimeFromText(text: string): ParsedTimeResult | null {
  const match = text.match(TIME_REGEX);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;

  // نخزن نسخة قبل التحويل للعرض
  const originalHour = hour;

  // منطق الفويس: 1–7 = مساء
  if (hour >= 1 && hour <= 7) {
    hour += 12;
  }

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  // صيغة التخزين (24h)
  const dbHour = String(hour).padStart(2, "0");
  const dbMinute = String(minute).padStart(2, "0");

  // صيغة العرض (12h – كما قالها المستخدم)
  const displayMinute = String(minute).padStart(2, "0");

  return {
    dbTime: `${dbHour}:${dbMinute}`,
    displayTime: `${originalHour}:${displayMinute}`,
  };
}
