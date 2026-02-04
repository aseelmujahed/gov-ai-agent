import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

type InquiryType = "PRICE" | "DOCUMENTS";

function normalizeArabic(text: string) {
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

function includesAnyNormalized(text: string, words: string[]) {
  const t = normalizeArabic(text);
  return words.some((w) => t.includes(normalizeArabic(w)));
}

function inquiryKeyword(type: InquiryType) {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}

function isBookingRequested(ctx: any) {
  return ctx.afterIdentity === "BOOK_APPOINTMENT" || ctx.bookingPrompt === "WAITING_CONFIRM";
}

async function finalizeBirthService(
  senderId: string,
  SERVICE_API_BASE_URL: string,
  serviceId: string,
  fallbackName: string
) {
  const ctxBefore = getContext(senderId);
  const bookingRequested = isBookingRequested(ctxBefore);

  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
  const serviceName = serviceRes?.service?.canonicalName ?? fallbackName;

  updateContext(senderId, {
    birthStep: undefined,
    birthWhere: undefined,

    serviceId,
    serviceName,
    stage: bookingRequested ? "DATE" : "SERVICE",

    inquiryMode: bookingRequested
      ? "NONE"
      : ctxBefore.inquiryType
        ? "NONE"
        : "WAITING_FOR_TYPE",
  });

  const ctxAfter = getContext(senderId);

  // إذا كان اليوزر سأل (سعر/مستندات) من قبل/بنفس الرسالة، جاوب أولاً
  if (ctxBefore.inquiryType) {
    const q = inquiryKeyword(ctxBefore.inquiryType as InquiryType);
    const inquiry = await handleServiceInquiry(senderId, q);
    if (inquiry.handled) return inquiry.response;
  }

  // ✅ BOOKING MODE
  if (bookingRequested) {
    const preCheck = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      ctxAfter.authToken!
    );

    if (preCheck.exists) {
      const message =
        "تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.";
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        afterIdentity: undefined,
        lastBotMessage: message
      });
      return { ok: true, stage: "SERVICE", message };
    }

    const message = `لحجز خدمة ${serviceName} احكيلي التاريخ (مثال : عشرة واحد) `;

    updateContext(senderId, { lastBotMessage: message });
    return { ok: true, stage: "DATE", message };
  }

  // ✅ INQUIRY MODE
  const message = `تمام. خدمة ${serviceName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
  updateContext(senderId, {
    lastBotMessage: message,
    inquiryMode: "WAITING_FOR_TYPE",
  });
  return { ok: true, stage: "SERVICE", message };
}

export async function handleBirthRegistrationFlow(

  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<{ handled: boolean; response?: any }> {
  // 🛑 إذا كنا بمرحلة تأكيد الحجز، لا تدخل birth flow
  if (context.bookingPrompt === "WAITING_CONFIRM") {
    return { handled: false };
  }

  // ✅ 0) Capture inquiry intent from the FIRST message (before asking داخل/خارج)
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }


  // ✅ 1) Start flow (ask داخل/خارج)
  if (!context.birthStep) {
    updateContext(senderId, { birthStep: "WHERE" });


    const message = "تمام. تسجيل مولود: داخل البلاد ولا خارج البلاد؟";
    updateContext(senderId, { lastBotMessage: message });


    return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
  }

  // ✅ خزّن inquiryType من أي رسالة ضمن الفلو (مرة واحدة)
  const inferred = context.inquiryType ? null : parseInquiryType(text);
  if (inferred) {
    updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
    context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
  }

  const isAbroadDirect = includesAnyNormalized(text, [
    "خارج",
    "برا",
    "بره",
    "خارج البلاد",
    "خارج البلد",
  ]);

  const isLocalDirect = includesAnyNormalized(text, [
    "داخل",
    "هون",
    "بالبلد",
    "داخل البلاد",
    "داخل البلد",
    "جوا",
  ]);

  const isNonCitizenDirect = includesAnyNormalized(text, [
    "غير مواطن",
    "لغير مواطنين",
    "مش مواطن",
    "اجانب",
    "أجانب",
    "لاجئ",
    "زائر",
  ]);

  const isCitizenDirect = includesAnyNormalized(text, [
    "مواطن",
    "مواطنين",
    "لمواطنين",
    "محلي",
    "فلسطيني",
  ]);

  // ✅ أولوية: إذا قال "خارج" واضح -> خدمة خارج مباشرة
  if (isAbroadDirect) {
    const response = await finalizeBirthService(
      senderId,
      SERVICE_API_BASE_URL,
      "REGISTER_BIRTH_ABROAD",
      "تسجيل مولود خارج البلاد"
    );
    return { handled: true, response };
  }

  // ✅ إذا قال "داخل" ومعها مواطن/غير مواطن -> حدد الخدمة مباشرة
  if (isLocalDirect && (isNonCitizenDirect || isCitizenDirect)) {
    const serviceId = isNonCitizenDirect
      ? "REGISTER_BIRTH_NON_CITIZEN"
      : "REGISTER_BIRTH";
    const fallbackName = isNonCitizenDirect
      ? "تسجيل مولود لغير مواطنين"
      : "تسجيل مولود";

    const response = await finalizeBirthService(
      senderId,
      SERVICE_API_BASE_URL,
      serviceId,
      fallbackName
    );
    return { handled: true, response };
  }

  // ✅ إذا قال "داخل" بس ما حدد مواطن/غير مواطن -> اسأله الجنسية
  if (isLocalDirect && !isNonCitizenDirect && !isCitizenDirect) {
    updateContext(senderId, { birthWhere: "LOCAL", birthStep: "CITIZENSHIP" });
    const message = "تمام. داخل البلاد: لمواطنين ولا لغير مواطنين؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
  }

  if (!context.birthStep) return { handled: false };

  // Step 1: WHERE (داخل/خارج)
  if (context.birthStep === "WHERE") {
    const isAbroad = includesAnyNormalized(text, [
      "خارج",
      "برا",
      "بره",
      "خارج البلاد",
      "خارج البلد",
    ]);

    const isLocal = includesAnyNormalized(text, [
      "داخل",
      "هون",
      "بالبلد",
      "داخل البلاد",
      "داخل البلد",
      "جوا",
    ]);

    if (!isAbroad && !isLocal) {
      const message = "تسجيل مولود: داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // خارج البلاد -> خدمة مباشرة
    if (isAbroad) {
      updateContext(senderId, { birthWhere: "ABROAD" });

      const response = await finalizeBirthService(
        senderId,
        SERVICE_API_BASE_URL,
        "REGISTER_BIRTH_ABROAD",
        "تسجيل مولود خارج البلاد"
      );

      return { handled: true, response };
    }

    // داخل البلاد -> اسأل مواطن/غير مواطن
    updateContext(senderId, { birthWhere: "LOCAL", birthStep: "CITIZENSHIP" });
    const message = "تمام. داخل البلاد: لمواطنين ولا لغير مواطنين؟";
    updateContext(senderId, { lastBotMessage: message });

    return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
  }

  // Step 2: CITIZENSHIP
  if (context.birthStep === "CITIZENSHIP") {
    const isNonCitizen = includesAnyNormalized(text, [
      "غير مواطن",
      "لغير مواطنين",
      "مش مواطن",
      "اجانب",
      "أجانب",
      "لاجئ",
      "زائر",
    ]);

    const isCitizen = includesAnyNormalized(text, [
      "مواطن",
      "مواطنين",
      "لمواطنين",
      "محلي",
      "فلسطيني",
    ]);

    if (!isNonCitizen && !isCitizen) {
      const message = "للتأكيد: التسجيل لمواطنين ولا لغير مواطنين؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    const serviceId = isNonCitizen
      ? "REGISTER_BIRTH_NON_CITIZEN"
      : "REGISTER_BIRTH";

    const fallbackName = isNonCitizen
      ? "تسجيل مولود لغير مواطنين"
      : "تسجيل مولود";

    const response = await finalizeBirthService(
      senderId,
      SERVICE_API_BASE_URL,
      serviceId,
      fallbackName
    );

    return { handled: true, response };
  }

  return { handled: false };
}
