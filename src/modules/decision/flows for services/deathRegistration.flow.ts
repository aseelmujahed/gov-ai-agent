import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

//deathRegistration.flow.ts
type InquiryType = "PRICE" | "DOCUMENTS";
type DeathWhere = "LOCAL" | "ABROAD";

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

// Trigger: distinguish registration vs certificate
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

// Booking/inquiry helpers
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
    //restoreCitizenshipStep: undefined,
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
        serviceId: undefined,
        serviceName: undefined,
        afterIdentity: undefined,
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
      lastBotMessage: `لحجز خدمة "${serviceName}" احكيلي التاريخ (مثال : عشرة واحد) `,
    });

    return {
      ok: true,
      stage: "DATE",
      message: `لحجز خدمة ${serviceName} احكيلي التاريخ (مثال : عشرة واحد) `,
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
export async function handleDeathRegistrationFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<{ handled: boolean; response?: any }> {

  // 1️⃣ Capture inquiryType from FIRST message
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  // 2️⃣ Normalize + parse slots EARLY
  const n = normalizeArabic(text);

  const isAbroad = includesAny(n, ["خارج", "برا", "بره", "خارج البلاد", "خارج البلد"]);
  const isLocal = includesAny(n, ["داخل", "جوا", "هون", "داخل البلاد", "داخل البلد"]);

  const isCitizen = includesAny(n, ["مواطن", "مواطنين", "محلي"]);
  const isVisitor = includesAny(n, ["زائر", "زوار", "زائرين", "غير مواطن"]);

  // 3️⃣ Not a death registration → ignore
  if (!context.deathStep && !isDeathRegistrationTrigger(text)) {
    return { handled: false };
  }
  // 🔥 PRIORITY: Inquiry with enough info → finalize immediately
  if (!context.deathStep && context.inquiryType) {

    // زائر داخل البلاد
    if (isVisitor) {
      const response = await finalizeDeathService(
        senderId,
        SERVICE_API_BASE_URL,
        "REGISTER_DEATH_VISITOR",
        "تسجيل وفاة زائر داخل البلاد"
      );
      return { handled: true, response };
    }

    // مواطن داخل البلاد
    if (isCitizen) {
      const response = await finalizeDeathService(
        senderId,
        SERVICE_API_BASE_URL,
        "REGISTER_DEATH_LOCAL",
        "تسجيل وفاة داخل البلاد (مواطنين)"
      );
      return { handled: true, response };
    }

    // خارج البلاد
    if (isAbroad) {
      const response = await finalizeDeathService(
        senderId,
        SERVICE_API_BASE_URL,
        "REGISTER_DEATH_ABROAD",
        "تسجيل وفاة مواطن خارج البلاد"
      );
      return { handled: true, response };
    }
  }
  // =========================
  // ✅ CASE 1: خارج البلاد (direct finalize)
  // =========================
  if (!context.deathStep && isAbroad) {
    const response = await finalizeDeathService(
      senderId,
      SERVICE_API_BASE_URL,
      "REGISTER_DEATH_ABROAD",
      "تسجيل وفاة مواطن خارج البلاد"
    );
    return { handled: true, response };
  }

  // =========================
  // ✅ CASE 2: داخل البلاد + مواطن (direct finalize)
  // =========================
  if (!context.deathStep && isLocal && isCitizen) {
    const response = await finalizeDeathService(
      senderId,
      SERVICE_API_BASE_URL,
      "REGISTER_DEATH_LOCAL",
      "تسجيل وفاة داخل البلاد (مواطنين)"
    );
    return { handled: true, response };
  }

  // =========================
  // ✅ CASE 3: داخل البلاد + زائر (direct finalize)
  // =========================
  if (!context.deathStep && isLocal && isVisitor) {
    const response = await finalizeDeathService(
      senderId,
      SERVICE_API_BASE_URL,
      "REGISTER_DEATH_VISITOR",
      "تسجيل وفاة زائر داخل البلاد"
    );
    return { handled: true, response };
  }

  // =========================
  // ❓ CASE 4: داخل البلاد لكن النوع ناقص → اسأل مواطن/زائر
  // =========================
  if (!context.deathStep && isLocal && !isCitizen && !isVisitor) {
    const message = "تمام. المتوفى مواطن ولا زائر؟";
    updateContext(senderId, {
      deathStep: "TYPE_LOCAL",
      deathWhere: "LOCAL",
      stage: "SERVICE",
      lastBotMessage: message,
    });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // =========================
  // ❓ CASE 5: المستخدم قال "تسجيل وفاة" بدون داخل/خارج
  // =========================
  if (!context.deathStep) {
    const message = "الوفاة داخل البلاد ولا خارج البلاد؟";
    updateContext(senderId, {
      deathStep: "WHERE",
      stage: "SERVICE",
      lastBotMessage: message,
    });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // =========================
  // 🔁 FOLLOW-UP STEPS (existing logic)
  // =========================

  // Step: WHERE
  if (context.deathStep === "WHERE") {
    if (isAbroad) {
      const response = await finalizeDeathService(
        senderId,
        SERVICE_API_BASE_URL,
        "REGISTER_DEATH_ABROAD",
        "تسجيل وفاة مواطن خارج البلاد"
      );
      return { handled: true, response };
    }

    if (isLocal) {
      const message = "تمام. المتوفى مواطن ولا زائر؟";
      updateContext(senderId, {
        deathStep: "TYPE_LOCAL",
        deathWhere: "LOCAL",
        lastBotMessage: message,
      });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    const message = "الوفاة داخل البلاد ولا خارج البلاد؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // Step: TYPE_LOCAL
  if (context.deathStep === "TYPE_LOCAL") {
    if (!isCitizen && !isVisitor) {
      const message = "للتأكيد: المتوفى مواطن ولا زائر؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "SERVICE", message } };
    }

    const serviceId = isVisitor
      ? "REGISTER_DEATH_VISITOR"
      : "REGISTER_DEATH_LOCAL";

    const fallbackName = isVisitor
      ? "تسجيل وفاة زائرين"
      : "تسجيل وفاة داخل البلاد (مواطنين)";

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
