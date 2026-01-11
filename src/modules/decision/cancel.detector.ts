// decision/cancel.detector.ts
export function isCancelIntent(raw: string): boolean {
  const t = raw.trim().toLowerCase();
  const kws = ["بدي الغي", "بدي ألغي", "الغاء", "إلغاء", "الغِ", "كنسل", "cancel"];
  return kws.some(k => t.includes(k));
}
