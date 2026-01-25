import { getContext, updateContext } from "../conversation.state";
import { detectIdentityIssuanceReason } from "../identityIssuance.matcher";
import { fetchServiceById } from "../service.api";

export async function handleIdentityIssuanceFlow(senderId: string, text: string, context: any, SERVICE_API_BASE_URL: string) {
  // Skip if in IDENTITY stage (user is verifying identity, not inquiring about identity issuance)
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
  // 🔹 Remember inquiry type early (PRICE / DOCUMENTS) if user already asked
  if (!context.inquiryType) {
    const inferred = detectInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" }; // keep local in sync
    }
  }

  // 🔹 Smart shortcut: reason already mentioned (lost / damaged / update)
  if (!context.identityIssuanceStep) {
    const reason = detectIdentityIssuanceReason(text);

    if (reason) {
      let serviceId: string;
      if (reason === "LOST") serviceId = "ISSUE_ID_LOST";
      else if (reason === "DAMAGED") serviceId = "ISSUE_ID_DAMAGED";
      else serviceId = "ID_APPENDIX";

      const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
      if (!serviceRes?.service) {
        const message = "صار في مشكلة وأنا بجيب معلومات الخدمة.";
        updateContext(senderId, { lastBotMessage: message });
        return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
      }

      updateContext(senderId, {
        identityIssuanceStep: undefined,
        serviceId,
        serviceName: serviceRes.service.canonicalName,
        stage: "SERVICE",
        inquiryMode: context.inquiryType ? "NONE" : "WAITING_FOR_TYPE"
      });
      context = getContext(senderId);
      if (context.inquiryType) {
        return { handled: false as const };
      }

    }
  }

  // Step: HAS_PREVIOUS_ID
  if (context.identityIssuanceStep === "HAS_PREVIOUS_ID") {
    const normalized = text.trim();
    const yesWords = ["نعم", "آه", "اه", "كان", "كانت", "ايوه"];
    const noWords = ["لا", "أول مرة", "اول مرة", "ما", "ما كان", "ما عندي"];

    const isYes = yesWords.some((w) => normalized.includes(w));
    const isNo = noWords.some((w) => normalized.includes(w));

    if (!isYes && !isNo) {
      const message = "بس للتأكيد، هل كان عندك هوية من قبل؟ نعم أو لا.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    if (isNo) {
      const booking = isBookingFlow(context);

      updateContext(senderId, {
        identityIssuanceStep: undefined,
        serviceName: "إصدار هوية لأول مرة",
        serviceId: "ISSUE_ID_FIRST_TIME",
        stage: booking ? "DATE" : "SERVICE",
        inquiryMode: booking ? "NONE" : "NONE", // مهم
      });

      // ✅ If user already asked PRICE/DOCUMENTS earlier, answer directly
      if (!booking && context.inquiryType) {
        return { handled: false as const };
      }
      context = getContext(senderId);

      const message = booking
        ? `تمام، بدنا نحجز موعد لخدمة "إصدار هوية لأول مرة".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
        : context.inquiryType
          ? `تمام. خدمة إصدار هوية لأول مرة.`
          : `تمام. خدمة إصدار هوية لأول مرة.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

      updateContext(senderId, { lastBotMessage: message });

      return {
        handled: true,
        response: { ok: true, sessionId: senderId, stage: booking ? "DATE" : "SERVICE", message }
      };
    }

    // isYes
    updateContext(senderId, { identityIssuanceStep: "REASON" });
    const message = `تمام. شو السبب؟\nضاعت الهوية؟ تالفة؟ ولا بدك تعديل بيانات؟`;
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
  }

  // Step: REASON
  if (context.identityIssuanceStep === "REASON") {
    const reason = detectIdentityIssuanceReason(text);
    if (!reason) {
      const message = "بس للتأكيد، شو السبب؟ ضاعت، تالفة، ولا تعديل بيانات؟";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    let serviceId: string;
    if (reason === "LOST") serviceId = "ISSUE_ID_LOST";
    else if (reason === "DAMAGED") serviceId = "ISSUE_ID_DAMAGED";
    else serviceId = "ID_APPENDIX";

    const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
    if (!serviceRes?.service) {
      const message = "صار في مشكلة وأنا بجيب معلومات الخدمة.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    const booking = isBookingFlow(context);

    updateContext(senderId, {
      identityIssuanceStep: undefined,
      serviceId,
      serviceName: serviceRes.service.canonicalName,
      stage: booking ? "DATE" : "SERVICE",
      inquiryMode: booking ? "NONE" : "WAITING_FOR_TYPE",
    });
    context = getContext(senderId);

    const message = booking
      ? `تمام، بدنا نحجز موعد لخدمة "${serviceRes.service.canonicalName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
      : context.inquiryType
        ? `تمام. خدمة ${serviceRes.service.canonicalName}.`
        : `تمام. خدمة ${serviceRes.service.canonicalName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;

    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, sessionId: senderId, stage: booking ? "DATE" : "SERVICE", message } };

  }

  const FIRST_TIME_KEYWORDS = [
    "اول مرة",
    "أول مرة",
    "ما كان عندي",
    "ما كان عندي هوية",
    "ما معي هوية",
    "ما عندي هوية",
    "بدون هوية",
    "لسا ما طلعت",
    "لسه ما طلعت",
    "اصدار جديد",
    "إصدار جديد",
    "لاول مرة",
    "لاول مره",
    "لأول مرة",
    "بدون هوية من قبل",
    "ما عندي هوية من قبل",
  ];
  function isFirstTimeIssuance(text: string): boolean {
    const normalized = text.trim();
    return FIRST_TIME_KEYWORDS.some(k => normalized.includes(k));
  }

  // 🔹 First-time issuance shortcut (explicit)
if (
  !context.identityIssuanceStep &&
  isFirstTimeIssuance(text)
) {
  const booking = isBookingFlow(context);

  updateContext(senderId, {
    identityIssuanceStep: undefined,
    serviceId: "ISSUE_ID_FIRST_TIME",
    serviceName: "إصدار هوية لأول مرة",
    stage: booking ? "DATE" : "SERVICE",
    inquiryMode: booking ? "NONE" : "WAITING_FOR_TYPE",
  });

  context = getContext(senderId);

  const message = booking
    ? `تمام، بدنا نحجز موعد لخدمة "إصدار هوية لأول مرة".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
    : `تمام. خدمة إصدار هوية لأول مرة.`;

  updateContext(senderId, { lastBotMessage: message });

  return {
    handled: true,
    response: {
      ok: true,
      sessionId: senderId,
      stage: booking ? "DATE" : "SERVICE",
      message,
    },
  };
}

  // 🔹 Generic identity issuance (no reason mentioned yet)
  if (!context.identityIssuanceStep && !detectIdentityIssuanceReason(text) && !isFirstTimeIssuance(text) && text.includes("هوية")) {
    updateContext(senderId, {
      identityIssuanceStep: "HAS_PREVIOUS_ID"
    });

    const message =
      "تمام، قبل ما نكمل: هل كان عندك هوية من قبل؟ نعم أو لا.";

    updateContext(senderId, { lastBotMessage: message });

    return {
      handled: true,
      response: {
        ok: true,
        sessionId: senderId,
        stage: "SERVICE",
        message
      }
    };
  }

  return { handled: false as const };
}