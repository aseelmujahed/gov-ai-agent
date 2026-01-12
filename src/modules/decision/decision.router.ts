import { Router } from "express";
import { AzureEmbeddingProvider } from "../semantic/azureEmbeddingProvider";
import { semanticSearchServices } from "../semantic/semanticSearch";
import { getContext, updateContext } from "./conversation.state";
import { handleServiceInquiry } from "./serviceInquiry.handler";
import { parseInquiryType } from "./inquiry.parser";
import { handleBookingFlow } from "./bookingFlow.handler";
import { decideAndRoute } from "./decideAndRoute";
import { handleIdentityFlow } from "./flows/identity.flow";
import { handleIdentityIssuanceFlow } from "./flows/identityIssuance.flow";
import { handleModifyAppointmentFlow, startModifyAppointment } from "./flows/modifyAppointment.flow";
import {
  handleCancelAppointmentFlow,
  startCancelAppointment,
} from "./flows/cancelAppointment.flow";
import { parseIntent } from "../rasa/rasa.client";
import { detectIdentityIssuanceReason } from "./identityIssuance.matcher";
import { parseConfirmation } from "./confirm.parser";
import { hasUpcomingAppointmentForService } from "./appointments.client";
import { handleBirthRegistrationFlow } from "./flows/birthRegistration.flow";
import { handleDeathRegistrationFlow } from "./flows/deathRegistration.flow";
import { handleMaritalStatusFlow } from "./flows/maritalStatus.flow";
import { handleCertificatesFlow } from "./flows/certificates.flow";
import { handleRestoreCitizenshipFlow } from "./flows/restoreCitizenship.flow";
import { handleDrivingLicenseReplacementFlow } from "./flows/drivingLicenseReplacement.flow";
import crypto from "crypto";
import { textToSpeech } from "../../voice/textToSpeech";
import { isBookIntent } from "./book.detector";
import { isModifyIntent } from "./modify.detector";
import { isCancelIntent } from "./cancel.detector";



const SERVICE_API_BASE_URL = "http://localhost:4000";
const router = Router();
const embeddingProvider = new AzureEmbeddingProvider();

function newSessionId(): string {
  return "vs_" + crypto.randomBytes(12).toString("hex");
}

router.post("/auth/sync", async (req, res) => {
  const { sessionId, authToken } = req.body;

  console.log("🔐 [DECISION] /auth/sync HIT", {
    sessionId,
    hasToken: !!authToken,
  });

  if (!sessionId || typeof sessionId !== "string") {
    return res.status(400).json({ ok: false, error: "sessionId is required" });
  }

  if (!authToken || typeof authToken !== "string") {
    return res.status(400).json({ ok: false, error: "authToken is required" });
  }

  const before = getContext(sessionId);

  console.log("🔍 [AUTH SYNC] CONTEXT BEFORE", {
    sessionId,
    stage: before.stage,
    afterIdentity: before.afterIdentity,
    hadAuth: !!before.authToken,
    modifyFlow: before.modifyFlow?.step,
    cancelFlow: before.cancelFlow?.step,
  });

  // ✅ فقط نثبّت التوكن (بدون فرض stage)
  updateContext(sessionId, {
    authToken,
  });

  const context = getContext(sessionId);

  console.log("🔍 [AUTH SYNC] CONTEXT AFTER", {
    sessionId,
    stage: context.stage,
    afterIdentity: context.afterIdentity,
    hasAuth: !!context.authToken,
  });

  // ✅ نكمّل حسب السيناريو الأصلي
  if (context.afterIdentity === "BOOK_APPOINTMENT") {
    updateContext(sessionId, { stage: "SERVICE" });
    const message = "تمام. احكيلي أي خدمة بدك تحجز؟";
    updateContext(sessionId, { lastBotMessage: message });

    const audio = await textToSpeech(message);

    return res.json({
      ok: true,
      sessionId,
      stage: "SERVICE",
      message,
      audioBase64: audio.toString("base64"),
    });

  }
  
if (context.afterIdentity === "MODIFY_APPOINTMENT") {
  // ✅ بعد تثبيت التوكن، نفّذ startModifyAppointment
  const fresh = getContext(sessionId); // فيه authToken الآن
  const response = await startModifyAppointment(sessionId, fresh, SERVICE_API_BASE_URL);

  // مهم: خلي lastBotMessage محدث
  updateContext(sessionId, { lastBotMessage: response.message });

  const audio = await textToSpeech(response.message);
  return res.json({
    ...response,
    sessionId,
    audioBase64: audio.toString("base64"),
  });
}

if (context.afterIdentity === "CANCEL_APPOINTMENT") {
  const fresh = getContext(sessionId);
  const response = await startCancelAppointment(sessionId, fresh, SERVICE_API_BASE_URL);
  updateContext(sessionId, { lastBotMessage: response.message });

  const audio = await textToSpeech(response.message);
  return res.json({
    ...response,
    sessionId,
    audioBase64: audio.toString("base64"),
  });
}


  if (context.afterIdentity === "CANCEL_APPOINTMENT") {
    updateContext(sessionId, { stage: "SERVICE" });

    const message = "تمام. أي موعد بدك تلغيه؟";
    updateContext(sessionId, { lastBotMessage: message });
    const audio = await textToSpeech(message);


    return res.json({
      ok: true,
      sessionId,
      stage: "SERVICE",
      message,
      audioBase64: audio.toString("base64"),
    });
  }

  // 🟡 fallback (لازم نعرف ليش وصلنا له)
  console.warn("⚠️ [AUTH SYNC] FALLBACK TRIGGERED", {
    sessionId,
    context,
  });

  updateContext(sessionId, { stage: "SERVICE" });

  const message = "تمام، شو حابة نعمل؟ (حجز / تعديل / إلغاء)";
  updateContext(sessionId, { lastBotMessage: message });
  const audio = await textToSpeech(message);
  return res.json({
    ok: true,
    sessionId,
    stage: "SERVICE",
    message,
    audioBase64: audio.toString("base64"),
  });
});

