export type ParsedTimeResult = {
  time: string; // HH:mm
};

const TIME_REGEX = /(\d{1,2})(?::(\d{2}))?/;

export function parseTimeFromText(text: string): ParsedTimeResult | null {
  const match = text.match(TIME_REGEX);
  if (!match) return null;

  let hour = Number(match[1]);
  let minute = match[2] ? Number(match[2]) : 0;

  // منطق الفويس: 1–7 = مساء
  if (hour >= 1 && hour <= 7) {
    hour += 12;
  }

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");

  return { time: `${hh}:${mm}` };
}
