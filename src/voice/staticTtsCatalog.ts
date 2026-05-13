import path from "path";

export type StaticTtsAudioEntry = {
  key: string;
  text: string;
};

export const STATIC_TTS_AUDIO_ENTRIES = [
  {
    key: "GENERIC_ERROR_RETRY",
    text: "عذراً، حدث خطأ. يرجى المحاولة مرة أخرى.",
  },
  {
    key: "REQUEST_PROCESSING_ERROR",
    text: "عذراً، حدث خطأ في معالجة الطلب. يرجى المحاولة مرة أخرى.",
  },
  {
    key: "UNRECOGNIZED_REQUEST",
    text: "عذراً، ما فهمت الطلب. ممكن تحكي معي بطريقة ثانية؟",
  },
  {
    key: "UNSUPPORTED_INQUIRY_TYPE",
    text: "عذراً، نوع الاستفسار غير مدعوم.",
  },
  {
    key: "SERVICE_NAME_RETRY",
    text: "ما قدرت أحدد الخدمة. ممكن تحكيلي اسمها بطريقة ثانية؟",
  },
  {
    key: "SERVICE_NAME_RETRY_CLEARER",
    text: "ما قدرت أحدد الخدمة. ممكن تحكيلي اسمها بطريقة أوضح؟",
  },
  {
    key: "SERVICE_SELECTION_RETRY",
    text: "عذراً، ما فهمت الخدمة المطلوبة. ممكن توضح أكثر؟",
  },
  {
    key: "MODIFY_SCOPE_RETRY",
    text: "عُذراً، ما فهمت. بدك تغير التاريخ، الوقت، ولا الاتنين؟",
  },
  {
    key: "BOOKING_CONFIRM_RETRY",
    text: "عذراً، ما فهمت. بدك أؤكد الحجز ولا لا؟",
  },
  {
    key: "DATE_PARSE_RETRY",
    text: "عُذراً، ما فهمت التاريخ. ممكن تحكيه أوضح؟ (مثال: عشرين خمسة )",
  },
  {
    key: "TIME_PARSE_RETRY",
    text: "عُذراً، ما فهمت الساعة. ممكن تحكيها بشكل أوضح؟ (مثال: 10 ونص)",
  },
  {
    key: "BOOKING_SUCCESS",
    text: "تم الحجز بنجاح!",
  },
  {
    key: "BOOKING_SUCCESS_VERBOSE",
    text: "تمام تم حجز الموعد بنجاح.",
  },
  {
    key: "CANCEL_SUCCESS",
    text: "تم إلغاء الموعد بنجاح.",
  },
  {
    key: "FOLLOW_UP_INQUIRY_PROMPT",
    text: "تمام، إذا عندك أي استفسار ثاني خبرني.",
  },
  {
    key: "PASSPORT_IS_VALID_PROMPT",
    text: "هل جواز السفر ساري المفعول حالياً؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_HAS_PREVIOUS_PROMPT",
    text: "قبل ما نكمل، هل كان عندك جواز سفر من قبل؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_FIRST_TIME_AGE_PROMPT",
    text: "تمام. عمرك فوق 18 سنة؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_REASON_PROMPT",
    text: "ما السبب؟ الجواز مفقود، تالف، منتهي، أو تجديد؟",
  },
  {
    key: "PASSPORT_RENEWAL_AGE_PROMPT",
    text: "تمام. عمرك تحت 18 سنة؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_VALIDITY_PERIOD_PROMPT",
    text: "هل جواز السفر ساري المفعول لأكثر من 6 أشهر؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_FIRST_TIME_AGE_RETRY",
    text: "عمرك فوق 18 سنة؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_IS_VALID_RETRY",
    text: "هل جواز السفر ساري؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_RENEWAL_AGE_RETRY",
    text: "عمرك تحت 18 سنة؟ نعم أو لا.",
  },
  {
    key: "PASSPORT_VALIDITY_PERIOD_RETRY",
    text: "هل جواز السفر ساري لأكثر من 6 أشهر؟ نعم أو لا.",
  },
  {
    key: "IDENTITY_CHANGE_REASON_PROMPT",
    text: "تمام. تغيير الهوية ممكن يكون لسببين: تالفة أو تعديل بيانات. ما السبب؟",
  },
  {
    key: "IDENTITY_RENEW_REASON_PROMPT",
    text: "شو السبب؟ الهوية مفقودة، تالفة، أو بدك تعدّل بيانات؟",
  },
  {
    key: "IDENTITY_HAS_PREVIOUS_RETRY",
    text: "بس للتأكيد، هل كان عندك هوية من قبل؟ نعم أو لا.",
  },
  {
    key: "IDENTITY_REASON_CONFIRM_PROMPT",
    text: "تمام، ما السبب؟ هل الهوية مفقودة، تالفة، أو بدك تعديل بيانات؟",
  },
  {
    key: "IDENTITY_REASON_CONFIRM_RETRY",
    text: "بس للتأكيد، ما السبب؟ هل الهوية مفقودة، تالفة، أو بدك تعديل بيانات؟",
  },
  {
    key: "IDENTITY_HAS_PREVIOUS_PROMPT",
    text: "تمام، قبل ما نكمل: هل كان عندك هوية من قبل؟ نعم أو لا.",
  },
] as const satisfies readonly StaticTtsAudioEntry[];

const STATIC_TTS_OUTPUT_SEGMENTS = ["audio", "static"] as const;

const STATIC_TTS_ENTRY_BY_TEXT = new Map<string, StaticTtsAudioEntry>(
  STATIC_TTS_AUDIO_ENTRIES.map((entry) => [normalizeTtsText(entry.text), entry]),
);

export function normalizeTtsText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function findStaticTtsAudioEntry(text: string): StaticTtsAudioEntry | null {
  return STATIC_TTS_ENTRY_BY_TEXT.get(normalizeTtsText(text)) ?? null;
}

export function resolveStaticTtsOutputDir(baseDir: string = process.cwd()): string {
  return path.resolve(baseDir, ...STATIC_TTS_OUTPUT_SEGMENTS);
}

export function resolveStaticTtsAudioPath(
  entryOrKey: StaticTtsAudioEntry | string,
  baseDir: string = process.cwd(),
): string {
  const key = typeof entryOrKey === "string" ? entryOrKey : entryOrKey.key;
  return path.resolve(resolveStaticTtsOutputDir(baseDir), `${key}.mp3`);
}