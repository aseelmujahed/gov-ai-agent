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

async function finalizeMaritalService(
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
    maritalStep: undefined,
    serviceId,
    serviceName,
    stage: "SERVICE",
  });

  // If the user had an inquiryType (price/documents), answer it first
  if (before.inquiryType) {
    console.log("Marital: user had inquiryType, delegating to service inquiry", { senderId, serviceId, serviceName, inquiryType: before.inquiryType });
    const inquiry = await handleServiceInquiry(senderId, inquiryKeyword(before.inquiryType));
    console.log("Marital: inquiry handler returned", { handled: inquiry.handled, response: inquiry.response });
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

export async function handleMaritalStatusFlow(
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

  if (!context.maritalStep) return { handled: false };

  const n = text.trim();

  // =========================
  // TYPE: زواج/أرمل
  // =========================
  if (context.maritalStep === "TYPE") {
    const isWidow = has(n, ["أرمل", "ارمل", "أرملة", "ارملة", "ترمل", "ترمّل"]);
    const isMarriage = has(n, ["زواج", "متزوج", "عقد", "تزويج"]);

    if (!isWidow && !isMarriage) {
      const message = "تغيير حالة اجتماعية: بدك (زواج) ولا (أرمل)؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    // أرمل -> finalize مباشرة
    if (isWidow) {
      const response = await finalizeMaritalService(
        senderId,
        SERVICE_API_BASE_URL,
        "MARITAL_STATUS_WIDOW",
        "تغيير حالة اجتماعية (أرمل)"
      );
      return { handled: true, response };
    }

    // زواج -> اسأل نوع الزواج
    updateContext(senderId, { maritalStep: "MARRIAGE_KIND" });
    const message = "تمام. للزواج: الطرفين مواطنين ولا أحدهما مواطن؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // =========================
  // MARRIAGE_KIND
  // =========================
  if (context.maritalStep === "MARRIAGE_KIND") {
    const citizens = has(n, ["مواطنين", "طرفين مواطنين", "كلاهما مواطن", "اثنينهم مواطنين"]);
    const mixed = has(n, ["أحدهما مواطن", "احدهما مواطن", "واحد مواطن", "مختلط", "غير مواطن"]);

    if (!citizens && !mixed) {
      const message = "للتأكيد: الطرفين مواطنين ولا أحدهما مواطن؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    const serviceId = citizens ? "MARITAL_STATUS_CITIZENS" : "MARITAL_STATUS_MIXED";
    const fallbackName = citizens
      ? "تغيير حالة اجتماعية (زواج) لمواطنين"
      : "تغيير حالة اجتماعية (زواج) أحدهما مواطن";

    const response = await finalizeMaritalService(
      senderId,
      SERVICE_API_BASE_URL,
      serviceId,
      fallbackName
    );

    return { handled: true, response };
  }

  return { handled: false };
}