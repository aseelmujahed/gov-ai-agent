import { Router } from "express";
import { ConversationContext, getContext, updateContext, UserIntent } from "./conversation.state";
import { BookingAgent } from "./agent/booking.agent";
import { ServiceSelectionTool } from "./tools/service.selection.tool";
import { DateParsingTool } from "./tools/date.parsing.tool";
import { TimeParsingTool } from "./tools/time.parsing.tool";
import { ConfirmationTool } from "./tools/confirmation.tool";
import { BirthRegistrationTool } from "./tools/birth.registration.tool";
import { DeathRegistrationTool } from "./tools/death.registration.tool";
import { IdentityIssuanceTool } from "./tools/identity.issuance.tool";
import { MaritalStatusTool } from "./tools/marital.status.tool";
import { CertificatesTool } from "./tools/certificates.tool";
import { DrivingLicenseReplacementTool } from "./tools/driving.license.replacement.tool";
import { RestoreCitizenshipTool } from "./tools/restore.citizenship.tool";
import { ModifyAppointmentAgent } from "./agent/modify.agent";
import { FetchAppointmentsTool } from "./tools/fetch.appointments.tool";
import { SelectAppointmentTool } from "./tools/select.appointment.tool";
import { ModifyDateParsingTool } from "./tools/modify.date.parsing.tool";
import { ModifyTimeAndExecuteTool } from "./tools/modify.time.execution.tool";
import { CancelAppointmentAgent } from "./agent/cancel.agent";
import { FetchAppointmentsCancelTool } from "./tools/fetch.appointments.cancel.tool";
import { SelectAppointmentCancelTool } from "./tools/select.appointment.cancel.tool";
import { ConfirmAndExecuteCancelTool } from "./tools/confirm.cancel.tool";
import { InquiryAgent } from "./agent/inquiry.agent";
import { ParseInquiryTypeTool } from "./tools/parse.inquiry.type.tool";
import { FetchServiceInfoTool } from "./tools/fetch.service.info.tool";
import { ConfirmBookingAfterInquiryTool } from "./tools/confirm.booking.after.inquiry.tool";
import { handleIdentityFlow } from "./flows/identity.flow";
import { handleIdentityIssuanceFlow } from "./flows for services/identityIssuance.flow";
import { textToSpeech } from "../../voice/textToSpeech";
import { parseIntent } from "../rasa/rasa.client";
import { InquiryServiceSelectionTool } from "./tools/InquiryServiceSelectionTool";
import { handleDeathRegistrationFlow } from "./flows for services/deathRegistration.flow";
import { mapRasaIntent } from "./intent.mapper";
import { handleBirthRegistrationFlow } from "./flows for services/birthRegistration.flow";

//decision.router.ts
const SERVICE_API_BASE_URL = "http://localhost:4000";
const router = Router();

const bookingAgent = new BookingAgent();
const birthTool = new BirthRegistrationTool();
bookingAgent.registerTool(birthTool);

bookingAgent.registerTool(new DeathRegistrationTool());
bookingAgent.registerTool(new IdentityIssuanceTool());
bookingAgent.registerTool(new MaritalStatusTool());
bookingAgent.registerTool(new CertificatesTool());
bookingAgent.registerTool(new DrivingLicenseReplacementTool());
bookingAgent.registerTool(new RestoreCitizenshipTool());
bookingAgent.registerTool(new ServiceSelectionTool());
bookingAgent.registerTool(new DateParsingTool());
bookingAgent.registerTool(new TimeParsingTool());
bookingAgent.registerTool(new ConfirmationTool());

const modifyAgent = new ModifyAppointmentAgent();
modifyAgent.registerTool(new FetchAppointmentsTool());
modifyAgent.registerTool(new SelectAppointmentTool());
modifyAgent.registerTool(new ModifyDateParsingTool());
modifyAgent.registerTool(new ModifyTimeAndExecuteTool());

