import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

function inquiryKeyword(type: "PRICE" | "DOCUMENTS") {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}

function isBookingRequested(ctx: any) {
  return !!ctx.authToken || ctx.afterIdentity === "BOOK_APPOINTMENT";
}

/**
 * نفس منطق birth:
 * - يثبت الخدمة
 * - إذا booking requested:
 *    - بدون authToken -> IDENTITY
 *    - مع authToken -> DATE مباشرة + precheck
 * - إذا inquiry:
 *    - إذا inquiryType موجود من البداية -> جاوب فورًا عبر handleServiceInquiry
 *    - غير هيك -> اسأل "سعر ولا مستندات"
 */
async function finalizeDeathService(
  senderId: string,
  SERVICE_API_BASE_URL: string,
  serviceId: string,
  fallbackName: string
) {
  const before = getContext(senderId);
  const bookingRequested = isBookingRequested(before);

  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
  const serviceName = serviceRes?.service?.canonicalName ?? fallbackName;

  // ✅ ثبّت الخدمة + نظّف الستبس
  updateContext(senderId, {
    serviceId,
    serviceName,
    stage: "SERVICE",

    deathStep: undefined,
    deathWhere: undefined,
  });

  // =========================
  // ✅ BOOKING REQUESTED but NOT AUTHENTICATED -> IDENTITY
  // =========================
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

  // =========================
  // ✅ BOOKING MODE (AUTHENTICATED) -> DATE مباشرة
  // =========================
  if (bookingRequested && before.authToken) {
    // precheck duplicate appointment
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
        // إذا بدك يرجع من الصفر:
        // serviceId: undefined,
        // serviceName: undefined,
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

  // =========================
  // ✅ INQUIRY MODE (NOT BOOKING)
  // =========================

  // إذا المستخدم كان سأل من البداية (سعر/مستندات) -> جاوب فورًا
  const afterSet = getContext(senderId);
  if (afterSet.inquiryType) {
    const inquiry = await handleServiceInquiry(
      senderId,
      inquiryKeyword(afterSet.inquiryType)
    );
    if (inquiry.handled) return inquiry.response;
  }

  // غير هيك: اسأله نوع الاستفسار
  updateContext(senderId, {
    inquiryMode: afterSet.inquiryType ? "NONE" : "WAITING_FOR_TYPE",
  });

  const message = `تمام. خدمة ${serviceName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
  updateContext(senderId, { lastBotMessage: message, inquiryMode: "WAITING_FOR_TYPE" });
  return { ok: true, stage: "SERVICE", message };
}

export async function handleDeathRegistrationFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<{ handled: boolean; response?: any }> {
  // ✅ خزّن inquiryType من أول رسالة (إذا موجود) — مهم للاستفسار من البداية
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  if (!context.deathStep) return { handled: false };

  // =========================
  // Step: WHERE (داخل/خارج)
  // =========================
  if (context.deathStep === "WHERE") {
    const n = text.trim();
    const isAbroad = ["خارج", "برا", "خارج البلاد", "بره", "خارج البلد"].some((w) =>
      n.includes(w)
    );
    const isLocal = ["داخل", "جوا", "داخل البلاد", "محلي", "داخل البلد", "هون"].some((w) =>
      n.includes(w)
    );

    if (!isAbroad && !isLocal) {
      const message = "تسجيل وفاة: الوفاة داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    if (isAbroad) {
      updateContext(senderId, { deathWhere: "ABROAD", deathStep: undefined });

      const response = await finalizeDeathService(
        senderId,
        SERVICE_API_BASE_URL,
        "REGISTER_DEATH_ABROAD",
        "تسجيل وفاة مواطن خارج البلاد"
      );

      return { handled: true, response };
    }

    // local -> ask type (مواطن/زائر)
    updateContext(senderId, { deathWhere: "LOCAL", deathStep: "TYPE_LOCAL" });
    const message = "تمام. داخل البلاد: المتوفى مواطن ولا زائر؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // =========================
  // Step: TYPE_LOCAL (مواطن/زائر)
  // =========================
  if (context.deathStep === "TYPE_LOCAL") {
    const n = text.trim();
    const isVisitor = ["زائر", "زائرين", "زوار", "visitor", "غير مواطن"].some((w) =>
      n.includes(w)
    );
    const isCitizen = ["مواطن", "مواطنين", "citizen", "محلي"].some((w) => n.includes(w));

    if (!isVisitor && !isCitizen) {
      const message = "للتأكيد: المتوفى مواطن ولا زائر؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    const serviceId = isVisitor ? "REGISTER_DEATH_VISITOR" : "REGISTER_DEATH_LOCAL";
    const fallbackName = isVisitor
      ? "تسجيل وفاة زائرين"
      : "تسجيل وفاة داخل البلاد (مواطنين)";

    updateContext(senderId, { deathStep: undefined });

    const response = await finalizeDeathService(
      senderId,
      SERVICE_API_BASE_URL,
      serviceId,
      fallbackName
    );

    return { handled: true, response };
  }

  return { handled: false };
}
