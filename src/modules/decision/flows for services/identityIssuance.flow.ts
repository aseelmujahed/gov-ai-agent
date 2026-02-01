import { getContext, updateContext } from "../conversation.state";
import { detectIdentityIssuanceReason } from "../identityIssuance.matcher";
import { fetchServiceById } from "../service.api";
import { textToSpeech } from "../../../voice/textToSpeech";
import { hasUpcomingAppointmentForService } from "../appointments.client";

// Helper: unified response with audio
async function respond(
  senderId: string,
  stage: string,
  message: string
) {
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

// Main Flow
export async function handleIdentityIssuanceFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
) {
  // ❌ Skip identity verification & booking stages
  if (context.stage === "IDENTITY") return { handled: false as const };
  if (["DATE", "TIME", "CONFIRM"].includes(context.stage)) {
    return { handled: false as const };
  }

  function isBookingFlow(ctx: any) {
    return (
      ctx.intent === "BOOK_APPOINTMENT" ||
      ctx.afterIdentity === "BOOK_APPOINTMENT"
    );
  }

  function detectInquiryType(text: string): "PRICE" | "DOCUMENTS" | null {
    const t = (text ?? "").toLowerCase();

    const price = ["كم", "قديش", "السعر", "رسوم"];
    const docs = ["مستندات", "اوراق", "أوراق", "شو لازم", "شو بدي اجيب", "شو بدي أجيب"];

    if (price.some(w => t.includes(w))) return "PRICE";
    if (docs.some(w => t.includes(w))) return "DOCUMENTS";
    return null;
  }

  // Remember inquiry type early
  if (!context.inquiryType) {
    const inferred = detectInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }
  // 🟡 Generic identity change → ask for specific reason (NO service binding)
  if (!context.identityIssuanceStep && isGenericChange(text)) {
    updateContext(senderId, {
      identityIssuanceStep: "REASON",
    });

    return await respond(
      senderId,
      "SERVICE",
      "تمام. تغيير الهوية ممكن يكون لسببين: تالفة أو تعديل بيانات. شو السبب؟"
    );
  }

  // Shortcut: reason mentioned directly
  if (!context.identityIssuanceStep) {
    if (!text.includes("هوية")) {
      return { handled: false as const };
    }

    const reason = detectIdentityIssuanceReason(text);

    // 🚫 UPDATE is NOT a valid shortcut if text is generic
    if (reason && !(reason === "UPDATE" && isGenericChange(text))) {

      let serviceId: string;
      if (reason === "LOST") serviceId = "ISSUE_ID_LOST";
      else if (reason === "DAMAGED") serviceId = "ISSUE_ID_DAMAGED";
      else serviceId = "ID_APPENDIX";

      const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
      if (!serviceRes?.service) {
        return await respond(
          senderId,
          "SERVICE",
          "صار في مشكلة وأنا بجيب معلومات الخدمة."
        );
      }

      updateContext(senderId, {
        identityIssuanceStep: undefined,
        serviceId,
        serviceName: serviceRes.service.canonicalName,
        stage: "SERVICE",
        inquiryMode: context.inquiryType ? "NONE" : "WAITING_FOR_TYPE",
      });

      context = getContext(senderId);
      if (context.inquiryType) return { handled: false as const };
    }
  }
  function normalizeArabic(text: string): string {
    return text
      .trim()
      .toLowerCase()
      .replace(/[^\p{Script=Arabic}A-Za-z\s]/gu, "")
      .replace(/\s+/g, " ");
  }
  function isGenericChange(text: string): boolean {
    const t = text.trim();

    // كلمات عامة ما بتحدد سبب فعلي
    const genericPhrases = [
      "تغيير الهوية",
      "تغيير هوية",
      "بدي اغير الهوية",
      "شو المستندات لتغيير الهوية",
    ];

    return genericPhrases.some(p => t.includes(p));
  }

  // 🔵 RENEW ID shortcut (تجديد هوية)
  const isRenewIdentity =
    text.includes("تجديد") ||
    text.includes("منتهية") ||
    text.includes("انتهت");

  if (!context.identityIssuanceStep && isRenewIdentity) {
    updateContext(senderId, {
      identityIssuanceStep: "REASON",
    });

    return await respond(
      senderId,
      "SERVICE",
      "تمام. تجديد الهوية ممكن يكون لعدة أسباب. شو السبب؟ الهوية ضاعت، الهوية تالفة، ولا بدك تعديل بيانات؟"
    );
  }

  if (context.identityIssuanceStep === "HAS_PREVIOUS_ID") {
    const normalized = normalizeArabic(text);

    const yesWords = [
      "نعم",
      "اه",
      "آه",
      "ايوه",
      "كان",
      "كانت",
      "عندي",
      "سبق",
    ];

    const noWords = [
      "لا",
      "لأ",
      "اول مرة",
      "أول مرة",
      "ما",
      "ما كان",
      "ما كانت",
      "ما عندي",
      "مش",
    ];

    const isYes = yesWords.some(w => normalized.includes(w));
    const isNo = noWords.some(w => normalized.includes(w));

    if (!isYes && !isNo) {
      return await respond(
        senderId,
        "SERVICE",
        "بس للتأكيد، هل كان عندك هوية من قبل؟ نعم أو لا."
      );
    }

    if (isNo) {
      const booking = isBookingFlow(context);

      if (booking && context.authToken) {
        const check = await hasUpcomingAppointmentForService(
          SERVICE_API_BASE_URL,
          "ISSUE_ID_FIRST_TIME",
          context.authToken
        );

        if (check.exists) {
          console.debug("⛔ [IDENTITY BOOKING BLOCKED] upcoming appointment exists");

          return await respond(
            senderId,
            "SERVICE",
            "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
          );
        }
      } else {
        console.debug("⚠️ [IDENTITY BOOKING CHECK] skipped", {
          reason: !booking ? "not booking flow" : "missing auth token",
        });
      }

      updateContext(senderId, {
        identityIssuanceStep: undefined,
        serviceId: "ISSUE_ID_FIRST_TIME",
        serviceName: "إصدار هوية لأول مرة",
        stage: booking ? "DATE" : "SERVICE",
        inquiryMode: "NONE",
      });

      if (!booking && context.inquiryType) {
        return { handled: false as const };
      }

      const message = booking
        ? `تمام، بدنا نحجز موعد لخدمة "إصدار هوية لأول مرة".احكيلي تاريخ الموعد: اليوم والشهر.`
        : context.inquiryType
          ? `تمام. خدمة إصدار هوية لأول مرة.`
          : `تمام. خدمة إصدار هوية لأول مرة.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

      return await respond(senderId, booking ? "DATE" : "SERVICE", message);
    }

    // YES → ask reason (ONLY in booking flow)
    if (isBookingFlow(context)) {
      updateContext(senderId, { identityIssuanceStep: "REASON" });

      return await respond(
        senderId,
        "SERVICE",
        "تمام، شو السبب؟ هل الهوية ضاعت، تالفة، أو بدك تعديل بيانات؟"
      );
    }
  }
  // Step: REASON
  if (context.identityIssuanceStep === "REASON") {
    const reason = detectIdentityIssuanceReason(text);
    if (!reason) {
      return await respond(
        senderId,
        "SERVICE",
        "بس للتأكيد، شو السبب؟ هل الهوية ضاعت، تالفة، أو بدك تعديل بيانات؟"
      );
    }

    let serviceId: string;
    if (reason === "LOST") serviceId = "ISSUE_ID_LOST";
    else if (reason === "DAMAGED") serviceId = "ISSUE_ID_DAMAGED";
    else serviceId = "ID_APPENDIX";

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
        console.debug("⛔ [IDENTITY BOOKING BLOCKED] upcoming appointment exists");

        return await respond(
          senderId,
          "SERVICE",
          "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
        );
      }
    } else {
      console.debug("⚠️ [IDENTITY BOOKING CHECK] skipped", {
        reason: !booking ? "not booking flow" : "missing auth token",
      });
    }

    updateContext(senderId, {
      identityIssuanceStep: undefined,
      serviceId,
      serviceName: serviceRes.service.canonicalName,
      stage: booking ? "DATE" : "SERVICE",
      inquiryMode: "NONE",
    });
    if (!booking && context.inquiryType === "DOCUMENTS") {
      return { handled: false as const };
    }

    const message = booking
      ? `تمام، بدنا نحجز موعد لخدمة "${serviceRes.service.canonicalName}".احكيلي تاريخ الموعد: اليوم والشهر.`
      : context.inquiryType
        ? `تمام. خدمة ${serviceRes.service.canonicalName}.`
        : `تمام. خدمة ${serviceRes.service.canonicalName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

    return await respond(senderId, booking ? "DATE" : "SERVICE", message);
  }

  // First-time issuance shortcut
  const FIRST_TIME_KEYWORDS = [
    "اول مرة", "أول مرة", "ما كان عندي", "ما كان عندي هوية",
    "ما معي هوية", "ما عندي هوية", "بدون هوية",
    "لسا ما طلعت", "لسه ما طلعت",
    "اصدار جديد", "إصدار جديد",
    "لأول مرة", "لاول مرة", "لاول مره",
  ];

  const isFirstTimeIssuance = (t: string) =>
    FIRST_TIME_KEYWORDS.some(k => t.includes(k));

  if (!context.identityIssuanceStep && isFirstTimeIssuance(text)) {
    const booking = isBookingFlow(context);
    if (booking && context.authToken) {
      const check = await hasUpcomingAppointmentForService(
        SERVICE_API_BASE_URL,
        "ISSUE_ID_FIRST_TIME",
        context.authToken
      );

      console.debug("🧪 [UPCOMING CHECK - FIRST TIME]", {
        lookingFor: "ISSUE_ID_FIRST_TIME",
      });

      if (check.exists) {
        console.debug("⛔ [IDENTITY BOOKING BLOCKED] upcoming appointment exists");

        return await respond(
          senderId,
          "SERVICE",
          "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
        );
      }
    } else {
      console.debug("⚠️ [IDENTITY BOOKING CHECK] skipped", {
        reason: !booking ? "not booking flow" : "missing auth token",
      });
    }

    updateContext(senderId, {
      identityIssuanceStep: undefined,
      serviceId: "ISSUE_ID_FIRST_TIME",
      serviceName: "إصدار هوية لأول مرة",
      stage: booking ? "DATE" : "SERVICE",
      inquiryMode: booking ? "NONE" : "WAITING_FOR_TYPE",
    });

    const message = booking
      ? `تمام، بدنا نحجز موعد لخدمة "إصدار هوية لأول مرة".احكيلي تاريخ الموعد: اليوم والشهر.`
      : context.inquiryType
        ? `تمام. خدمة إصدار هوية لأول مرة.`
        : `تمام. خدمة إصدار هوية لأول مرة.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

    return await respond(senderId, booking ? "DATE" : "SERVICE", message);
  }
  //  Generic identity issuance
  if (
    !context.identityIssuanceStep &&
    !detectIdentityIssuanceReason(text) &&
    !isFirstTimeIssuance(text) &&
    text.includes("هوية")
  ) {
    updateContext(senderId, { identityIssuanceStep: "HAS_PREVIOUS_ID" });

    return await respond(
      senderId,
      "SERVICE",
      "تمام، قبل ما نكمل: هل كان عندك هوية من قبل؟ نعم أو لا."
    );
  }

  return { handled: false as const };
}