const cancelAgent = new CancelAppointmentAgent();
cancelAgent.registerTool(new FetchAppointmentsCancelTool());
cancelAgent.registerTool(new SelectAppointmentCancelTool());
cancelAgent.registerTool(new ConfirmAndExecuteCancelTool());

const inquiryAgent = new InquiryAgent();
inquiryAgent.registerTool(new InquiryServiceSelectionTool());
inquiryAgent.registerTool(new ParseInquiryTypeTool());
inquiryAgent.registerTool(new FetchServiceInfoTool());
inquiryAgent.registerTool(new ConfirmBookingAfterInquiryTool());

function selectAgent(context: ConversationContext) {
  // 0️⃣ IDENTITY له أولوية مطلقة
  if (context.stage === "IDENTITY") {
    return null;
  }
  // 🟢 MODIFY FLOW HAS ABSOLUTE PRIORITY
if (context.modifyFlow) {
return modifyAgent;
}
  // 🛑 CANCEL FLOW HAS PRIORITY
  if (context.cancelFlow?.step === "CONFIRM_CANCEL") {
    return cancelAgent;
  }
  if (
    context.stage === "DATE" ||
    context.stage === "TIME" ||
    context.stage === "CONFIRM"
  ) {
    return bookingAgent;
  }

  // 1️⃣ Inquiry continuation
  if (
    context.inquiryMode === "WAITING_FOR_TYPE" ||
    (context.serviceId && context.inquiryType)
  ) {
    return inquiryAgent;
  }

  // 2️⃣ Modify flow
  if (context.intent === "MODIFY_APPOINTMENT") {
    if (!context.authToken) {
      return null; // decision.router يحوّل لـ IDENTITY
    }
    return modifyAgent;
  }

  // 3️⃣ Cancel flow
  if (context.intent === "CANCEL_APPOINTMENT") {
    if (!context.authToken) {
      return null;
    }
    return cancelAgent;
  }

  // 4️⃣ Booking flow
  if (context.intent === "BOOK_APPOINTMENT") {
    if (!context.authToken) {
      return null;
    }
    return bookingAgent;
  }

  // 5️⃣ Inquiry (ONLY in SERVICE)
  if (
    context.stage === "SERVICE" &&
    (
      context.intent === "INQUIRY" ||
      context.intent === "UNKNOWN" ||
      !context.intent
    )
  ) {
    return inquiryAgent;
  }
  return null;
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
    try {
      const modifyResponse = await modifyAgent.processMessage(sessionId, "");
      const audio = await textToSpeech(modifyResponse.message);
      return res.json({
        ok: true,
        sessionId,
        stage: modifyResponse.stage,
        message: modifyResponse.message,
        audioBase64: audio.toString("base64"),
        ...(modifyResponse.completed && { completed: true })
      });
    } catch (error) {
      console.error("Modify agent error:", error);
      const message = "عذراً، حدث خطأ في بدء تعديل الموعد. يرجى المحاولة مرة أخرى.";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return res.json({
        ok: true,
        sessionId,
        stage: "SERVICE",
        message,
        audioBase64: audio.toString("base64")
      });
    }
  }

  if (context.afterIdentity === "CANCEL_APPOINTMENT") {
    try {
      const cancelResponse = await cancelAgent.processMessage(sessionId, "");
      const audio = await textToSpeech(cancelResponse.message);
      return res.json({
        ok: true,
        sessionId,
        stage: cancelResponse.stage,
        message: cancelResponse.message,
        audioBase64: audio.toString("base64"),
        ...(cancelResponse.completed && { completed: true })
      });
    } catch (error) {
      console.error("Cancel agent error:", error);
      const message = "عذراً، حدث خطأ في بدء إلغاء الموعد. يرجى المحاولة مرة أخرى.";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return res.json({
        ok: true,
        sessionId,
        stage: "SERVICE",
        message,
        audioBase64: audio.toString("base64")
      });
    }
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
    const { text } = req.body;
    if (!req.body.sessionId || typeof req.body.sessionId !== "string") {
      return res.status(400).json({
        ok: false,
        error: "sessionId is required",
      });
    }

    const sessionId = req.body.sessionId.trim();
    const senderId = sessionId;
    let context = getContext(senderId);

    console.log("🧠 DECISION CONTEXT", {
      sessionId,
      stage: context.stage,
      hasAuthToken: !!context.authToken,
      afterIdentity: context.afterIdentity,
      serviceId: context.serviceId,
      modifyFlow: context.modifyFlow?.step,
      cancelFlow: context.cancelFlow?.step,
      inquiryMode: context.inquiryMode,
    });

    console.log("📥 DECISION INPUT", { text, sessionId });

    if (!text || typeof text !== "string") {
      return res.status(400).json({ ok: false, error: "text is required" });
    }

    // 1) Handle repeat requests
    const repeatWords = ["عيد", "عيدي", "كرر", "ما سمعت", "اعيدي"];
    if (repeatWords.some((w) => text.includes(w))) {
      if (context.lastBotMessage) {
        return res.json({
          ok: true,
          sessionId,
          stage: context.stage,
          message: context.lastBotMessage
        });
      }
      const message = "تمام، شو بدك أعيد بالضبط؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: context.stage ?? "SERVICE", message, sessionId });
    }

    // 1.5) 🎯 AFTER BOOKING COMPLETION - Allow new intent (cancel or book another)
    if (context.stage === "DONE" && context.confirmedAppointmentId) {
      console.log("🎯 [POST-BOOKING] Booking completed, resetting for next action", {
        sessionId,
        confirmedAppointmentId: context.confirmedAppointmentId,
        inputText: text
      });

      // Reset booking-specific fields to allow new intent flow
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        date: undefined,
        time: undefined,
        afterIdentity: undefined, // ✅ Clear afterIdentity to allow intent parsing
        // Keep confirmedAppointmentId to indicate there's an active appointment
      });

      context = getContext(senderId); // Refresh context
    }

    // 2) IDENTITY FLOW HAS ABSOLUTE PRIORITY - bypass agents completely
    if (context.stage === "IDENTITY") {
      console.log("🔐 [IDENTITY PRIORITY] Handling identity flow directly", {
        sessionId,
        stage: context.stage,
        afterIdentity: context.afterIdentity,
        inputText: text
      });

      const identity = await handleIdentityFlow(senderId, text, context, SERVICE_API_BASE_URL);
      if (identity.handled) {
        const audio = await textToSpeech(identity.response.message);
        return res.json({ ...identity.response, sessionId, audioBase64: audio.toString("base64") });
      }

      console.log("🔐 [IDENTITY PRIORITY] Identity flow not handled, continuing to agents", {
        sessionId
      });
    }
    // 🟡 INQUIRY INTERRUPT DURING DATE / TIME (PRIORITY OVER STRUCTURED INPUT)
