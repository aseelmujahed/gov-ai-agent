// maritalStatus.flow.ts
import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { textToSpeech } from "../../../voice/textToSpeech";
import { hasUpcomingAppointmentForService } from "../appointments.client";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";

// ---------- Helpers ----------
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

function normalize(text: string): string {
  return (text ?? "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
}

function hasAny(text: string, keywords: string[]) {
  return keywords.some((k) => text.includes(normalize(k)));
}

// ---------- Detection ----------
type InquiryType = "PRICE" | "DOCUMENTS";

function detectInquiryType(text: string): InquiryType | null {
  const t = normalize(text);
  if (["كم", "قديش", "سعر", "رسوم", "تكلفه", "تكلفة"].some(w => t.includes(w))) return "PRICE";
  if (["اوراق", "مستندات", "وثائق", "شو لازم", "شو بدي اجيب"].some(w => t.includes(w))) return "DOCUMENTS";
  return null;
}

type MaritalType = "MARRIAGE" | "DIVORCE" | "WIDOW" | "ATTESTATION";

function detectMaritalType(text: string): MaritalType | null {
  const n = normalize(text);

  if (hasAny(n, ["لزواج", "للزواج", "الى زواج", "إلى زواج"])) {
    return "MARRIAGE";
  }

  if (hasAny(n, ["لطلاق", "للطلاق", "الى طلاق", "إلى طلاق"])) {
    return "DIVORCE";
  }

  const mentionsMarriage = hasAny(n, ["زواج", "متزوج", "عقد زواج"]);
  const mentionsDivorce = hasAny(n, ["طلاق", "مطلق"]);

  if (mentionsMarriage && !mentionsDivorce) return "MARRIAGE";
  if (mentionsDivorce && !mentionsMarriage) return "DIVORCE";

  if (hasAny(n, ["ارمل", "ارمله", "ترمل"])) return "WIDOW";
  if (hasAny(n, ["توثيق", "تصديق"])) return "ATTESTATION";

  return null;
}

type MaritalKind = "CITIZENS" | "MIXED";

function detectKind(text: string): MaritalKind | null {
  const n = normalize(text);

  if (hasAny(n, ["طرفين مواطنين", "اثنين مواطنين", "كلاهما مواطن", "مواطنين"])) return "CITIZENS";
  if (hasAny(n, ["احدهما مواطن", "واحد مواطن", "غير مواطن"])) return "MIXED";

  return null;
}

async function finalizeService(params: {
  senderId: string;
  context: any;
  SERVICE_API_BASE_URL: string;
  serviceId: string;
}) {
  const { senderId, SERVICE_API_BASE_URL, serviceId } = params;

  const ctxBefore = getContext(senderId);

  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
  if (!serviceRes?.service) {
    updateContext(senderId, {
      maritalStep: undefined,
      maritalType: undefined,
      maritalKind: undefined,
    });
    return await respond(senderId, "SERVICE", "صار في مشكلة وأنا بجيب معلومات الخدمة.");
  }

  const serviceName = serviceRes.service.canonicalName;

  // 1) ثبّت الخدمة أولاً (مهم عشان handleServiceInquiry يعرف شو الخدمة)
  updateContext(senderId, {
    serviceId,
    serviceName,
    maritalStep: undefined,
  });

  // 2) ✅ إذا المستخدم من البداية سأل مستندات/سعر → جاوبه فوراً + اسأله بدك حجز؟
  if (ctxBefore.inquiryType) {
    const q = ctxBefore.inquiryType === "DOCUMENTS" ? "المستندات" : "السعر";
    const inquiry = await handleServiceInquiry(senderId, q);

    if (inquiry?.handled && inquiry.response?.message) {
      const msg =
        `${inquiry.response.message}`;

      updateContext(senderId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
        lastBotMessage: msg,
        stage: "SERVICE",
      });

      return await respond(senderId, "SERVICE", msg);
    }

    // لو الاستفسار فشل لأي سبب
    updateContext(senderId, { inquiryType: undefined });
    return await respond(senderId, "SERVICE", "تمام. بس ما قدرت أجيب تفاصيل الاستفسار هسا.");
  }

  const bookingRequested = ctxBefore.afterIdentity === "BOOK_APPOINTMENT";

  // 3) Duplicate booking guard (للحجز فقط)
  if (bookingRequested && ctxBefore.authToken) {
    const check = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      ctxBefore.authToken
    );

    if (check.exists) {
      updateContext(senderId, {
        maritalStep: "ASK_TYPE",
        maritalType: undefined,
        maritalKind: undefined,
        serviceId: undefined,
        serviceName: undefined,
        stage: "SERVICE",
        inquiryMode: "NONE",
      });

      return await respond(
        senderId,
        "SERVICE",
        "عندك موعد قادم لهذه الخدمة بالفعل، وما بتقدر تحجز موعد ثاني."
      );
    }
  }

  // 4) inquiry-mode (بدون inquiryType من البداية)
  if (!bookingRequested) {
    return await respond(
      senderId,
      "SERVICE",
      `تمام. هاي خدمة "${serviceName}".\nبدك تعرف السعر ولا المستندات المطلوبة؟`
    );
  }

  // 5) booking-mode
  // ✅ Clear marital flow state to allow booking agent to handle DATE/TIME
  updateContext(senderId, {
    stage: "DATE",
    inquiryMode: "NONE",
    maritalStep: undefined,
    maritalType: undefined,
    maritalKind: undefined
  });
  return await respond(
    senderId,
    "DATE",
    `تمام، بدنا نحجز موعد لخدمة "${serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`
  );
}

