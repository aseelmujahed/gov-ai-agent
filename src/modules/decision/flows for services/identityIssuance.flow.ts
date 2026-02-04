import { getContext, updateContext, ConversationStage } from "../conversation.state";
import { detectIdentityIssuanceReason, normalize } from "../identityIssuance.matcher";
import { fetchServiceById } from "../service.api";
import { textToSpeech } from "../../../voice/textToSpeech";
import { hasUpcomingAppointmentForService } from "../appointments.client";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";

// Helper: unified response with audio
async function respond(
  senderId: string,
  stage: string,
  message: string
) {
  const audio = await textToSpeech(message);

  updateContext(senderId, { lastBotMessage: message, stage: stage as ConversationStage });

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

async function finalizeIdentityService(params: {
  senderId: string;
  context: any;
  SERVICE_API_BASE_URL: string;
  serviceId: string;
}) {
  const { senderId, context, SERVICE_API_BASE_URL, serviceId } = params;

  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
  if (!serviceRes?.service) {
    return await respond(senderId, "SERVICE", "صار في مشكلة وأنا بجيب معلومات الخدمة.");
  }

  const serviceName = serviceRes.service.canonicalName;
  const booking = (
    context.intent === "BOOK_APPOINTMENT" ||
    context.afterIdentity === "BOOK_APPOINTMENT"
  );

  updateContext(senderId, {
    identityIssuanceStep: undefined,
    serviceId,
    serviceName,
    stage: booking ? "DATE" : "SERVICE",
    inquiryMode: booking ? "NONE" : (context.inquiryType ? "NONE" : "WAITING_FOR_TYPE"),
  });

  // 1) Proactive Inquiry
  if (!booking && context.inquiryType) {
    const q = context.inquiryType === "BOTH" ? "المستندات والسعر" :
      (context.inquiryType === "DOCUMENTS" ? "المستندات" : "السعر");

    const inquiry = await handleServiceInquiry(senderId, q);
    if (inquiry.handled) {
      return { handled: true as const, response: inquiry.response };
    }
  }

  // 2) Booking Mode Duplicate Check
  if (booking && context.authToken) {
    const check = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      context.authToken
    );

    if (check.exists) {
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        afterIdentity: undefined,
      });

      return await respond(
        senderId,
        "SERVICE",
        "لديك موعد قادم لهذه الخدمة بالفعل، ولا يمكنك الحجز مرة أخرى."
      );
    }
  }

  // 3) Default Responses
  const message = booking
    ? ` لحجز خدمة ${serviceName} احكيلي التاريخ (مثال : عشرة واحد) `
    : `تمام. خدمة ${serviceName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

  return await respond(senderId, booking ? "DATE" : "SERVICE", message);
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


  function isGenericChange(text: string): boolean {
    const t = text.trim();
    const genericPhrases = [
      "تغيير الهوية",
      "تغيير هوية",
      "بدي اغير الهوية",
      "شو المستندات لتغيير الهوية",
    ];
    return genericPhrases.some(p => t.includes(p));
  }

  const FIRST_TIME_KEYWORDS = [
    "اول مرة", "أول مرة", "ما كان عندي", "ما كان عندي هوية",
    "ما معي هوية", "ما عندي هوية", "بدون هوية",
    "لسا ما طلعت", "لسه ما طلعت",
    "اصدار جديد", "إصدار جديد",
    "لأول مرة", "لاول مرة", "لاول مره",
  ];

  const isFirstTimeIssuance = (t: string) =>
    FIRST_TIME_KEYWORDS.some(k => t.includes(k));

  const t = text.trim();

  // 🚫 Guard: If user mentions other services (License, Passport, etc.) and NOT "Identity"
  // Skip this flow to allow other specialized tools (like DrivingLicenseReplacementTool) to handle it.
  const nText = normalize(text);
  const isIdentityRelated = nText.includes("هويه");
  const isOtherServiceMentioned =
    nText.includes("رخصه") ||
    nText.includes("سياقه") ||
    nText.includes("قياده") ||
    nText.includes("جواز") ||
    nText.includes("مولود") ||
    nText.includes("وفاه") ||
    nText.includes("زواج") ||
    nText.includes("طلاق");

  if (!isIdentityRelated && isOtherServiceMentioned && !context.identityIssuanceStep) {
    return { handled: false as const };
  }

  // Remember inquiry type early
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  // 🟡 Generic identity change → ask for specific reason (NO service binding)
  if (!context.identityIssuanceStep && isGenericChange(text)) {
    updateContext(senderId, { identityIssuanceStep: "REASON" });
    return await respond(
      senderId,
      "SERVICE",
      "تمام. تغيير الهوية ممكن يكون لسببين: تالفة أو تعديل بيانات. شو السبب؟"
    );
  }

  // Shortcut: reason mentioned directly
  if (!context.identityIssuanceStep) {
    if (isIdentityRelated) {
      const reason = detectIdentityIssuanceReason(text);
      // 🚫 UPDATE is NOT a valid shortcut if text is generic
      if (reason && !(reason === "UPDATE" && isGenericChange(text))) {
        let sid: string;
        if (reason === "LOST") sid = "ISSUE_ID_LOST";
        else if (reason === "DAMAGED") sid = "ISSUE_ID_DAMAGED";
        else sid = "ID_APPENDIX";

        return await finalizeIdentityService({
          senderId,
          context,
          SERVICE_API_BASE_URL,
          serviceId: sid,
        });
      }
    }
  }

  // 🔵 RENEW ID shortcut (تجديد هوية)
  const isRenewIdentity =
    text.includes("تجديد") ||
    text.includes("منتهية") ||
    text.includes("انتهت");

  if (!context.identityIssuanceStep && isRenewIdentity) {
    updateContext(senderId, { identityIssuanceStep: "REASON" });
    return await respond(
      senderId,
      "SERVICE",
      "تمام. تجديد الهوية ممكن يكون لعدة أسباب. شو السبب؟ الهوية ضاعت، الهوية تالفة، ولا بدك تعديل بيانات؟"
    );
  }

  // Step: HAS_PREVIOUS_ID
  if (context.identityIssuanceStep === "HAS_PREVIOUS_ID") {
    const normalized = normalize(text);
    const yesWords = ["نعم", "اه", "آه", "ايوه", "كان", "كانت", "عندي", "سبق"];
    const noWords = ["لا", "لأ", "اول مرة", "أول مرة", "ما", "ما كان", "ما كانت", "ما عندي", "مش"];

    const isYes = yesWords.some(w => normalized.includes(w));
    const isNo = noWords.some(w => normalized.includes(w));

    if (!isYes && !isNo) {
      return await respond(senderId, "SERVICE", "بس للتأكيد، هل كان عندك هوية من قبل؟ نعم أو لا.");
    }

    if (isNo) {
      return await finalizeIdentityService({
        senderId,
        context,
        SERVICE_API_BASE_URL,
        serviceId: "ISSUE_ID_FIRST_TIME",
      });
    }

    if (isYes) {
      updateContext(senderId, { identityIssuanceStep: "REASON" });
      return await respond(senderId, "SERVICE", "تمام، شو السبب؟ هل الهوية ضاعت، تالفة، أو بدك تعديل بيانات؟");
    }
  }

  // Step: REASON
  if (context.identityIssuanceStep === "REASON") {
    const reason = detectIdentityIssuanceReason(text);
    if (!reason) {
      return await respond(senderId, "SERVICE", "بس للتأكيد، شو السبب؟ هل الهوية ضاعت، تالفة، أو بدك تعديل بيانات؟");
    }

    let sid: string;
    if (reason === "LOST") sid = "ISSUE_ID_LOST";
    else if (reason === "DAMAGED") sid = "ISSUE_ID_DAMAGED";
    else sid = "ID_APPENDIX";

    return await finalizeIdentityService({
      senderId,
      context,
      SERVICE_API_BASE_URL,
      serviceId: sid,
    });
  }

  // First-time issuance shortcut
  // ⚠️ Only trigger if the query is specifically about Identity
  if (!context.identityIssuanceStep && isFirstTimeIssuance(t) && isIdentityRelated) {
    return await finalizeIdentityService({
      senderId,
      context,
      SERVICE_API_BASE_URL,
      serviceId: "ISSUE_ID_FIRST_TIME",
    });
  }

  // Generic identity issuance
  if (
    !context.identityIssuanceStep &&
    !detectIdentityIssuanceReason(text) &&
    !isFirstTimeIssuance(text) &&
    isIdentityRelated
  ) {
    updateContext(senderId, { identityIssuanceStep: "HAS_PREVIOUS_ID" });
    return await respond(senderId, "SERVICE", "تمام، قبل ما نكمل: هل كان عندك هوية من قبل؟ نعم أو لا.");
  }

  return { handled: false as const };
}