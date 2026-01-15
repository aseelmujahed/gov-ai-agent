import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

type InquiryType = "PRICE" | "DOCUMENTS";
type DeathWhere = "LOCAL" | "ABROAD";

// =========================
// Text helpers
// =========================
function normalizeArabic(t: string) {
  return (t ?? "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)])
    .replace(/[؟?!.،,]/g, "")
    .replace(/\s+/g, " ");
}

function includesAny(text: string, words: string[]) {
  return words.some((w) => text.includes(w));
}

// =========================
// Trigger: distinguish registration vs certificate
// =========================
function isDeathRegistrationTrigger(raw: string) {
  const t = normalizeArabic(raw);

  const hasDeath = includesAny(t, ["وفاه", "وفاة"]);
  const hasRegister = includesAny(t, ["تسجيل", "سجل"]);
  const hasCertificate = includesAny(t, ["شهاده", "شهادة", "اصدار", "اصدار", "استخراج"]);

  // ✅ "تسجيل وفاة" => registration flow
  if (hasDeath && hasRegister) return true;

  // ❌ "شهادة وفاة" / "إصدار شهادة وفاة" => NOT registration
  if (hasDeath && hasCertificate) return false;

  return false;
}

// =========================
// Booking/inquiry helpers
// =========================
function inquiryKeyword(type: InquiryType) {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}

function isBookingRequested(ctx: any) {
  return !!ctx.authToken || ctx.afterIdentity === "BOOK_APPOINTMENT";
}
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

  console.log("[FINALIZE DEATH] chosen serviceId =", serviceId);
  console.log("[FINALIZE DEATH] fetched =", {
    id: serviceRes?.service?.id,
    name: serviceRes?.service?.canonicalName,
  });

  // ✅ ثبّت الخدمة + امسح steps (بدون تغيير stage هون)
  updateContext(senderId, {
    serviceId,
    serviceName,

    // امسح steps عشان ما تتداخل فلوز ثانية
    deathStep: undefined,
    deathWhere: undefined,
    birthStep: undefined,
    certificateStep: undefined,
    maritalStep: undefined,
    restoreCitizenshipStep: undefined,
    drivingLicenseStep: undefined,
    identityIssuanceStep: undefined,
  });

  const after = getContext(senderId);
  console.log("[FINALIZE DEATH] context after set =", {
    stage: after.stage,
    serviceId: after.serviceId,
    serviceName: after.serviceName,
  });

  // ✅ Inquiry from the start
  if (before.inquiryType) {
    const inquiry = await handleServiceInquiry(
      senderId,
      inquiryKeyword(before.inquiryType as InquiryType)
    );
    if (inquiry.handled) return inquiry.response;
  }

  // BOOKING but NOT AUTH => IDENTITY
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

  // BOOKING MODE (AUTH) => DATE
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
      lastBotMessage: `تمام، بدنا نحجز موعد لخدمة "${serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`,
    });

    return {
      ok: true,
      stage: "DATE",
      message: `تمام، بدنا نحجز موعد لخدمة "${serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`,
    };
  }

  // INQUIRY MODE (not booking)
  updateContext(senderId, {
    inquiryMode: before.inquiryType ? "NONE" : "WAITING_FOR_TYPE",
  });

  const message = `تمام. خدمة ${serviceName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
  updateContext(senderId, { lastBotMessage: message });
  return { ok: true, stage: "SERVICE", message };
}


// =========================
// Main flow
// =========================
export async function handleDeathRegistrationFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<{ handled: boolean; response?: any }> {
  // 1) Capture inquiryType from the very first message (important)
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  // 2) ✅ Start death flow from first message (so it doesn't fall to semantic search)
  if (!context.deathStep && isDeathRegistrationTrigger(text)) {
    const message = "الوفاة داخل البلاد ولا خارج البلاد؟";
    updateContext(senderId, {
      deathStep: "WHERE",
      deathWhere: undefined,
      stage: "SERVICE",
      lastBotMessage: message,
    });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // If no step -> not our flow
  if (!context.deathStep) return { handled: false };

  const n = normalizeArabic(text);

  // =========================
  // Step: WHERE (داخل/خارج)
  // =========================
  if (context.deathStep === "WHERE") {
    const isAbroad = includesAny(n, ["خارج", "برا", "بره", "خارج البلاد", "خارج البلد"]);
    const isLocal = includesAny(n, ["داخل", "جوا", "هون", "داخل البلاد", "داخل البلد", "محلي"]);

    if (!isAbroad && !isLocal) {
      const message = "الوفاة داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    if (isAbroad) {
      updateContext(senderId, { deathWhere: "ABROAD" as DeathWhere, deathStep: undefined });

      const response = await finalizeDeathService(
        senderId,
        SERVICE_API_BASE_URL,
        "REGISTER_DEATH_ABROAD",
        "تسجيل وفاة مواطن خارج البلاد"
      );

      return { handled: true, response };
    }

    // local -> ask type (citizen/visitor)
    updateContext(senderId, { deathWhere: "LOCAL" as DeathWhere, deathStep: "TYPE_LOCAL" });
    const message = "تمام .المتوفى مواطن ولا زائر؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // =========================
  // Step: TYPE_LOCAL (مواطن/زائر)
  // =========================
  if (context.deathStep === "TYPE_LOCAL") {
    const isVisitor = includesAny(n, ["زائر", "زوار", "زائرين", "غير مواطن", "visitor"]);
    const isCitizen = includesAny(n, ["مواطن", "مواطنين", "محلي", "citizen"]);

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
