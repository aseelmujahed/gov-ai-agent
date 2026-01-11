import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

type InquiryType = "PRICE" | "DOCUMENTS";

function norm(t: string) {
  return (t ?? "").trim();
}

function includesAny(text: string, words: string[]) {
  const n = norm(text);
  return words.some((w) => n.includes(w));
}

function inquiryKeyword(type: InquiryType) {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}

function isBookingMode(ctx: any) {
  // إذا عنده توكن → احنا في بوكنج فلو
  // (حتى لو بعدIdentity مش موجود)
  return !!ctx.authToken;
}

/**
 * يثبت الخدمة بناءً على الخدمة المختارة من فلو تسجيل المولود
 * - إذا bookingMode: يروح DATE مباشرة (مع preCheck)
 * - إذا inquiryMode: يسأل السعر/المستندات أو يجاوب فورًا إذا inquiryType محفوظ
 */
async function finalizeBirthService(
  senderId: string,
  SERVICE_API_BASE_URL: string,
  serviceId: string,
  fallbackName: string
) {
  const ctxBefore = getContext(senderId);
  const bookingMode = isBookingMode(ctxBefore);

  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
  const serviceName = serviceRes?.service?.canonicalName ?? fallbackName;

  // ✅ ثبت الخدمة (ونظّف خطوات الولادة)
  updateContext(senderId, {
    birthStep: undefined,
    birthWhere: undefined,

    serviceId,
    serviceName,
    stage: bookingMode ? "DATE" : "SERVICE",

    // إذا استفسار: خليها تنتظر نوع الاستفسار (إلا إذا inquiryType محفوظ)
    inquiryMode: bookingMode ? "NONE" : (ctxBefore.inquiryType ? "NONE" : "WAITING_FOR_TYPE"),
  });

  const ctxAfter = getContext(senderId);

  // =========================
  // ✅ BOOKING MODE (authToken موجود)
  // =========================
  if (bookingMode) {
    // preCheck duplicate upcoming
    const preCheck = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      ctxAfter.authToken!
    );

    if (preCheck.exists) {
      const message = "تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.";
      updateContext(senderId, {
        stage: "SERVICE",
        lastBotMessage: message,
        // إذا بدك يرجّع من الصفر:
        // serviceId: undefined,
        // serviceName: undefined,
      });

      return { ok: true, stage: "SERVICE", message };
    }

    const message = `تمام، بدنا نحجز موعد لخدمة "${serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`;
    updateContext(senderId, { lastBotMessage: message });
    return { ok: true, stage: "DATE", message };
  }

  // =========================
  // ✅ INQUIRY MODE (مش authenticated)
  // =========================

  // إذا كان inquiryType محفوظ من قبل (مثلاً: "شو المستندات لتسجيل مولود داخل البلاد")
  // وجينا الآن وصلنا لخدمة نهائية → جاوب فورًا
  if (ctxAfter.inquiryType) {
    // خليه يشتغل مع handler الحالي بدون تكرار منطق
    const q = inquiryKeyword(ctxAfter.inquiryType as InquiryType);

    // ملاحظة: handleServiceInquiry رح يجاوب + يسأل "بدك أحجز؟" ويعمل bookingPrompt
    const inquiry = await handleServiceInquiry(senderId, q);
    if (inquiry.handled) return inquiry.response;
  }

  // إذا ما كان سأل من البداية → اسأله سعر ولا مستندات
  const message = `تمام. خدمة ${serviceName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
  updateContext(senderId, { lastBotMessage: message, inquiryMode: "WAITING_FOR_TYPE" });
  return { ok: true, stage: "SERVICE", message };
}

export async function handleBirthRegistrationFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<{ handled: boolean; response?: any }> {
  if (!context.birthStep) return { handled: false };

  // ✅ خزّن inquiryType من أي رسالة ضمن الفلو (مرة واحدة)
  // مهم جدًا لسيناريو: "شو المستندات لتسجيل مولود داخل البلاد"
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  // =========================
  // Step 1: WHERE (داخل/خارج)
  // =========================
  if (context.birthStep === "WHERE") {
    const isAbroad = includesAny(text, ["خارج", "برا", "بره", "خارج البلاد", "خارج البلد"]);
    const isLocal = includesAny(text, ["داخل", "هون", "بالبلد", "داخل البلاد", "داخل البلد", "جوا"]);

    if (!isAbroad && !isLocal) {
      const message = "تسجيل مولود: داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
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

    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // =========================
  // Step 2: CITIZENSHIP
  // =========================
  if (context.birthStep === "CITIZENSHIP") {
    const isNonCitizen = includesAny(text, [
      "غير مواطن",
      "لغير مواطنين",
      "مش مواطن",
      "أجانب",
      "اجانب",
      "لاجئ",
      "زائر",
    ]);

    const isCitizen = includesAny(text, ["مواطن", "مواطنين", "لمواطنين", "محلي", "فلسطيني"]);

    if (!isNonCitizen && !isCitizen) {
      const message = "للتأكيد: التسجيل لمواطنين ولا لغير مواطنين؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    const serviceId = isNonCitizen ? "REGISTER_BIRTH_NON_CITIZEN" : "REGISTER_BIRTH";
    const fallbackName = isNonCitizen ? "تسجيل مولود لغير مواطنين" : "تسجيل مولود";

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