if (
  (context.stage === "DATE" || context.stage === "TIME") &&
  (
    text.includes("مستندات") ||
    text.includes("أوراق") ||
    text.includes("شو لازم") ||
    text.includes("شو بدي أجيب") ||
    text.includes("كم") ||
    text.includes("السعر")
  )
) {
  console.log("🟡 [INQUIRY INTERRUPT]", {
    stage: context.stage,
    text
  });

  const resumeStage = context.stage;

  updateContext(senderId, {
    stage: "SERVICE",
    inquiryType: text.includes("كم") || text.includes("السعر")
      ? "PRICE"
      : "DOCUMENTS",
    inquiryMode: "NONE"
  });

  const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

  updateContext(senderId, { stage: resumeStage });

  const resumeText =
    resumeStage === "TIME"
      ? "\n\nخلينا نكمل الحجز — إيش الساعة المناسبة؟"
      : "\n\nخلينا نكمل الحجز — أي تاريخ بناسبك؟";

  const finalMessage = inquiryResponse.message + resumeText;

  updateContext(senderId, { lastBotMessage: finalMessage });

  const audio = await textToSpeech(finalMessage);

  return res.json({
    ok: true,
    sessionId,
    stage: resumeStage,
    message: finalMessage,
    audioBase64: audio.toString("base64")
  });
}
        // 🛑 GLOBAL CANCEL — ALWAYS PRIORITY
    if (
      context.stage !== "IDENTITY" &&
      (
        text.includes("ألغي") ||
        text.includes("ألغيه") ||
        text.includes("الغاء") ||
        text.includes("خلص") ||
        text.includes("مش بدي")
      )
    ) {
      console.log("🛑 GLOBAL CANCEL TRIGGERED");

      // 🧠 إذا ما في موعد مؤكد → إلغاء العملية فقط
      if (!context.confirmedAppointmentId) {
        updateContext(senderId, {
          stage: "SERVICE",
          serviceId: undefined,
          serviceName: undefined,
          date: undefined,
          time: undefined,
          inquiryType: undefined,
          inquiryMode: "NONE",
          intent: undefined,
          cancelFlow: undefined
        });

        const message = "تمام، ألغينا العملية. إذا حابة نبدأ من جديد احكيلي.";
        updateContext(senderId, { lastBotMessage: message });

        const audio = await textToSpeech(message);
        return res.json({
          ok: true,
          sessionId,
          stage: "SERVICE",
          message,
          audioBase64: audio.toString("base64")
        });
      }

      // ✅ إذا في موعد فعلي → إلغاء الموعد
      updateContext(senderId, {
        stage: "SERVICE",
        cancelFlow: { step: "CONFIRM_CANCEL" }
      });

      const message = "تمام، بدك نلغي الموعد الحالي؟";
      updateContext(senderId, { lastBotMessage: message });

      const audio = await textToSpeech(message);
      return res.json({
        ok: true,
        sessionId,
        stage: "SERVICE",
        message,
        audioBase64: audio.toString("base64")
      });
    }
    // 🟢 STRUCTURED INPUT HAS ABSOLUTE PRIORITY (DATE / TIME)
