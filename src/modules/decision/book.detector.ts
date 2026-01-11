// decision/book.detector.ts
export function isBookIntent(raw: string): boolean {
  const t = raw.trim().toLowerCase();

  // ✋ استثناءات: لو النص فيه تعديل/إلغاء لا تعتبره حجز
  const notBooking = ["عدل", "تعديل", "غيّر", "تغيير", "الغ", "إلغاء", "كنسل", "cancel", "modify"];
  if (notBooking.some(k => t.includes(k))) return false;

  // ✅ الحجز لازم يحتوي "احجز" أو "حجز"
  const bookingKws = [
    "بدي احجز",
    "بدّي احجز",
    "احجز",
    "احجزلي",
    "حجز",
    "book",
    "booking",
  ];

  return bookingKws.some(k => t.includes(k));
}
