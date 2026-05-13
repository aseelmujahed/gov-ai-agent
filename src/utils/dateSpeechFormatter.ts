type DateSpeechFormatterOptions = {
  includeYear?: boolean;
};

type DateParts = {
  year: number;
  month: number;
  day: number;
};

const ONES: Record<number, string> = {
  0: "صفر",
  1: "واحد",
  2: "اثنين",
  3: "ثلاثة",
  4: "أربعة",
  5: "خمسة",
  6: "ستة",
  7: "سبعة",
  8: "ثمانية",
  9: "تسعة",
};

const TEENS: Record<number, string> = {
  10: "عشرة",
  11: "حدعش",
  12: "طناعش",
  13: "ثلاثطعش",
  14: "أربعطعش",
  15: "خمسطعاش",
  16: "ستطعش",
  17: "سبعطعش",
  18: "ثمنطعش",
  19: "تسطعش",
};

const TENS: Record<number, string> = {
  20: "عشرين",
  30: "ثلاثين",
  40: "أربعين",
  50: "خمسين",
  60: "ستين",
  70: "سبعين",
  80: "ثمانين",
  90: "تسعين",
};

const HUNDREDS: Record<number, string> = {
  100: "مية",
  200: "ميتين",
  300: "ثلاثمية",
  400: "أربعمية",
  500: "خمسمية",
  600: "ستمية",
  700: "سبعمية",
  800: "ثمنمية",
  900: "تسعمية",
};

export function formatDateForSpeech(
  value: Date | string,
  options: DateSpeechFormatterOptions = {}
): string {
  const { day, month, year } = getDateParts(value);
  const dayText = numberToArabicSpeech(day);
  const monthText = numberToArabicSpeech(month);

  if (options.includeYear) {
    return `${dayText} ${monthText} ${numberToArabicSpeech(year)}`;
  }

  return `${dayText} ${monthText}`;
}

export function formatDateForDisplay(
  value: Date | string,
  options: DateSpeechFormatterOptions = {}
): string {
  const { day, month, year } = getDateParts(value);
  if (options.includeYear) {
    return `${day}/${month}/${year}`;
  }
  return `${day}/${month}`;
}

export function numberToArabicSpeech(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value >= 1_000_000) {
    throw new Error(`Unsupported number for Arabic speech formatting: ${value}`);
  }

  if (value < 10) {
    return ONES[value];
  }

  if (value < 20) {
    return TEENS[value];
  }

  if (value < 100) {
    const remainder = value % 10;
    const tensValue = value - remainder;

    if (remainder === 0) {
      return TENS[tensValue];
    }

    return `${ONES[remainder]} و${TENS[tensValue]}`;
  }

  if (value < 1000) {
    const remainder = value % 100;
    const hundredsValue = value - remainder;

    if (remainder === 0) {
      return HUNDREDS[hundredsValue];
    }

    return `${HUNDREDS[hundredsValue]} و${numberToArabicSpeech(remainder)}`;
  }

  const remainder = value % 1000;
  const thousandsValue = Math.floor(value / 1000);
  const thousandsText = formatThousands(thousandsValue);

  if (remainder === 0) {
    return thousandsText;
  }

  return `${thousandsText} و${numberToArabicSpeech(remainder)}`;
}

function formatThousands(value: number): string {
  if (value === 1) {
    return "ألف";
  }

  if (value === 2) {
    return "ألفين";
  }

  if (value >= 3 && value <= 10) {
    return `${numberToArabicSpeech(value)} آلاف`;
  }

  return `${numberToArabicSpeech(value)} ألف`;
}

function getDateParts(value: Date | string): DateParts {
  if (value instanceof Date) {
    return {
      year: value.getFullYear(),
      month: value.getMonth() + 1,
      day: value.getDate(),
    };
  }

  const dateOnlyMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    return {
      year: Number(dateOnlyMatch[1]),
      month: Number(dateOnlyMatch[2]),
      day: Number(dateOnlyMatch[3]),
    };
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date for speech formatting: ${value}`);
  }

  // API timestamps are ISO UTC strings, so read UTC parts to keep speech stable across hosts.
  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
  };
}