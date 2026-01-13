// decision/modify.detector.ts

function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/[؟!]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isModifyIntent(raw: string): boolean {
  const t = normalizeArabic(raw);

  const kws = [
    "بدي اعدل موعدي",
    "بدي اعدل موعد",
    "بدي اغير موعد",
    "غيرلي الموعد",
    "بدي اغير وقت الموعد",
    "بدي اغير تاريخ الموعد",
    "بدي اقدم الموعد",
    "بدي اجل الموعد",
    "عدل الحجز",
    "فيني اغير موعدي",
    "حابب اغير الموعد",
    "الموعد مش مناسب بدي اغيره",
  ];

  return kws.some(k => t.includes(k));
}
