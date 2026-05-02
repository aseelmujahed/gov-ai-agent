const THANKS_INTENT_CANDIDATES = [
  "شكرا",
  " شكرا الك",
  "شكراً",
  "تمام شكرا",
  "شكراً جزيلاً",
  "يسلمو",
  "يعطيك العافية",
  "ما قصرت",
  "مشكور",
  "thank you",
  "thanks",
];

function normalizeTerminalIntentText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[؟?!.،,:;]+/g, " ")
    .replace(/\s+/g, " ");
}

export function shouldForceTerminalIntentParse(text: string): boolean {
  const normalized = normalizeTerminalIntentText(text);

  if (!normalized) {
    return false;
  }

  return THANKS_INTENT_CANDIDATES.some((candidate) => normalized.includes(candidate));
}