import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

function inquiryKeyword(type: "PRICE" | "DOCUMENTS") {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}
const has = (t: string, arr: string[]) => arr.some((w) => t.includes(w));

function isBookingRequested(ctx: any) {
  return !!ctx.authToken || ctx.afterIdentity === "BOOK_APPOINTMENT";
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

  // ✅ ثبت الخدمة + نظف الستبس
  updateContext(senderId, {
    restoreCitizenshipStep: undefined,
    serviceId,
    serviceName,
    stage: "SERVICE",
  });

  // If the user asked about price/documents earlier, answer it first
  if (before.inquiryType) {
    console.log("Restore: user had inquiryType, delegating to service inquiry", { senderId, serviceId, serviceName, inquiryType: before.inquiryType });
    const inquiry = await handleServiceInquiry(senderId, inquiryKeyword(before.inquiryType));
    console.log("Restore: inquiry handler returned", { handled: inquiry.handled, response: inquiry.response });
    if (inquiry.handled) return inquiry.response;
  }

  // ✅ booking requested but not authenticated -> IDENTITY
  if (bookingRequested && !before.authToken) {
    const message = "لحجز موعد بدنا نتحقق من هويتك. إحكيلي رقم هويتك.";
    updateContext(senderId, {
      stage: "IDENTITY",
      afterIdentity: "BOOK_APPOINTMENT",
      bookingPrompt: undefined,
      inquiryMode: "NONE",
      inquiryType: undefined,
      lastBotMessage: message,
    });
    return { ok: true, stage: "IDENTITY", message };
  }

  // ✅ booking authenticated -> DATE مباشرة
  if (bookingRequested && before.authToken) {
    const preCheck = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      before.authToken
    );

    if (preCheck.exists) {
      const message =
        "تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.";
      updateContext(senderId, {
        stage: "SERVICE",
        bookingPrompt: undefined,
        inquiryMode: "NONE",
        inquiryType: undefined,
        lastBotMessage: message,
      });
      return { ok: true, stage: "SERVICE", message };
    }

    updateContext(senderId, {
      stage: "DATE",
      bookingPrompt: undefined,
      inquiryMode: "NONE",
      inquiryType: undefined,
    });

    const message = `تمام، بدنا نحجز موعد لخدمة "${serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`;
    updateContext(senderId, { lastBotMessage: message });
    return { ok: true, stage: "DATE", message };
  }

  // ✅ Inquiry mode (مش حجز)
  const afterSet = getContext(senderId);

  // إذا كان سأل من البداية -> جاوب فورًا
  if (afterSet.inquiryType) {
    const inquiry = await handleServiceInquiry(
      senderId,
      inquiryKeyword(afterSet.inquiryType)
    );
    if (inquiry.handled) return inquiry.response;
  }

  // غير هيك -> اسأل "سعر ولا مستندات"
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
  // ✅ خزّن inquiryType مرة واحدة (لو السؤال من البداية)
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  if (!context.restoreCitizenshipStep) return { handled: false };

  const n = text.trim();
  const isMinor = has(n, ["أقل من 16", "اقل من 16", "تحت 16", "مولود", "طفل", "قاصر"]);
  const isAdult = has(n, ["يحمل بطاقة", "بطاقة هوية", "هوية", "مواطن", "بالغ", "فوق 16"]);

  if (!isMinor && !isAdult) {
    const message =
      "إعادة المواطنة: لمولود أقل من 16 سنة ولا لمواطن يحمل بطاقة هوية؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
  }

  const serviceId = isMinor ? "RESTORE_CITIZENSHIP_MINOR" : "RESTORE_CITIZENSHIP_ADULT";
  const fallbackName = isMinor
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