if (context.stage === "DATE" || context.stage === "TIME" ||
context.stage === "CONFIRM") {
  const selectedAgent = selectAgent(context);

  if (selectedAgent) {
    console.log("📅 [STRUCTURED INPUT] Delegating to bookingAgent", {
      stage: context.stage,
      text
    });
      const agentResponse = await selectedAgent.processMessage(senderId, text);
    const audio = await textToSpeech(agentResponse.message);

    return res.json({
      ok: true,
      sessionId,
      stage: agentResponse.stage,
      message: agentResponse.message,
      audioBase64: audio.toString("base64"),
      ...(agentResponse.completed && { completed: true })
    });
  }
}
    
    // 🧠 SERVICE INFERENCE (BEFORE INTENT & AUTH DECISIONS)
    if (
      !context.serviceId &&
      context.stage === "SERVICE" &&
      !text.includes("كم") &&
      !text.includes("قديش") &&
      !text.includes("السعر") &&
      !text.includes("رسوم")
    ) {
      const textNormalized = text.replace(/\s+/g, " ").trim();

      const serviceMap = [
        { keywords: ["شهادة وفاة"], id: "DEATH_CERTIFICATE", name: "إصدار شهادة وفاة" },
        { keywords: ["شهادة ميلاد"], id: "BIRTH_CERTIFICATE", name: "إصدار شهادة ميلاد برسوم" },
      ];

      const matchedService = serviceMap.find(s =>
        s.keywords.some(k => textNormalized.includes(k))
      );

      if (matchedService) {
        updateContext(senderId, {
          serviceId: matchedService.id,
          serviceName: matchedService.name,
        });
        context = getContext(senderId); // ⬅️ مهم جدًا

        console.log("🧠 SERVICE INFERRED", matchedService);

      }
    }
    // 🧠 INQUIRY INFERENCE (PRICE / DOCUMENTS)
    if (context.stage === "SERVICE" && context.serviceId && !context.inquiryType) {
      const inquiryText = text.toLowerCase();

      if (
        inquiryText.includes("كم") ||
        inquiryText.includes("قديش") ||
        inquiryText.includes("السعر") ||
        inquiryText.includes("رسوم")
      ) {
        updateContext(senderId, {
          inquiryType: "PRICE",
          inquiryMode: "NONE",
        });

        context = getContext(senderId);
        console.log("🧠 INQUIRY INFERRED: PRICE");
      }

      if (
        inquiryText.includes("مستندات") ||
        inquiryText.includes("أوراق") ||
        inquiryText.includes("شو لازم") ||
        inquiryText.includes("شو بدي أجيب")
      ) {
        updateContext(senderId, {
          inquiryType: "DOCUMENTS",
          inquiryMode: "NONE",
        });

        context = getContext(senderId);
        console.log("🧠 INQUIRY INFERRED: DOCUMENTS");
      }
    }
    // 🔹 INTENT PARSING — SINGLE SOURCE OF TRUTH
    try {
      function shouldParseIntent(ctx: ConversationContext) {
        if (ctx.stage === "IDENTITY") return false;
        // 🛑 CRITICAL: no intent parsing during structured input
if (ctx.stage === "DATE" || ctx.stage === "TIME") return false;
        if (ctx.afterIdentity === "BOOK_APPOINTMENT") return false;
        if (ctx.modifyFlow?.step) return false;
        if (ctx.cancelFlow?.step) return false;
        if (ctx.inquiryType) return false;
        if (ctx.inquiryMode === "WAITING_FOR_TYPE") return false;
        return true;
      }
      // 🛑 HARD INQUIRY OVERRIDE (BEFORE INTENT)
      if (
        context.stage === "SERVICE" &&
        (
          text.includes("كم") ||
          text.includes("قديش") ||
          text.includes("السعر") ||
          text.includes("رسوم")
        )
      ) {
        updateContext(senderId, {
          inquiryType: "PRICE",
          inquiryMode: "NONE",
        });

        context = getContext(senderId);
        console.log("🧠 HARD INQUIRY OVERRIDE: PRICE");
      }

      if (shouldParseIntent(context)) {
        const parsed = await parseIntent(text);
        updateContext(senderId, {
          intent: mapRasaIntent(parsed.name),
          intentConfidence: parsed.confidence,
        });
        context = getContext(senderId);
        console.log("🧠 INTENT PARSED", parsed);
      }

    } catch (error) {
      console.error("🤖 [RASA INTENT ERROR]", {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
        inputText: text
      });
    }

    // 🔴 BOOKING intent without auth → force IDENTITY
    // ✅ ONLY if there is NO inquiry
    if (
      context.intent === "BOOK_APPOINTMENT" &&
      !context.authToken &&
      !context.inquiryType
    ) {
      updateContext(senderId, {
        stage: "IDENTITY",
        afterIdentity: "BOOK_APPOINTMENT",
      });

      const message = "لحجز موعد بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
      updateContext(senderId, { lastBotMessage: message });

      const audio = await textToSpeech(message);

      return res.json({
        ok: true,
        sessionId,
        stage: "IDENTITY",
        message,
        audioBase64: audio.toString("base64"),
      });
    }