router.post("/next", async (req, res) => {
  try {
    const rawSenderId = req.body.senderId ?? "default-user";
    const { text } = req.body;
    if (!req.body.sessionId || typeof req.body.sessionId !== "string") {
      return res.status(400).json({
        ok: false,
        error: "sessionId is required",
      });
    }

    const sessionId = req.body.sessionId.trim();

    // ✅ Use sessionId as the conversation key everywhere (minimal change)
    const senderId = sessionId;
    let context = getContext(senderId);

    console.log("CTX AT START", JSON.stringify(context, null, 2));

    const reply = (payload: any) => res.json({ ...payload, sessionId });

    console.log("🧠 DECISION CONTEXT FULL", {
      sessionId,
      stage: context.stage,
      hasAuthToken: !!context.authToken,
      afterIdentity: context.afterIdentity,
      serviceId: context.serviceId,
    });

    console.log("📥 DECISION INPUT", {
      text,
      sessionId,
    });

    if (!text || typeof text !== "string") {
      return res.status(400).json({ ok: false, error: "text is required" });
    }

    // 1) Repeat
    const repeatWords = ["عيد", "عيدي", "كرر", "ما سمعت", "اعيدي"];
    if (repeatWords.some((w) => text.includes(w))) {
      if (context.lastBotMessage) return reply({ ok: true, stage: context.stage, message: context.lastBotMessage });
      const message = "تمام، شو بدك أعيد بالضبط؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: context.stage ?? "SERVICE", message });
    }
// ✅ STAGE-FIRST: أثناء DATE/TIME/CONFIRM ممنوع أي Flow ثاني يلمس الرسالة
context = getContext(senderId);

if (context.stage === "DATE" || context.stage === "TIME" || context.stage === "CONFIRM") {
  // Priority: if modify flow is active, let it handle the message first
  if (context.modifyFlow?.step && context.afterIdentity !== "BOOK_APPOINTMENT") {
    const modifyStep = await handleModifyAppointmentFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (modifyStep.handled) return res.json(modifyStep.response);
  }

  // Next priority: if cancel flow is active, let it handle the message (confirmation for cancel)
  if (context.cancelFlow?.step) {
    const cancelStep = await handleCancelAppointmentFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (cancelStep.handled) return res.json(cancelStep.response);
  }

  const bookingResult = await handleBookingFlow(senderId, text);
  if (bookingResult.handled) return res.json(bookingResult.response);

  const message = "تمام، ممكن تكتب التاريخ/الساعة بشكل أوضح؟";
  updateContext(senderId, { lastBotMessage: message });
  return reply({ ok: true, stage: context.stage, message });
}
context = getContext(senderId);

    
    let rasa: { name: string; confidence: number } | undefined;
    

// 0) GLOBAL SWITCHES (قبل skipRasa)
if (isCancelIntent(text)) {
  // إذا عندك توكن: بلّش إلغاء مباشرة، إذا لا: روح IDENTITY
  updateContext(senderId, {
    stage: "IDENTITY",
    afterIdentity: "CANCEL_APPOINTMENT",
    modifyFlow: undefined,
    cancelFlow: undefined,
    serviceId: undefined,
    serviceName: undefined,
    bookingPrompt: undefined,
    inquiryMode: undefined,
    inquiryType: undefined,
  });

  const message = "لإلغاء موعد بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
  updateContext(senderId, { lastBotMessage: message });
  return reply({ ok: true, stage: "IDENTITY", message });
}

if (isModifyIntent(text)) {
  updateContext(senderId, {
    stage: "IDENTITY",
    afterIdentity: "MODIFY_APPOINTMENT",
    modifyFlow: undefined,
    cancelFlow: undefined,
    serviceId: undefined,
    serviceName: undefined,
    bookingPrompt: undefined,
    inquiryMode: undefined,
    inquiryType: undefined,
  });

  const message = "لتعديل موعدك، بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
  updateContext(senderId, { lastBotMessage: message });
  return reply({ ok: true, stage: "IDENTITY", message });
}

if (isBookIntent(text)) {
  // ✅ إذا المستخدم already authenticated: اسأله عن الخدمة مباشرة
  const fresh = getContext(senderId);
  if (fresh.authToken) {
    updateContext(senderId, {
      stage: "SERVICE",
      afterIdentity: "BOOK_APPOINTMENT",
      modifyFlow: undefined,
      cancelFlow: undefined,
      serviceId: undefined,
      serviceName: undefined,
      bookingPrompt: undefined,
      inquiryMode: undefined,
      inquiryType: undefined,
    });

    const message = "تمام احكيلي أي خدمة بدك تحجز؟";
    updateContext(senderId, { lastBotMessage: message });
    return reply({ ok: true, stage: "SERVICE", message });
  }

  // ❌ مش authenticated: روح هوية
  updateContext(senderId, {
    stage: "IDENTITY",
    afterIdentity: "BOOK_APPOINTMENT",
    modifyFlow: undefined,
    cancelFlow: undefined,
  });

  const message = "لحجز موعد بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
  updateContext(senderId, { lastBotMessage: message });
  return reply({ ok: true, stage: "IDENTITY", message });
}
    // 🔒 Skip Rasa during structured flows (identity verification, service selection, date/time/confirm)
    // Allow Rasa for intent detection when not in structured input flows
    const skipRasa =
      context.stage === "IDENTITY" || // Identity verification expects structured input
      context.stage === "DATE" || // Date input is structured
      context.stage === "TIME" || // Time input is structured
      context.stage === "CONFIRM" || // Confirmation is structured
      (context.stage === "SERVICE" && !context.serviceId && context.afterIdentity === "BOOK_APPOINTMENT") || // Service selection after identity flow (before or after auth)
      (context.stage === "SERVICE" && !context.serviceId && context.authToken && !context.inquiryMode && !(text.includes("عدل") || text.includes("للغي") || text.includes("modify") || text.includes("cancel") || text.includes("حجز") || text.includes("book"))); // Service selection after authentication (booking flow), but allow for modify/cancel/book intents

    if (!skipRasa) {
      rasa = await parseIntent(text);
      console.log("RASA INTENT =", rasa.name, rasa.confidence);
    }

    // 2) Identity issuance special flow
    context = getContext(senderId);
    const identityIssuance = await handleIdentityIssuanceFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (identityIssuance.handled) return res.json(identityIssuance.response);

 context = getContext(senderId);

// ✅ PRIORITY: If the system previously asked PRICE/DOCUMENTS, handle that straight away
if (context.stage === "SERVICE" && context.inquiryMode === "WAITING_FOR_TYPE") {
  const inquiryResult = await handleServiceInquiry(senderId, text);
  if (inquiryResult.handled) return res.json(inquiryResult.response);
}

if (context.stage === "SERVICE") {
  // Prioritize any already-active flow to avoid greedy direct parsers (e.g., birth's direct parse)
  // If death flow is in-progress, run it first; otherwise run birth first as before.
  if (context.deathStep) {
    const death = await handleDeathRegistrationFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (death.handled) return res.json(death.response);

    // Fall back to birth flow if death didn't handle the message
    const birth = await handleBirthRegistrationFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (birth.handled) return res.json(birth.response);
  } else {
    const birth = await handleBirthRegistrationFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (birth.handled) return res.json(birth.response);

    const death = await handleDeathRegistrationFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (death.handled) return res.json(death.response);
  }
}


    context = getContext(senderId);
    const marital = await handleMaritalStatusFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (marital.handled) return res.json(marital.response);

    context = getContext(senderId);
    const cert = await handleCertificatesFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (cert.handled) return res.json(cert.response);

    context = getContext(senderId);
    const restore = await handleRestoreCitizenshipFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (restore.handled) return res.json(restore.response);

    context = getContext(senderId);
    const dl = await handleDrivingLicenseReplacementFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (dl.handled) return res.json(dl.response);

if (context.modifyFlow?.step && context.afterIdentity !== "BOOK_APPOINTMENT") {
  const modifyStep = await handleModifyAppointmentFlow(
    senderId,
    text,
    context,
    SERVICE_API_BASE_URL
  );
  if (modifyStep.handled) return res.json(modifyStep.response);
}


    // Cancel flow ongoing
    if (context.cancelFlow?.step) {
      const cancelStep = await handleCancelAppointmentFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );
      if (cancelStep.handled) return res.json(cancelStep.response);
    }

    // 4) Identity stage
    // Also check if input looks like ID and we're in booking flow but stage got reset
    const numericText = text.replace(/\D/g, "");
    const looksLikeId = numericText.length >= 8;
    if (looksLikeId && context.afterIdentity === "BOOK_APPOINTMENT" && !context.authToken && context.stage !== "IDENTITY") {
      // Restore IDENTITY stage if we're expecting ID in booking flow
      updateContext(senderId, { stage: "IDENTITY" });
      context = getContext(senderId); // Refresh context
    }

    const identity = await handleIdentityFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (identity.handled) return res.json(identity.response);

    // 🔒 BOOKING FLOW — Handle service selection and booking steps (DATE, TIME, CONFIRM)
    // if (context.authToken && context.serviceId) {
    //   // User is authenticated and has selected a service - handle booking flow steps
    //   const bookingResult = await handleBookingFlow(senderId, text);
    //   if (bookingResult.handled) {
    //     return res.json(bookingResult.response);
    //   }
    // }

    // 🔒 SERVICE SELECTION MODE — اختيار الخدمة فقط
    // Handle service selection when:
    // 1. After identity flow (afterIdentity === "BOOK_APPOINTMENT"), OR
    // 2. After authentication and in SERVICE stage without serviceId (booking flow)
    if (
      context.stage === "SERVICE" &&
      !context.serviceId &&
      (context.afterIdentity === "BOOK_APPOINTMENT" || (context.authToken && (context.inquiryMode === "NONE" || !context.inquiryMode)
      )) &&
      !(text.includes("عدل") || text.includes("للغي") || text.includes("modify") || text.includes("cancel") || text.includes("حجز") || text.includes("book"))
    ) {
      const bookingResult = await handleBookingFlow(senderId, text);
      if (bookingResult.handled) {
        return res.json(bookingResult.response);
      }

      // لو ما قدر يحدد خدمة
      const message = "ممكن تحكيلي اسم الخدمة مرة ثانية لو سمحتي؟";
      updateContext(senderId, { lastBotMessage: message });
      return reply({ ok: true, stage: "IDENTITY", message });
    }
    // Inquiry فقط إذا النظام طلبه
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      context.inquiryMode === "WAITING_FOR_TYPE"
    ) {
      const inquiryResult = await handleServiceInquiry(senderId, text);
      if (inquiryResult.handled) return res.json(inquiryResult.response);
    }

    // Refresh context before checking booking confirmation
    context = getContext(senderId);

    // Handle booking confirmation after inquiry - PRIORITY CHECK
    // If we're waiting for confirmation and Rasa detected affirm/yes OR text contains "نعم", handle it directly
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      context.bookingPrompt === "WAITING_CONFIRM" &&
      (rasa?.name === "affirm" || rasa?.name === "yes" || text.trim().toLowerCase().includes("نعم"))
    ) {
      console.log("Handling booking confirmation - affirm/yes detected:", {
        stage: context.stage,
        serviceId: context.serviceId,
        bookingPrompt: context.bookingPrompt,
        rasaIntent: rasa?.name,
        text
      });

      // If user is not authenticated, start identity verification flow
      if (!context.authToken) {
        updateContext(senderId, {
          stage: "IDENTITY",
          afterIdentity: "BOOK_APPOINTMENT",
          bookingPrompt: undefined,
        });
        const message = "لحجز موعد بدنا نتحقق من هويتك.إحكيلي رقم هويتك.";
        updateContext(senderId, { lastBotMessage: message });
        return reply({ ok: true, stage: "IDENTITY", message });

      }

      // ✅ User is authenticated - BEFORE moving to DATE do preCheck for duplicate upcoming appointment
      const preCheck = await hasUpcomingAppointmentForService(
        SERVICE_API_BASE_URL,
        context.serviceId!,
        context.authToken!
      );

      if (preCheck.exists) {
        const message = "تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.";

        updateContext(senderId, {
          stage: "SERVICE",
          bookingPrompt: undefined,
          lastBotMessage: message,
          // إذا بدك يخليه يضل على نفس الخدمة عشان يسأل استفسارات ثانية: خليه كما هو
          // إذا بدك يرجع من الصفر: فعّل هالسطرين
          // serviceId: undefined,
          // serviceName: undefined,
        });

        return res.json({ ok: true, stage: "SERVICE", message });
      }

      // ✅ No duplicate — proceed to date selection
      updateContext(senderId, {
        stage: "DATE",
        bookingPrompt: undefined,
      });

      const message = `تمام، بدنا نحجز موعد لخدمة "${context.serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`;
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "DATE", message });
    }

    // Handle booking denial (no) - priority check for negative confirmations
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      context.bookingPrompt === "WAITING_CONFIRM" &&
      (rasa?.name === "deny" || rasa?.name === "no" || text.trim().toLowerCase().includes("لا") || text.trim().toLowerCase().includes("no"))
    ) {
      console.log("Handling booking confirmation - deny/no detected:", { text, rasaIntent: rasa?.name });
      const inquiryResult = await handleServiceInquiry(senderId, text);
      if (inquiryResult.handled) {
        console.log("Service inquiry handler processed denial");
        return res.json(inquiryResult.response);
      }
    }

    // Also try service inquiry handler for confirmation parsing (fallback)
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      (context.inquiryMode === "NONE" || !context.inquiryMode)
      &&
      !context.inquiryType &&
      context.bookingPrompt === "WAITING_CONFIRM"
    ) {
      console.log("Trying service inquiry handler for confirmation");
      const inquiryResult = await handleServiceInquiry(senderId, text);
      if (inquiryResult.handled) {
        console.log("Service inquiry handler processed confirmation");
        return res.json(inquiryResult.response);
      }
    }

    // 6) Guards

    // Guard: waiting booking confirmation (fallback - should not reach here if handled above)
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      (context.inquiryMode === "NONE" || !context.inquiryMode)
      &&
      !context.inquiryType &&
      context.bookingPrompt === "WAITING_CONFIRM"
    ) {
      const message = "بدك أحجزلك موعد؟ (نعم/لا)";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    // Guard: waiting inquiry type
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      !context.inquiryMode &&
      !context.inquiryType &&
      !context.bookingPrompt
    ) {
      const message = "إذا بدك نكمل، بدك تعرف السعر ولا المستندات المطلوبة؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    // 🔒 Handle ask_information intent - find service and set inquiry mode
    if (rasa?.name === "ask_information" && rasa.confidence >= 0.7 && !context.serviceId) {
      const t = text.trim();

      // ✅ Overrides BEFORE semantic search (avoid wrong matches)
      if (t.includes("مواليد") || t.includes("مولود") || t.includes("تسجيل المواليد") || t.includes("تسجيل مولود")) {
        updateContext(senderId, {
          stage: "SERVICE",
          birthStep: "WHERE",
          deathStep: undefined,
          deathWhere: undefined,
          serviceId: undefined,
          serviceName: undefined,
          bookingPrompt: undefined,
          inquiryMode: "NONE",
          inquiryType: undefined,
        });

        const fresh = getContext(senderId);
        const birth = await handleBirthRegistrationFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        return res.json(birth.response);
      }

      if (t.includes("وفاة") || t.includes("تسجيل وفاة")) {
        updateContext(senderId, {
          stage: "SERVICE",
          deathStep: "WHERE",
          birthStep: undefined,
          birthWhere: undefined,
          serviceId: undefined,
          serviceName: undefined,
          bookingPrompt: undefined,
          inquiryMode: "NONE",
          inquiryType: undefined,
        });

        const fresh = getContext(senderId);
        const death = await handleDeathRegistrationFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        return res.json(death.response);
      }

      if (t.includes("حالة اجتماعية") || t.includes("زواج") || t.includes("أرمل") || t.includes("ارمل")) {
        updateContext(senderId, {
          stage: "SERVICE",
          maritalStep: "TYPE",
          serviceId: undefined,
          serviceName: undefined,
          bookingPrompt: undefined,
          inquiryMode: "NONE",
          inquiryType: undefined,
        });

        const fresh = getContext(senderId);
        const marital = await handleMaritalStatusFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        return res.json(marital.response);
      }

      if (t.includes("شهادة") && (t.includes("ميلاد") || t.includes("وفاة") || t.includes("إصدار شهادة") || t.includes("اصدار شهادة"))) {
        updateContext(senderId, {
          stage: "SERVICE",
          certificateStep: "TYPE",
          serviceId: undefined,
          serviceName: undefined,
          bookingPrompt: undefined,
          inquiryMode: "NONE",
          inquiryType: undefined,
        });

        const fresh = getContext(senderId);
        const cert = await handleCertificatesFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        return res.json(cert.response);
      }

      // ✅ Restore citizenship shortcut: override before identity issuance/semantic search
      if (t.includes("إعادة المواطنة") || t.includes("اعادة المواطنة") || t.includes("إرجاع المواطنة") || t.includes("ارجاع المواطنة")) {
        updateContext(senderId, {
          stage: "SERVICE",
          restoreCitizenshipStep: "TYPE",
          birthStep: undefined,
          birthWhere: undefined,
          deathStep: undefined,
          deathWhere: undefined,
          serviceId: undefined,
          serviceName: undefined,
          bookingPrompt: undefined,
          inquiryMode: "NONE",
          inquiryType: undefined,
        });

        const fresh = getContext(senderId);
        const restore = await handleRestoreCitizenshipFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        return res.json(restore.response);
      }

      // ✅ Identity issuance shortcut: override before semantic search
      if (
        t.includes("هوية") ||
        t.includes("اصدار هوية") ||
        t.includes("إصدار هوية") ||
        t.includes("اسال عن اصدار") ||
        t.includes("اسأل عن اصدار") ||
        t.includes("سؤال عن اصدار") ||
        t.includes("بدي اسال عن اصدار") ||
        t.includes("بدي اسال عن إصدار")
      ) {
        updateContext(senderId, {
          stage: "SERVICE",
          identityIssuanceStep: "HAS_PREVIOUS_ID",
          birthStep: undefined,
          birthWhere: undefined,
          deathStep: undefined,
          deathWhere: undefined,
          serviceId: undefined,
          serviceName: undefined,
          bookingPrompt: undefined,
          inquiryMode: "NONE",
          inquiryType: undefined,
        });

        const fresh = getContext(senderId);
        const identityIssuance = await handleIdentityIssuanceFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        return res.json(identityIssuance.response);
      }

      if (t.includes("رخصة") || t.includes("رخصة سائق") || t.includes("بدل فاقد") || t.includes("بدل تالف")) {
        updateContext(senderId, {
          stage: "SERVICE",
          drivingLicenseStep: "START", // عدّلها لاسم الستيب الحقيقي عندك إذا مختلف
          serviceId: undefined,
          serviceName: undefined,
          bookingPrompt: undefined,
          inquiryMode: "NONE",
          inquiryType: undefined,
        });

        const fresh = getContext(senderId);
        const dl = await handleDrivingLicenseReplacementFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        return res.json(dl.response);
      }

      // ✅ fallback: semantic search
      const semanticResults = await semanticSearchServices({
        query: text,
        provider: embeddingProvider,
        topK: 5,
      });

      const best = semanticResults[0];
      const threshold = 0.45;
      const gap = semanticResults[1] ? (best.score - semanticResults[1].score) : Infinity;
      const hasClearWinner = !semanticResults[1] || gap >= 0.08;
      const meetsThreshold = best && best.score >= threshold;
      const meetsFallback = best && best.score >= 0.4 && hasClearWinner;

      if (best && (meetsThreshold || meetsFallback)) {
        updateContext(senderId, {
          serviceId: best.serviceId,
          serviceName: best.canonicalName,
          stage: "SERVICE",
          inquiryMode: "WAITING_FOR_TYPE",
        });

        const inferredInquiry = parseInquiryType(text);
        if (inferredInquiry) {
          updateContext(senderId, { inquiryType: inferredInquiry, inquiryMode: "NONE" });
          const inquiryResult = await handleServiceInquiry(senderId, text);
          if (inquiryResult.handled) return res.json(inquiryResult.response);
        }

        const message = `خدمة "${best.canonicalName}".\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
        updateContext(senderId, { lastBotMessage: message });
        return res.json({ ok: true, stage: "SERVICE", message });
      }

      const message = "ما قدرت أحدد الخدمة. ممكن تحكيلي اسمها بطريقة ثانية؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    // 🔒 قبل التحقق من الهوية: فقط نية حجز
    if (!context.authToken && rasa?.name === "book_appointment") {
      console.log("⚠️ ENTERING IDENTITY WITHOUT AUTH", {
        sessionId,
        context,
      });
      updateContext(senderId, {
        stage: "IDENTITY",
        afterIdentity: "BOOK_APPOINTMENT",
      });

      const message = "لحجز موعد بدنا نتحقق من هويتك.إحكيلي رقم هويتك.";
      updateContext(senderId, { lastBotMessage: message });

      return reply({ ok: true, stage: "IDENTITY", message });

    }

    // PRIORITY: If we're waiting for booking confirmation and user replied NO, handle it immediately
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      context.bookingPrompt === "WAITING_CONFIRM"
    ) {
      const conf = parseConfirmation(text);
      if (conf === "NO") {
        console.log("Priority handling: booking denied (parseConfirmation)");
        const inquiryResult = await handleServiceInquiry(senderId, text);
        if (inquiryResult.handled) {
          return res.json(inquiryResult.response);
        }
      }
    }

    // 7) Decision
    const { decision } = await decideAndRoute(
      text,
      embeddingProvider,
      context,
      rasa
    );

    // 8) Handle decision actions
    if (decision.action === "MODIFY_APPOINTMENT") {
      const response = await startModifyAppointment(senderId, context, SERVICE_API_BASE_URL);
      return res.json(response);
    }
    if (decision.action === "CANCEL_APPOINTMENT") {
      const response = await startCancelAppointment(
        senderId,
        context,
        SERVICE_API_BASE_URL
      );
      return res.json(response);
    }

    if (decision.action === "BOOK_APPOINTMENT") {
      if (!context.authToken) {
        updateContext(senderId, {
          stage: "IDENTITY",
          afterIdentity: "BOOK_APPOINTMENT",
          modifyFlow: undefined,
          cancelFlow: undefined,
        });

        const message = "لحجز موعد بدنا نتحقق من هويتك.إحكيلي رقم هويتك.";
        updateContext(senderId, { lastBotMessage: message });

        return reply({ ok: true, stage: "IDENTITY", message });

      } else {
        // User is authenticated, start service selection
        updateContext(senderId, {
          stage: "SERVICE",
          modifyFlow: undefined,
          cancelFlow: undefined,
        });

        const message = "تمام. احكيلي أي خدمة بدك تحجز؟";
        updateContext(senderId, { lastBotMessage: message });

        return res.json({ ok: true, stage: "SERVICE", message });
      }
    }

    if (decision.action === "ASK_IDENTITY_ISSUANCE_QUESTIONS") {
      updateContext(senderId, {
        stage: "SERVICE",
        identityIssuanceStep: "HAS_PREVIOUS_ID",
      });
      const message = "هل كان عندك هوية من قبل؟ نعم أو لا";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    const message = "ما فهمتك . احكيلي شو حابب أساعدك فيه.";
    updateContext(senderId, { lastBotMessage: message });
    return res.json({ ok: true, stage: context.stage, message });
  } catch (err) {
    console.error(err);
    let errorMessage = "Decision engine failed";
    if (err instanceof Error) {
      const match = err.message.match(/\{.*\}/);
      if (match) {
        try {
          const errorData = JSON.parse(match[0]);
          if (errorData.message) {
            errorMessage = errorData.message;
          }
        } catch (parseErr) {
          // Ignore parse error, use default message
        }
      }
    }
    return res.status(500).json({ ok: false, message: errorMessage });
  }
});

export default router;