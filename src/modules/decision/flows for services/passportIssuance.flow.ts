// passportIssuance.flow.ts
import { updateContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { hasUpcomingAppointmentForService } from "../appointments.client";
import { detectPassportIssuanceReason } from "../PassportIssuance.matcher";
import { fetchServiceById } from "../service.api";

//   Helper: unified response
async function respond(senderId: string, stage: string, message: string) {
  const audio = await textToSpeech(message);
  updateContext(senderId, { lastBotMessage: message });

  return {
    handled: true as const,
    response: {
      ok: true,
      sessionId: senderId,
      stage,
      message,
      audioBase64: audio.toString("base64"),
    },
  };
}

function normalize(text: string) {
  return (text ?? "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
}

function isBookingFlow(ctx: any) {
  return (
    ctx.intent === "BOOK_APPOINTMENT" ||
    ctx.afterIdentity === "BOOK_APPOINTMENT"
  );
}

// Inquiry detection (زي الهوية)
function detectInquiryType(text: string): "PRICE" | "DOCUMENTS" | null {
  const t = (text ?? "").toLowerCase();

  const price = ["كم", "قديش", "السعر", "رسوم"];
  const docs = ["مستندات", "اوراق", "أوراق", "شو لازم", "شو بدي اجيب", "شو بدي أجيب", "المستندات"];

  if (price.some(w => t.includes(w))) return "PRICE";
  if (docs.some(w => t.includes(w))) return "DOCUMENTS";
  return null;
}

//Age detection
function detectAge(text: string): "UNDER_18" | "OVER_18" | null {
  const t = normalize(text);

  if (t.includes("تحت 18") || t.includes("اقل من 18")) return "UNDER_18";
  if (t.includes("فوق 18") || t.includes("اكثر من 18")) return "OVER_18";

  return null;
}
async function finalizeRenewService(
  senderId: string,
  SERVICE_API_BASE_URL: string,
  context: any,
  serviceId: string
) {
  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);

  if (!serviceRes?.service) {
    return await respond(senderId, "SERVICE", "صار في مشكلة وأنا بجيب معلومات الخدمة.");
  }

  const booking = isBookingFlow(context);

  if (booking && context.authToken) {
    const check = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      context.authToken
    );
    if (check.exists) {
      return await respond(
        senderId,
        "SERVICE",
        "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
      );
    }
  }

  updateContext(senderId, {
    passportIssuanceStep: undefined,
    serviceId,
    serviceName: serviceRes.service.canonicalName,
    stage: booking ? "DATE" : "SERVICE",
    inquiryMode: booking ? "NONE" : (context.inquiryType ? "NONE" : "WAITING_FOR_TYPE"),
    serviceLocked: undefined
  });

  //if (!booking && context.inquiryType) return { handled: false as const };
  if (!booking && context.inquiryType) {
    updateContext(senderId, {
      inquiryMode: "NONE"
    });
    return { handled: false as const };
  }

  const message = booking
    ? `تمام، بدنا نحجز موعد لخدمة "${serviceRes.service.canonicalName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
    : `تمام. خدمة ${serviceRes.service.canonicalName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

  return await respond(senderId, booking ? "DATE" : "SERVICE", message);
}
//   Main Flow
export async function handlePassportIssuanceFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
) {
  // ⚠️ serviceLocked blocks OTHER flows, but NOT this flow's own continuation
  if ((context.serviceLocked && !context.passportIssuanceStep) || context.drivingLicenseStep) {
    return { handled: false as const };
  }
  // Guards
  if (context.stage === "IDENTITY") return { handled: false as const };
  if (["DATE", "TIME", "CONFIRM"].includes(context.stage))
    return { handled: false as const };

  /* ===== Remember inquiry early (زي الهوية) ===== */
  if (!context.inquiryType) {
    const inferred = detectInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  const t = normalize(text);

  // 🚫 إذا النص يدل على هوية → هذا مش جواز سفر
  if (
    t.includes("هويه") ||
    t.includes("هوية") ||
    t.includes("طلاق") ||
    t.includes("حالة اجتماعية") ||
    t.includes("حاله اجتماعية") ||
    t.includes("حاله اجتماعيه")
  ) {
    return { handled: false as const };
  }

  // 🚫 إذا النص يدل على رخصة → هذا مش جواز سفر
  if (
    t.includes("رخصه") ||
    t.includes("رخصة") ||
    t.includes("سائق") ||
    t.includes("قياده") ||
    t.includes("قيادة")
  ) {
    return { handled: false as const };
  }
  const reason = detectPassportIssuanceReason(text);
  // 🔴 HARD FALLBACK: explicit renew wording
  const isExplicitRenew =
    t.includes("اجدد") ||
    t.includes("تجديد") ||
    t.includes("تجدد");

  if (!context.passportIssuanceStep && !reason && isExplicitRenew) {
    updateContext(senderId, {
      passportIssuanceStep: "IS_VALID",
      serviceLocked: true, // 🔒 block BookingAgent
      // 🆕 Register pending question
      pendingQuestion: {
        flowOwner: "passport",
        questionType: "IS_VALID",
        expectedAnswerType: "yes_no",
        askedAt: new Date()
      }
    });

    return await respond(
      senderId,
      "SERVICE",
      "هل جواز السفر ساري المفعول حالياً؟ نعم أو لا."
    );
  }
  if (reason === "DIPLOMATIC") {
    updateContext(senderId, {
      passportIssuanceStep: undefined,
      serviceId: "ISSUE_DIPLOMATIC_PASSPORT",
      serviceName: "إصدار جواز سفر دبلوماسي",
      stage: "SERVICE",
      inquiryMode: context.inquiryType ? "NONE" : "WAITING_FOR_TYPE",
    });

    if (context.inquiryType) return { handled: false as const };

    return await respond(
      senderId,
      "SERVICE",
      "تمام. خدمة إصدار جواز سفر دبلوماسي.\nبدك تعرف السعر ولا المستندات المطلوبة؟"
    );
  }

  /* ===== First time shortcut ===== */
  if (!context.passportIssuanceStep && reason === "FIRST_TIME") {
    const age = detectAge(text);

    if (!age) {
      updateContext(senderId, { passportIssuanceStep: "FIRST_TIME_AGE" });
      return await respond(
        senderId,
        "SERVICE",
        "تمام. عمرك فوق 18 سنة؟ نعم أو لا."
      );
    }

    const serviceId =
      age === "OVER_18"
        ? "ISSUE_PASSPORT_FIRST_TIME_OVER_18"
        : "ISSUE_PASSPORT_FIRST_TIME_UNDER_18";

    const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);

    if (!serviceRes?.service) {
      return await respond(
        senderId,
        "SERVICE",
        "صار في مشكلة وأنا بجيب معلومات الخدمة."
      );
    }

    const booking = isBookingFlow(context);

    if (booking && context.authToken) {
      const check = await hasUpcomingAppointmentForService(
        SERVICE_API_BASE_URL,
        serviceId,
        context.authToken
      );

      if (check.exists) {
        return await respond(
          senderId,
          "SERVICE",
          "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
        );
      }
    }

    updateContext(senderId, {
      passportIssuanceStep: undefined,
      serviceId,
      serviceName: serviceRes.service.canonicalName,
      stage: booking ? "DATE" : "SERVICE",
      inquiryMode: booking ? "NONE" : "WAITING_FOR_TYPE",
    });

    if (!booking && context.inquiryType) return { handled: false as const };

    const message = booking
      ? `تمام، بدنا نحجز موعد لخدمة "إصدار جواز سفر لأول مرة".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
      : context.inquiryType
        ? `تمام. خدمة إصدار جواز سفر لأول مرة.`
        : `تمام. خدمة إصدار جواز سفر لأول مرة.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

    return await respond(senderId, booking ? "DATE" : "SERVICE", message);
  }

  if (!context.passportIssuanceStep && reason) {
    const DIRECT_SERVICE_BY_REASON: Record<string, string> = {
      LOST: "PASSPORT_REPLACE_LOST",
      DAMAGED: "PASSPORT_REPLACE_DAMAGED",
      EXPIRED: "PASSPORT_REPLACE_EXPIRED",
    };

    const serviceId = DIRECT_SERVICE_BY_REASON[reason];

    if (serviceId) {
      const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);

      if (!serviceRes?.service) {
        return await respond(
          senderId,
          "SERVICE",
          "صار في مشكلة وأنا بجيب معلومات الخدمة."
        );
      }

      updateContext(senderId, {
        passportIssuanceStep: undefined,
        serviceId,
        serviceName: serviceRes.service.canonicalName,
        stage: "SERVICE",
        inquiryMode: "WAITING_FOR_TYPE",
      });

      return await respond(
        senderId,
        "SERVICE",
        `تمام. خدمة ${serviceRes.service.canonicalName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`
      );
    }
  }
  // 🔵 RENEW inquiry entry point (step-based)
  if (!context.passportIssuanceStep && reason === "RENEW") {
    updateContext(senderId, {
      passportIssuanceStep: "IS_VALID",
      serviceLocked: true, // 🔒 block BookingAgent
      // 🆕 Register pending question
      pendingQuestion: {
        flowOwner: "passport",
        questionType: "IS_VALID",
        expectedAnswerType: "yes_no",
        askedAt: new Date()
      }
    });

    return await respond(
      senderId,
      "SERVICE",
      "هل جواز السفر ساري المفعول حالياً؟ نعم أو لا."
    );
  }

  /* ===== Ask if had passport ===== */
  if (
    !context.passportIssuanceStep &&
    text.includes("جواز") &&
    !detectPassportIssuanceReason(text)
  ) {
    updateContext(senderId, { passportIssuanceStep: "HAS_PREVIOUS_PASSPORT" });

    return await respond(
      senderId,
      "SERVICE",
      "قبل ما نكمل، هل كان عندك جواز سفر من قبل؟ نعم أو لا."
    );
  }

  /* ===== HAS_PREVIOUS_PASSPORT ===== */
  if (context.passportIssuanceStep === "HAS_PREVIOUS_PASSPORT") {
    const t = normalize(text);

    if (t.includes("لا")) {
      updateContext(senderId, { passportIssuanceStep: "FIRST_TIME_AGE" });
      return await respond(
        senderId,
        "SERVICE",
        "تمام. عمرك فوق 18 سنة؟ نعم أو لا."
      );
    }

    if (t.includes("نعم") || t.includes("اه")) {
      updateContext(senderId, { passportIssuanceStep: "REASON" });
      return await respond(
        senderId,
        "SERVICE",
        "شو السبب؟ ضاع، تالف، منتهي، ولا بدك تجديد؟"
      );
    }

    return await respond(senderId, "SERVICE", "بس للتأكيد، نعم أو لا؟");
  }

  /* ===== FIRST_TIME_AGE ===== */
  if (context.passportIssuanceStep === "FIRST_TIME_AGE") {
    const t = normalize(text);

    if (!t.includes("نعم") && !t.includes("لا")) {
      return await respond(
        senderId,
        "SERVICE",
        "عمرك فوق 18 سنة؟ نعم أو لا."
      );
    }

    const serviceId = t.includes("نعم")
      ? "ISSUE_PASSPORT_FIRST_TIME_OVER_18"
      : "ISSUE_PASSPORT_FIRST_TIME_UNDER_18";

    const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);

    if (!serviceRes?.service) {
      return await respond(
        senderId,
        "SERVICE",
        "صار في مشكلة وأنا بجيب معلومات الخدمة."
      );
    }

    const booking = isBookingFlow(context);

    if (booking && context.authToken) {
      const check = await hasUpcomingAppointmentForService(
        SERVICE_API_BASE_URL,
        serviceId,
        context.authToken
      );

      if (check.exists) {
        console.debug("⛔ [PASSPORT BOOKING BLOCKED] upcoming appointment exists");

        return await respond(
          senderId,
          "SERVICE",
          "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
        );
      }
    }

    updateContext(senderId, {
      passportIssuanceStep: undefined,
      serviceId,
      serviceName: serviceRes.service.canonicalName,
      stage: booking ? "DATE" : "SERVICE",
      inquiryMode: booking ? "NONE" : "WAITING_FOR_TYPE",
    });

    if (!booking && context.inquiryType) {
      return { handled: false as const };
    }

    const message = booking
      ? `تمام، بدنا نحجز موعد لخدمة "${serviceRes.service.canonicalName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
      : context.inquiryType
        ? `تمام. خدمة ${serviceRes.service.canonicalName}.`
        : `تمام. خدمة ${serviceRes.service.canonicalName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

    return await respond(senderId, booking ? "DATE" : "SERVICE", message);

  }

  /* ===== REASON ===== */
  if (context.passportIssuanceStep === "REASON") {
    const reason = detectPassportIssuanceReason(text);

    if (!reason) {
      return await respond(
        senderId,
        "SERVICE",
        "شو السبب؟ ضاع، تالف، منتهي، ولا تجديد؟"
      );
    }

    let serviceId: string | undefined;

    if (reason === "LOST") serviceId = "PASSPORT_REPLACE_LOST";
    if (reason === "DAMAGED") serviceId = "PASSPORT_REPLACE_DAMAGED";
    if (reason === "EXPIRED") serviceId = "PASSPORT_REPLACE_EXPIRED";

    if (reason === "RENEW") {
      updateContext(senderId, { passportIssuanceStep: "IS_VALID" });
      return await respond(
        senderId,
        "SERVICE",
        "هل جواز السفر ساري المفعول حالياً؟ نعم أو لا."
      );
    }

    const booking = isBookingFlow(context);

    if (booking && context.authToken && serviceId) {
      const check = await hasUpcomingAppointmentForService(
        SERVICE_API_BASE_URL,
        serviceId,
        context.authToken
      );

      if (check.exists) {
        console.debug("⛔ [PASSPORT BOOKING BLOCKED] upcoming appointment exists");

        return await respond(
          senderId,
          "SERVICE",
          "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
        );
      }
    } else {
      console.debug("⚠️ [PASSPORT BOOKING CHECK] skipped", {
        reason: !booking ? "not booking flow" : "missing auth token",
      });
    }

    const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId!);

    if (!serviceRes?.service) {
      return await respond(
        senderId,
        "SERVICE",
        "صار في مشكلة وأنا بجيب معلومات الخدمة."
      );
    }

    updateContext(senderId, {
      passportIssuanceStep: undefined,
      serviceId,
      serviceName: serviceRes.service.canonicalName,
      stage: booking ? "DATE" : "SERVICE",
      inquiryMode: booking ? "NONE" : "WAITING_FOR_TYPE",
    });

    if (!booking && context.inquiryType) return { handled: false as const };

    const message = booking
      ? `تمام، بدنا نحجز موعد لخدمة "${serviceRes.service.canonicalName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
      : context.inquiryType
        ? `تمام. خدمة ${serviceRes.service.canonicalName}.`
        : `تمام. خدمة ${serviceRes.service.canonicalName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

    return await respond(senderId, booking ? "DATE" : "SERVICE", message);
  }

  /* ===== IS_VALID ===== */
  if (context.passportIssuanceStep === "IS_VALID") {
    updateContext(senderId, { pendingQuestion: undefined });

    const t = normalize(text);

    if (!t.includes("نعم") && !t.includes("لا")) {
      return await respond(senderId, "SERVICE", "هل جواز السفر ساري؟ نعم أو لا.");
    }

    if (t.includes("لا")) {
      // NOT valid → treat as expired
      const serviceId = "PASSPORT_REPLACE_EXPIRED";
      return await finalizeRenewService(
        senderId,
        SERVICE_API_BASE_URL,
        context,
        serviceId
      );
    }

    // valid → continue renewal flow
    updateContext(senderId, {
      passportIssuanceStep: "RENEWAL_AGE",
      pendingQuestion: {
        flowOwner: "passport",
        questionType: "RENEWAL_AGE",
        expectedAnswerType: "yes_no",
        askedAt: new Date()
      }
    });

    return await respond(
      senderId,
      "SERVICE",
      "تمام. عمرك تحت 18 سنة؟ نعم أو لا."
    );
  }
  /* ===== RENEWAL_AGE ===== */
  if (context.passportIssuanceStep === "RENEWAL_AGE") {
    updateContext(senderId, { pendingQuestion: undefined });

    const t = normalize(text);

    if (!t.includes("نعم") && !t.includes("لا")) {
      return await respond(
        senderId,
        "SERVICE",
        "عمرك تحت 18 سنة؟ نعم أو لا."
      );
    }

    if (t.includes("نعم")) {
      // UNDER 18 → direct
      return await finalizeRenewService(
        senderId,
        SERVICE_API_BASE_URL,
        context,
        "RENEW_PASSPORT_UNDER_18"
      );
    }

    // OVER 18 → ask validity period
    updateContext(senderId, {
      passportIssuanceStep: "RENEWAL_VALIDITY_PERIOD",
      pendingQuestion: {
        flowOwner: "passport",
        questionType: "RENEWAL_VALIDITY_PERIOD",
        expectedAnswerType: "yes_no",
        askedAt: new Date()
      }
    });

    return await respond(
      senderId,
      "SERVICE",
      "هل جواز السفر ساري المفعول لأكثر من 6 أشهر؟ نعم أو لا."
    );
  }
  /* ===== RENEWAL_VALIDITY_PERIOD ===== */
  if (context.passportIssuanceStep === "RENEWAL_VALIDITY_PERIOD") {
    updateContext(senderId, { pendingQuestion: undefined });

    const t = normalize(text);

    if (!t.includes("نعم") && !t.includes("لا")) {
      return await respond(
        senderId,
        "SERVICE",
        "هل جواز السفر ساري لأكثر من 6 أشهر؟ نعم أو لا."
      );
    }

    const serviceId = t.includes("نعم")
      ? "RENEW_PASSPORT_VALID_MORE_THAN_6_MONTHS"
      : "RENEW_PASSPORT";

    return await finalizeRenewService(
      senderId,
      SERVICE_API_BASE_URL,
      context,
      serviceId
    );
  }

  return { handled: false as const };
}