export type FlowResult =
  | {
    handled: true;
    response: {
      ok: boolean;
      sessionId: string;
      stage: string;
      message: string;
      audioBase64: string;
    };
  }
  | {
    handled: false;
  };

// ---------- Main Flow ----------
export async function handleMaritalStatusFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<FlowResult> {

  if (context.stage === "IDENTITY") return { handled: false };
  if (["DATE", "TIME", "CONFIRM"].includes(context.stage)) return { handled: false };

  if (!context.maritalStep) {
    const n = normalize(text);
    const hasMaritalKeyword = [
      "حالة اجتماعية",
      "زواج",
      "طلاق",
      "ارمل",
      "ارمله",
      "توثيق"
    ].some(k => n.includes(normalize(k)));

    if (!hasMaritalKeyword) {
      return { handled: false };
    }
  }

  // 🚪 Identity-style exit: deny after inquiry
  if (
    context.serviceId &&
    context.inquiryType &&
    context.intent === "deny"
  ) {
    // لا نمسك هذا input داخل الفلو
    return { handled: false };
  }

  if (!context.inquiryType) {
    const inferred = detectInquiryType(text);
    if (inferred) {
      updateContext(senderId, {
        inquiryType: inferred,
        inquiryMode: "NONE"
      });
      context = getContext(senderId);
    }
  }

  let step = context.maritalStep;

  if (!step) {
    updateContext(senderId, { maritalStep: "ASK_TYPE", stage: "SERVICE" });
    step = "ASK_TYPE";
  }

  // STEP: TYPE
  if (step === "ASK_TYPE") {
    const type = detectMaritalType(text);
    if (!type) {
      return await respond(
        senderId,
        "SERVICE",
        "بدك تغيير حالة اجتماعية.\nهل (زواج)، (طلاق)، (أرمل) ولا (توثيق)؟"
      );
    }

    updateContext(senderId, {
      maritalType: type,
      maritalStep: type === "MARRIAGE" || type === "DIVORCE" ? "ASK_KIND" : undefined,
    });
    context = getContext(senderId);


    if (type === "MARRIAGE" || type === "DIVORCE") {
      return await respond(
        senderId,
        "SERVICE",
        "تمام. الطرفين مواطنين ولا أحدهما مواطن؟"
      );
    }

    return await finalizeService({
      senderId,
      context,
      SERVICE_API_BASE_URL,
      serviceId:
        type === "WIDOW"
          ? "MARITAL_STATUS_WIDOW"
          : "MARRIAGE_DIVORCE_ATTESTATION",
    });
  }

  // STEP: KIND
  if (step === "ASK_KIND") {
    const kind = detectKind(text);
    if (!kind) {
      return await respond(
        senderId,
        "SERVICE",
        "للتأكيد: الطرفين مواطنين ولا أحدهما مواطن؟"
      );
    }

    updateContext(senderId, { maritalKind: kind });
    context = getContext(senderId);
    const type = context.maritalType as MaritalType;

    const serviceId =
      type === "MARRIAGE"
        ? kind === "CITIZENS"
          ? "MARITAL_STATUS_CITIZENS"
          : "MARITAL_STATUS_MIXED"
        : kind === "CITIZENS"
          ? "CHANGE_MARITAL_STATUS_DIVORCE_CITIZENS"
          : "CHANGE_MARITAL_STATUS_DIVORCE_ONE_CITIZEN";

    context = getContext(senderId);

    return await finalizeService({
      senderId,
      context,
      SERVICE_API_BASE_URL,
      serviceId,
    });
  }

  return { handled: false };
}