// ✅ PRICE inquiry has absolute priority (no identity / booking)
if (
  context.stage === "SERVICE" &&
  context.inquiryType === "PRICE"
) {
  const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

  updateContext(senderId, {
    lastBotMessage: inquiryResponse.message,
    inquiryMode: "NONE",
  });

  const audio = await textToSpeech(inquiryResponse.message);

  return res.json({
    ok: true,
    sessionId,
    stage: "SERVICE",
    message: inquiryResponse.message,
    audioBase64: audio.toString("base64"),
  });
}
    if (
      context.stage === "SERVICE" &&
      !context.identityIssuanceStep &&
      (
        text.includes("هوية") ||
        text.includes("إصدار هوية") ||
        text.includes("اصدار هوية")
      )
    ) {
      const normalizedText = text
        .replace(/[أإآ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/\s+/g, " ")
        .trim();
      const firstTimePatterns = [
        "اول مرة",
        "لاول مرة",
        "اول مره",
        "لاول مره",
      ];

      const isFirstTime = firstTimePatterns.some(p =>
        normalizedText.includes(p)
      );
      if (isFirstTime) {
    const isBooking =
      context.intent === "BOOK_APPOINTMENT" ||
      context.afterIdentity === "BOOK_APPOINTMENT";

    if (isBooking) {
      // ✅ فحص مسبق: هل عنده موعد قادم؟
      if (context.authToken) {
        try {
          const { hasUpcomingAppointmentForService } = await import("./appointments.client");
          
          const check = await hasUpcomingAppointmentForService(
            SERVICE_API_BASE_URL,
            "ISSUE_ID_FIRST_TIME",
            context.authToken
          );

          if (check.exists) {
            // 🛑 عنده موعد مسبق
            const message = "عذراً، لديك موعد قادم لخدمة إصدار هوية لأول مرة بالفعل. لا يمكنك حجز موعد آخر.";
            
            updateContext(senderId, {
              identityIssuanceStep: undefined,
              stage: "SERVICE",
              lastBotMessage: message
            });

            const audio = await textToSpeech(message);

            return res.json({
              ok: true,
              sessionId,
              stage: "SERVICE",
              message,
              audioBase64: audio.toString("base64")
            });
          }
        } catch (error) {
          console.error("❌ [DUPLICATE CHECK] Error:", error);
          // نكمل عادي إذا في خطأ
        }
      }

      // 🟢 حجز موعد (ما في duplicate)
      updateContext(senderId, {
        identityIssuanceStep: undefined,
        serviceId: "ISSUE_ID_FIRST_TIME",
        serviceName: "إصدار هوية لأول مرة",
        stage: "DATE",
        inquiryMode: "NONE",
      });

          const message =
            "تمام. خدمة إصدار هوية لأول مرة.\nاحكيلي تاريخ الموعد؟ (اليوم والشهر)";

          updateContext(senderId, { lastBotMessage: message });

          return res.json({
            ok: true,
            sessionId,
            stage: "DATE",
            message,
          });
        }

        // 🔵 استفسار (سعر / مستندات)
        updateContext(senderId, {
          identityIssuanceStep: undefined,
          serviceId: "ISSUE_ID_FIRST_TIME",
          serviceName: "إصدار هوية لأول مرة",
          stage: "SERVICE",
          inquiryMode: "WAITING_FOR_TYPE",
        });

        const message =
          "تمام. خدمة إصدار هوية لأول مرة.\nبدك تعرف السعر ولا المستندات المطلوبة؟";

        updateContext(senderId, { lastBotMessage: message });

        return res.json({
          ok: true,
          sessionId,
          stage: "SERVICE",
          message,
        });
      }
      
      updateContext(senderId, {
        identityIssuanceStep: "HAS_PREVIOUS_ID",
        stage: "SERVICE",
      });

      const message =
        "تمام، بس قبل ما نكمل: هل كان عندك هوية من قبل؟ نعم أو لا.";
      updateContext(senderId, { lastBotMessage: message });

      const audio = await textToSpeech(message);

      return res.json({
        ok: true,
        sessionId,
        stage: "SERVICE",
        message,
        audioBase64: audio.toString("base64"),
      });
    }
    context = getContext(senderId);
    const identityIssuance = await handleIdentityIssuanceFlow(
      senderId,
      text,
      context,
      SERVICE_API_BASE_URL
    );

    if (identityIssuance.handled) {
      return res.json(identityIssuance.response);
    }

    // 🔴 MODIFY without auth → IDENTITY
    if (
      context.intent === "MODIFY_APPOINTMENT" &&
      !context.authToken
    ) {
      updateContext(senderId, {
        stage: "IDENTITY",
        afterIdentity: "MODIFY_APPOINTMENT",
      });

      const message = "لتعديل موعد بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
      updateContext(senderId, { lastBotMessage: message });

      const audio = await textToSpeech(message);

      return res.json({
        ok: true,
        sessionId,
        stage: "IDENTITY",
        message,
        audioBase64: audio.toString("base64"),
      });
    }
    // 🔴 CANCEL without auth → IDENTITY
    if (
      context.intent === "CANCEL_APPOINTMENT" &&
      !context.authToken
    ) {
      updateContext(senderId, {
        stage: "IDENTITY",
        afterIdentity: "CANCEL_APPOINTMENT",
      });

      const message = "لإلغاء موعد بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
      updateContext(senderId, { lastBotMessage: message });

      const audio = await textToSpeech(message);

      return res.json({
        ok: true,
        sessionId,
        stage: "IDENTITY",
        message,
        audioBase64: audio.toString("base64"),
      });
    }

    // 🎯 CANCEL with auth → Initialize cancel flow
    if (
      context.intent === "CANCEL_APPOINTMENT" &&
      context.authToken &&
      !context.cancelFlow
    ) {
      console.log("🎯 [CANCEL INTENT] Initializing cancel flow", {
        sessionId,
        intent: context.intent,
        hasAuth: !!context.authToken
      });

      updateContext(senderId, {
        cancelFlow: {
          step: "ASK_WHICH_APPOINTMENT"
        }
      });

      context = getContext(senderId); // Refresh context
    }

    // 🧠 Inquiry interrupt during booking stages (FINAL & WORKING)
    // if (
    //   (context.stage === "DATE" || context.stage === "TIME") &&
    //   (
    //     text.includes("مستندات") ||
    //     text.includes("أوراق") ||
    //     text.includes("شو لازم") ||
    //     text.includes("شو بدي أجيب") ||
    //     text.includes("كم") ||
    //     text.includes("السعر")
    //   )
    // ) {
    //   const resumeStage = context.stage;

    //   updateContext(senderId, {
    //     stage: "SERVICE",
    //     inquiryType: text.includes("كم") || text.includes("السعر")
    //       ? "PRICE"
    //       : "DOCUMENTS",
    //     inquiryMode: "NONE"
    //   });

    //   const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

    //   updateContext(senderId, { stage: resumeStage });

    //   const resumeText =
    //     resumeStage === "TIME"
    //       ? "\n\nخلينا نكمل الحجز — إيش الساعة المناسبة؟"
    //       : "\n\nخلينا نكمل الحجز — أي تاريخ بناسبك؟";

    //   const finalMessage = inquiryResponse.message + resumeText;

    //   updateContext(senderId, { lastBotMessage: finalMessage });

    //   const audio = await textToSpeech(finalMessage);

    //   return res.json({
    //     ok: true,
    //     sessionId,
    //     stage: resumeStage,
    //     message: finalMessage,
    //     audioBase64: audio.toString("base64")
    //   });
    // }

    // 🟣 SPECIAL FLOW: Birth Registration (EVEN FOR INQUIRY)
const birthFlow = await handleBirthRegistrationFlow(
  senderId,
  text,
  context,
  SERVICE_API_BASE_URL
);

if (birthFlow.handled && birthFlow.response) {
  const audio = await textToSpeech(birthFlow.response.message);
  return res.json({
    ...birthFlow.response,
    sessionId,
    audioBase64: audio.toString("base64"),
  });
}
    // 🟣 SPECIAL FLOW: Death Registration (EVEN FOR INQUIRY)
const deathFlow = await handleDeathRegistrationFlow(
  senderId,
  text,
  context,
  SERVICE_API_BASE_URL
);

if (deathFlow.handled && deathFlow.response) {
  const audio = await textToSpeech(deathFlow.response.message);
  return res.json({
    ...deathFlow.response,
    sessionId,
    audioBase64: audio.toString("base64"),
  });
}
    // 3) Delegate to appropriate agent
    const selectedAgent = selectAgent(context);
    if (
  context.stage === "SERVICE" &&
  context.serviceId &&
  context.authToken &&
  (context.intent === "BOOK_APPOINTMENT" || context.afterIdentity === "BOOK_APPOINTMENT") &&
  !context.inquiryType // ما نفحص إذا كان استفسار
) {
  try {
    const { hasUpcomingAppointmentForService } = await import("./appointments.client");
    
    const check = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      context.serviceId,
      context.authToken
    );

    if (check.exists) {
      // 🛑 عند اليوزر موعد مسبق - نمنع الحجز
      const serviceName = check.serviceName || context.serviceName || "هذه الخدمة";
      const message = `عذراً، لديك موعد قادم لخدمة ${serviceName} بالفعل. لا يمكنك حجز موعد آخر لنفس الخدمة.`;
      
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        date: undefined,
        time: undefined,
        lastBotMessage: message
      });

      const audio = await textToSpeech(message);

      return res.json({
        ok: true,
        sessionId,
        stage: "SERVICE",
        message,
        audioBase64: audio.toString("base64")
      });
    }

    // ✅ ما في موعد مسبق - نكمل عادي
    console.log("✅ [DUPLICATE CHECK] No existing appointment, proceeding with booking");

  } catch (error) {
    console.error("❌ [DUPLICATE CHECK] Error:", error);
    // نكمّل عادي إذا في خطأ بالفحص (ما نمنع الحجز)
  }
}
    if (selectedAgent) {
      console.log("🤖 [AGENT DELEGATION] BEFORE", {
        sessionId,
        agent: selectedAgent.constructor.name,
        contextBefore: {
          stage: context.stage,
          hasAuthToken: !!context.authToken,
          afterIdentity: context.afterIdentity,
          serviceId: context.serviceId,
          modifyFlow: context.modifyFlow?.step,
          cancelFlow: context.cancelFlow?.step,
          inquiryMode: context.inquiryMode,
        },
        inputText: text
      });

      try {
        const agentResponse = await selectedAgent.processMessage(senderId, text);

        console.log("🤖 [AGENT DELEGATION] AFTER", {
          sessionId,
          agent: selectedAgent.constructor.name,
          contextAfter: {
            stage: agentResponse.stage,
            completed: agentResponse.completed
          },
          responseMessage: agentResponse.message
        });

        const audio = await textToSpeech(agentResponse.message);
        return res.json({
          ok: true,
          sessionId,
          stage: agentResponse.stage,
          message: agentResponse.message,
          audioBase64: audio.toString("base64"),
          ...(agentResponse.completed && { completed: true })
        });
      } catch (error) {
        console.error("🤖 [AGENT ERROR]", {
          sessionId,
          agent: selectedAgent.constructor.name,
          error: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined
        });

        const message = "عذراً، حدث خطأ في معالجة الطلب. يرجى المحاولة مرة أخرى.";
        updateContext(senderId, { lastBotMessage: message });
        return res.json({
          ok: true,
          sessionId,
          stage: context.stage,
          message,
          audioBase64: await textToSpeech(message).then(audio => audio.toString("base64"))
        });
      }
    }

    // Final fallback
    const message = "عذراً، ما فهمت الطلب. ممكن تحكي معي بطريقة ثانية؟";
    updateContext(senderId, { lastBotMessage: message });
    const audio = await textToSpeech(message);
    return res.json({
      ok: true,
      sessionId,
      stage: context.stage,
      message,
      audioBase64: audio.toString("base64")
    });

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