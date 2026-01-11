// decision/modify.detector.ts
export function isModifyIntent(raw: string): boolean {
  const t = raw.trim().toLowerCase();
  const kws = ["بدي اعدل", "بدي أعدل", "عدل", "تعديل", "غير موعد", "تغيير موعد", "modify", "reschedule"];
  return kws.some(k => t.includes(k));
}
