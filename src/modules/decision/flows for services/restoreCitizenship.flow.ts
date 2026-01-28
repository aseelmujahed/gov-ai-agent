import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

type InquiryType = "PRICE" | "DOCUMENTS";

function inquiryKeyword(type: InquiryType) {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}

const hasAny = (t: string, arr: string[]) => arr.some((w) => t.includes(w));

function normalizeArabic(text: string): string {
  return (text ?? "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)])
    .replace(/[؟?!.،,]/g, "")
    .replace(/\s+/g, " ");
}

function isBookingRequested(ctx: any) {
  // booking is "requested" if the user is already authenticated OR came from the booking intent
  return !!ctx.authToken || ctx.afterIdentity === "BOOK_APPOINTMENT";
}

function isRestoreIntent(normalized: string): boolean {
  // Keep "جنسية" but be careful: you can tighten later if it collides with other intents
  const keywords = [
    "اعاده المواطنه",
    "اعادة المواطنه",
    "استرجاع المواطنه",
    "استعاده المواطنه",
    "اعاده الجنسيه",
    "اعادة الجنسيه",
    "استرجاع الجنسيه",
    "استعادة الجنسية",
    "restore citizenship",
    "citizenship",
    "مواطنة",
    "مواطنه",
    "جنسية",
    "جنسيه",
    "تجنيس",
  ];
  return keywords.some((k) => normalized.includes(normalizeArabic(k)));
}

function detectRestoreType(normalized: string): "MINOR" | "ADULT" | null {
  const isMinor = hasAny(normalized, [
    "اقل من 16",
    "أقل من 16",
    "تحت 16",
    "طفل",
    "قاصر",
    "مولود",
    "مواليد",
  ]);

  const isAdult = hasAny(normalized, [
    "يحمل بطاقة",
    "يحمل بطاقه",
    "بطاقة هوية",
    "بطاقه هويه",
    "رقم وطني",
    "بالغ",
    "فوق 16",
    "اكثر من 16",
    "أكثر من 16",
  ]);

  if (isMinor && !isAdult) return "MINOR";
  if (isAdult && !isMinor) return "ADULT";

  // إذا الاثنين موجودين (نادر) → بالغ
  if (isMinor && isAdult) return "ADULT";

  return null;
}

async function finalizeRestoreService(
  senderId: string,
  SERVICE_API_BASE_URL: string,
  serviceId: string,
  fallbackName: string
) {
  const before = getContext(senderId);
  const bookingRequested = isBookingRequested(before);

  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
  const serviceName = serviceRes?.service?.canonicalName ?? fallbackName;

  // Lock restore so other flows don't steal it
  updateContext(senderId, {
    restoreCitizenshipPending: false,
    restoreCitizenshipResolved: true,
    serviceId,
    serviceName,
    stage: "SERVICE",
  });

  // If user asked about price/documents earlier, answer it first
  if (before.inquiryType) {
    const inquiry = await handleServiceInquiry(senderId, inquiryKeyword(before.inquiryType));
    if (inquiry.handled) return inquiry.response;
  }

  // Booking requested but not authenticated -> go to IDENTITY
  if (bookingRequested && !before.authToken) {
    const message = "لحجز موعد بدنا نتحقق من هويتك. إحكيلي رقم هويتك.";
    updateContext(senderId, {
      stage: "IDENTITY",
      afterIdentity: "BOOK_APPOINTMENT",
      inquiryMode: "NONE",
      inquiryType: undefined,
      bookingPrompt: undefined,
      lastBotMessage: message,
    });
    return { ok: true, stage: "IDENTITY", message };
  }

  // Booking authenticated -> DATE directly (after duplicate check)
  if (bookingRequested && before.authToken) {
    const preCheck = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      before.authToken
    );

    if (preCheck.exists) {
      const message = `تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.`;
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        restoreCitizenshipResolved: false,
        restoreCitizenshipPending: false,
        inquiryMode: "NONE",
        inquiryType: undefined,
        bookingPrompt: undefined,
        lastBotMessage: message,
      });
      return { ok: true, stage: "SERVICE", message };
    }

    updateContext(senderId, {
      stage: "DATE",
      inquiryMode: "NONE",
      inquiryType: undefined,
      bookingPrompt: undefined,
    });

    const message = `تمام، بدنا نحجز موعد لخدمة "${serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`;
    updateContext(senderId, { lastBotMessage: message });
    return { ok: true, stage: "DATE", message };
  }

  // Inquiry-only mode (not booking)
  const afterSet = getContext(senderId);

  if (afterSet.inquiryType) {
    const inquiry = await handleServiceInquiry(senderId, inquiryKeyword(afterSet.inquiryType));
    if (inquiry.handled) return inquiry.response;
  }

  updateContext(senderId, {
    inquiryMode: afterSet.inquiryType ? "NONE" : "WAITING_FOR_TYPE",
  });

  const message = `تمام. خدمة ${serviceName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
  updateContext(senderId, { lastBotMessage: message, inquiryMode: "WAITING_FOR_TYPE" });
  return { ok: true, stage: "SERVICE", message };
}

export async function handleRestoreCitizenshipFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<{ handled: boolean; response?: any }> {
  // Do not interfere with date/time/confirm stages
  if (["DATE", "TIME", "CONFIRM"].includes(context.stage)) return { handled: false };

  const normalized = normalizeArabic(text);

  // Save inquiry type once (if exists)
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  const restoreIntent = isRestoreIntent(normalized);

  // If user is already in the restore pending state, accept type-only answers like "بالغ" / "مولود"
  const pending = !!context.restoreCitizenshipPending;

  // If neither intent nor pending, don't handle
  if (!restoreIntent && !pending) return { handled: false };

  // If already resolved, don't re-enter (prevents loops)
  if (context.restoreCitizenshipResolved) return { handled: false };

  const restoreType = detectRestoreType(normalized);

  // If type missing -> ask clarification (ONE question)
  if (!restoreType) {
    const message =
      "إعادة المواطنة:\nلمولود أقل من 16 سنة؟\nولا لمواطن يحمل بطاقة هوية؟";

    updateContext(senderId, {
      restoreCitizenshipPending: true,
      restoreCitizenshipResolved: false,
      lastBotMessage: message,
    });

    return {
      handled: true,
      response: { ok: true, sessionId: senderId, stage: "SERVICE", message },
    };
  }

  const serviceId =
    restoreType === "MINOR"
      ? "RESTORE_CITIZENSHIP_MINOR"
      : "RESTORE_CITIZENSHIP_ADULT";

  const fallbackName =
    restoreType === "MINOR"
      ? "إعادة المواطنة لمولود أقل من 16 سنة"
      : "إعادة المواطنة لمواطن يحمل بطاقة هوية";

  const response = await finalizeRestoreService(
    senderId,
    SERVICE_API_BASE_URL,
    serviceId,
    fallbackName
  );

  return { handled: true, response };
}