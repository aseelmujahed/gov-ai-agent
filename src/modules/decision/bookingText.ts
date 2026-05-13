import { formatDateForDisplay, formatDateForSpeech } from "../../utils/dateSpeechFormatter";

type DualText = {
  message: string;
  ttsMessage: string;
};

const BOOKING_DATE_EXAMPLE_DISPLAY = "20/5";
const BOOKING_DATE_EXAMPLE_SPOKEN = "عشرين خمسة";

export function buildBookingDatePrompt(serviceName: string): DualText {
  return {
    message: ` لحجز خدمة ${serviceName} خبرني التاريخ (مثال : ${BOOKING_DATE_EXAMPLE_DISPLAY} ) `,
    ttsMessage: ` لحجز خدمة ${serviceName} خبرني التاريخ (مثال : ${BOOKING_DATE_EXAMPLE_SPOKEN} ) `,
  };
}

export function buildBookingDateParseErrorPrompt(): DualText {
  return {
    message: `عُذراً، ما فهمت التاريخ. ممكن تحكيه أوضح؟ (مثال: ${BOOKING_DATE_EXAMPLE_DISPLAY} )`,
    ttsMessage: `عُذراً، ما فهمت التاريخ. ممكن تحكيه أوضح؟ (مثال: ${BOOKING_DATE_EXAMPLE_SPOKEN} )`,
  };
}

export function buildBookingDateSelectedPrompt(value: Date | string): DualText {
  return {
    message: `تمام، التاريخ ${formatDateForDisplay(value, { includeYear: true })}. أي ساعة مناسبة؟`,
    ttsMessage: `تمام، التاريخ ${formatDateForSpeech(value, { includeYear: true })}. أي ساعة مناسبة؟`,
  };
}

export function buildBookingConfirmationPrompt(
  serviceName: string,
  value: Date | string,
  timeText: string
): DualText {
  return {
    message: `الحجز لخدمة ${serviceName}. بتاريخ ${formatDateForDisplay(value, { includeYear: true })}، الساعة ${timeText}. هل أؤكد الحجز؟`,
    ttsMessage: `الحجز لخدمة ${serviceName}. بتاريخ ${formatDateForSpeech(value, { includeYear: true })}، الساعة ${timeText}. هل أؤكد الحجز؟`,
  };
}

export function buildCancelAppointmentConfirmationPrompt(
  serviceName: string,
  value: Date | string
): DualText {
  return {
    message: `هل انت متاكد من الغاء موعد:\n  "${serviceName}" بتاريخ ${formatDateForDisplay(value, { includeYear: true })}؟\nنعم أم لا`,
    ttsMessage: `هل انت متاكد من الغاء موعد:\n  "${serviceName}" بتاريخ ${formatDateForSpeech(value, { includeYear: true })}؟\nنعم أم لا`,
  };
}

export function buildModifyAppointmentSuccessPrompt(
  value: Date | string,
  timeText: string
): DualText {
  return {
    message: `تم تعديل الموعد بنجاح. الموعد الجديد بتاريخ ${formatDateForDisplay(value)} على الساعة ${timeText}.`,
    ttsMessage: `تم تعديل الموعد بنجاح. الموعد الجديد بتاريخ ${formatDateForSpeech(value)} على الساعة ${timeText}.`,
  };
}