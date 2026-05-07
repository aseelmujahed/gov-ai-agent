import { Router } from "express";
import { ConversationContext, getContext, updateContext } from "./conversation.state";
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
import { handleCancelAppointmentFlow, startCancelAppointment } from "./flows/cancelAppointment.flow";
import { handleModifyAppointmentFlow, startModifyAppointment } from "./flows/modifyAppointment.flow";
import { textToSpeech } from "../../voice/textToSpeech";
import { parseIntent } from "../rasa/rasa.client";
import { InquiryServiceSelectionTool } from "./tools/InquiryServiceSelectionTool";
import { handleDeathRegistrationFlow } from "./flows for services/deathRegistration.flow";
import { mapRasaIntent } from "./intent.mapper";
import { handleBirthRegistrationFlow } from "./flows for services/birthRegistration.flow";
import { handlePassportIssuanceFlow } from "./flows for services/passportIssuance.flow";
import { handleMaritalStatusFlow } from "./flows for services/maritalStatus.flow";
import { handleCertificatesFlow } from "./flows for services/certificates.flow";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import {
  extractSessionIdFromRequest,
  getOptionalAuthenticatedRequestUser,
  linkVoiceSessionToUser,
} from "../auth/voiceSessionLink.js";
import { handleDrivingLicenseReplacementFlow } from "./flows for services/drivingLicenseReplacement.flow";
import { handleRestoreCitizenshipFlow } from "./flows for services/restoreCitizenship.flow";
import { parseInquiryType } from "./inquiry.parser";
import { semanticSearchServices } from "../semantic/semanticSearch";
import { AzureEmbeddingProvider } from "../semantic/azureEmbeddingProvider";
import { shouldForceTerminalIntentParse } from "./terminalIntent.guard";
import { getIntentPreGeneratedAudio, INTENT_AUDIO_MESSAGES } from "./intentPreGeneratedAudio";
import { getIdentityDocsPriceAudio, getIdentityDocumentsAudio, isIdentityService } from "./identityPreGeneratedAudio";
import { getPassportDocumentsAudio, getPassportDocsPriceAudio, isPassportService } from "./passportPreGeneratedAudio";

//decision.router.ts
const SERVICE_API_BASE_URL = "http://localhost:4000";
const router = Router();

const bookingAgent = new BookingAgent();
const birthTool = new BirthRegistrationTool();
bookingAgent.registerTool(new RestoreCitizenshipTool());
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

/**
 * Resolves the audio buffer for an inquiry response.
 * - DOCUMENTS + passport service  → pre-generated _DOCUMENTS.mp3 (NEVER calls TTS)
 * - DOCUMENTS + identity service  → pre-generated _DOCUMENTS.mp3 (NEVER calls TTS)
 * - BOTH (docs+price) + passport  → pre-generated _DOCS_PRICE.mp3 (NEVER calls TTS)
 * - BOTH (docs+price) + identity  → pre-generated _DOCS_PRICE.mp3 (NEVER calls TTS)
 * - PRICE only / non-passport     → Google TTS
 * Falls back to TTS if the pre-generated file is missing.
 */
async function resolveInquiryAudio(
  serviceId: string | undefined,
  inquiryType: string | undefined,
  message: string
): Promise<Buffer> {
  if (isPassportService(serviceId)) {
    if (inquiryType === "DOCUMENTS") {
      const preGen = getPassportDocumentsAudio(serviceId!);
      if (preGen) {
        console.log(`[PASSPORT AUDIO] ✅ DOCUMENTS audio resolved — TTS skipped: ${serviceId}`);
        return preGen;
      }
      console.warn(`[PASSPORT AUDIO] ⚠️ DOCUMENTS file missing for ${serviceId} — falling back to TTS`);
    } else if (inquiryType === "BOTH") {
      const preGen = getPassportDocsPriceAudio(serviceId!);
      if (preGen) {
        console.log(`[PASSPORT AUDIO] ✅ DOCS_PRICE audio resolved — TTS skipped: ${serviceId}`);
        return preGen;
      }
      console.warn(`[PASSPORT AUDIO] ⚠️ DOCS_PRICE file missing for ${serviceId} — falling back to TTS`);
    }
  }

  if (isIdentityService(serviceId) && inquiryType === "DOCUMENTS") {
    const preGen = getIdentityDocumentsAudio(serviceId!);
    if (preGen) {
      console.log(`[IDENTITY AUDIO] ✅ DOCUMENTS audio resolved — TTS skipped: ${serviceId}`);
      return preGen;
    }
    console.warn(`[IDENTITY AUDIO] ⚠️ DOCUMENTS file missing for ${serviceId} — falling back to TTS`);
  } else if (isIdentityService(serviceId) && inquiryType === "BOTH") {
    const preGen = getIdentityDocsPriceAudio(serviceId!);
    if (preGen) {
      console.log(`[IDENTITY AUDIO] ✅ DOCS_PRICE audio resolved — TTS skipped: ${serviceId}`);
      return preGen;
    }
    console.warn(`[IDENTITY AUDIO] ⚠️ DOCS_PRICE file missing for ${serviceId} — falling back to TTS`);
  }

  return textToSpeech(message);
}

async function finalizeResponseAudioBase64(response: { message: string; audioBase64?: string }): Promise<string> {
  if (response.audioBase64) {
    console.log("[AUDIO FINALIZER] Existing audioBase64 detected — skipping TTS");
    return response.audioBase64;
  }

  console.log("[AUDIO FINALIZER] No audio attached — generating TTS");
  return (await textToSpeech(response.message)).toString("base64");
}

function selectAgent(context: ConversationContext, text?: string) {
  // 🔴 LEVEL 0: PENDING QUESTION HAS ABSOLUTE PRIORITY
  // If a flow has asked a question and is waiting for an answer, route back to that flow
  if (context.pendingQuestion) {
    console.log("🔒 [PENDING QUESTION LOCK]", {
      flowOwner: context.pendingQuestion.flowOwner,
      questionType: context.pendingQuestion.questionType,
      expectedAnswerType: context.pendingQuestion.expectedAnswerType
    });
    // Return null to route to the flow-specific handler
    return null;
  }

  // 🔒 LEVEL 1: IDENTITY FLOW HAS ABSOLUTE PRIORITY
  if (context.stage === "IDENTITY") {
    return null;
  }

  // 🔒 LEVEL 2: ACTIVE SERVICE FLOWS HAVE PRIORITY
  // These flows must complete their question-answer sequences without interruption
  if (context.passportIssuanceStep) {
    console.log("🔒 [PASSPORT FLOW LOCK]", { step: context.passportIssuanceStep });
    return null; // Route to passport flow handler
  }
  if (context.identityIssuanceStep) {
    console.log("🔒 [IDENTITY ISSUANCE FLOW LOCK]", { step: context.identityIssuanceStep });
    return null; // Route to identity issuance flow handler
  }
  if (context.maritalStep && context.maritalStep !== "DONE") {
    console.log("🔒 [MARITAL STATUS FLOW LOCK]", { step: context.maritalStep });
    return null; // Route to marital status flow handler
  }
  if (context.birthStep) {
    return null; // Route to birth registration flow handler
  }
  if (context.drivingLicenseStep) {
    return bookingAgent;
  }

  // 🟢 LEVEL 3: MODIFY/CANCEL FLOWS
  if (context.modifyFlow) {
    return null; // Let flow handler process it
  }
  if (context.cancelFlow) {
    return null;
  }

  // 🟢 LEVEL 4: STRUCTURED STAGES (DATE/TIME/CONFIRM)
  if (
    context.stage === "DATE" ||
    context.stage === "TIME" ||
    context.stage === "CONFIRM"
  ) {
    return bookingAgent;
  }
  // 🔵 LEVEL 5: INQUIRY CONTINUATION
  // Inquiry continuation
  if (
    context.inquiryMode === "WAITING_FOR_TYPE" ||
    (context.serviceId && context.inquiryType) ||
    (context.serviceId && context.bookingPrompt === "WAITING_CONFIRM")
  ) {
    return inquiryAgent;
  }

  if (context.intent === "MODIFY_APPOINTMENT") {
    if (!context.authToken) {
      return null; // decision.router يحوّل لـ IDENTITY
    }
    return modifyAgent;
  }

  if (context.intent === "CANCEL_APPOINTMENT") {
    if (!context.authToken) {
      return null;
    }
    return cancelAgent;
  }

  if (context.intent === "BOOK_APPOINTMENT") {
    if (!context.authToken) {
      return null;
    }
    return bookingAgent;
  }

  // Inquiry (ONLY in SERVICE)
  if (
    context.stage === "SERVICE" && !context.birthStep &&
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

// 🔧 Helpers: negative/stop detectors (improved for dialects like "بديش" and short replies)
function containsAny(t: string, arr: string[]) {
  if (!t) return false;
  // Normalize text: replace non-letter/number characters with spaces, lowercase, and pad with spaces
  // This allows safe whole-word / phrase matching and avoids matching short tokens inside longer words (e.g., "مو" inside "موعد").
  const normalized = ` ${(t || "").toLowerCase().replace(/[^^\p{L}\p{N}]+/gu, ' ').trim()} `;
  return arr.some(s => {
    const token = ` ${s.toLowerCase()} `;
    return normalized.includes(token);
  });
}

export function isNegativeForBooking(text: string) {
  const t = (text || "").toLowerCase().replace(/\s+/g, " ").trim();
  const negators = ["لا بديش", "بديش", "ما بديش", "ما بدي", "مش بديش", "مش بدي", "لا", "ما", "مش", "مو", "موش", "بدش"];
  const bookingKeywords = ["احجز", "حجز", "موعد"];

  if (containsAny(t, negators) && containsAny(t, bookingKeywords)) return true;

  return false;
}

function isNegativeForCancel(text: string) {
  const t = (text || "").toLowerCase().replace(/\s+/g, " ").trim();
  const negators = ["لا", "ما", "مش", "مو", "بديش", "لا بديش", "ما بديش", "مش بديش"];
  const cancelKeywords = ["ألغي", "ألغيه", "الغاء", "الغي", "الغليه", "ألغى", "إلغاء", "ألغيت", "الغاء الموعد", "ألغيت الموعد"];

  if (containsAny(t, negators) && containsAny(t, cancelKeywords)) return true;
  if (t.length <= 12 && containsAny(t, negators) && containsAny(t, cancelKeywords.concat(["الغاء", "ألغ"]))) return true;
  return false;
}

function isNegativeForInquiry(text: string) {
  const t = (text || "").toLowerCase().replace(/\s+/g, " ").trim();
  const negators = ["لا", "ما", "مش", "مو", "بديش", "لا بديش", "ما بديش", "مش بديش"];
  const inquiryKeywords = ["استفسار", "سؤال", "استفسارك", "استفسار تاني", "استفسار ثاني", "استفسار\"", "استفسارك"];

  if (containsAny(t, negators) && containsAny(t, inquiryKeywords)) return true;
  // Be conservative: don't treat very short standalone negatives (e.g. "لا")
  // as cancelling an inquiry unless they explicitly mention inquiry keywords.
  // This avoids prematurely clearing an active inquiry when the user replies briefly.
  return false;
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

  let authPayload: { userId: string; role?: string };

  try {
    authPayload = jwt.verify(authToken, env.JWT_SECRET) as { userId: string; role?: string };
  } catch {
    return res.status(401).json({ ok: false, error: "Invalid or expired token" });
  }

  await linkVoiceSessionToUser({
    sessionId: extractSessionIdFromRequest(req) ?? sessionId,
    userId: authPayload.userId,
    source: '/decision/auth/sync'
  });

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

    // ─── Case 1: Non-dedicated service already resolved before auth ───────────
    // A semantic match was found before IDENTITY stage; skip re-asking.
    if (context.serviceId && context.serviceName) {
      updateContext(sessionId, { stage: "DATE", afterIdentity: undefined });
      const message = `لحجز خدمة ${context.serviceName} احكيلي التاريخ (مثال : عشرة واحد) `;
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return res.json({ ok: true, sessionId, stage: "DATE", message, audioBase64: audio.toString("base64") });
    }

    // ─── Case 2: Dedicated-flow category saved before auth ────────────────────
    // Route to the correct flow handler using the original user text so the
    // flow can ask its clarification questions (e.g. reason for identity renewal).
    const pendingCategory = context.pendingServiceCategory;
    const pendingText    = context.pendingInitialText || "";

    if (pendingCategory) {
      console.log("🔄 [AUTH SYNC] Resuming dedicated flow after OTP", { sessionId, pendingCategory, pendingText });

      // Clear the pending hints so a re-open doesn't re-trigger them
      updateContext(sessionId, {
        stage: "SERVICE",
        afterIdentity: undefined,
        pendingServiceCategory: undefined,
        pendingInitialText: undefined,
      });

      const resumedContext = getContext(sessionId);
      let flowResult: { handled: boolean; response?: any } = { handled: false };

      if (pendingCategory === "IDENTITY_ISSUANCE") {
        flowResult = await handleIdentityIssuanceFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      } else if (pendingCategory === "PASSPORT_ISSUANCE") {
        flowResult = await handlePassportIssuanceFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      } else if (pendingCategory === "MARITAL_STATUS") {
        flowResult = await handleMaritalStatusFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      } else if (pendingCategory === "BIRTH_REGISTRATION") {
        flowResult = await handleBirthRegistrationFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      } else if (pendingCategory === "DEATH_REGISTRATION") {
        flowResult = await handleDeathRegistrationFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      } else if (pendingCategory === "CERTIFICATES") {
        flowResult = await handleCertificatesFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      } else if (pendingCategory === "DRIVING_LICENSE") {
        flowResult = await handleDrivingLicenseReplacementFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      } else if (pendingCategory === "CITIZENSHIP") {
        flowResult = await handleRestoreCitizenshipFlow(sessionId, pendingText, resumedContext, SERVICE_API_BASE_URL);
      }

      if (flowResult.handled && flowResult.response) {
        return res.json({ ...flowResult.response, sessionId });
      }
    }

    // ─── Case 3: No category hint and no serviceId ─ ask generically ──────────
    updateContext(sessionId, { stage: "SERVICE" });
    const message = "تمام. احكيلي أي خدمة بدك تحجز؟";
    updateContext(sessionId, { lastBotMessage: message });
    const audio = await textToSpeech(message);
    return res.json({ ok: true, sessionId, stage: "SERVICE", message, audioBase64: audio.toString("base64") });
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
    const authenticatedUser = getOptionalAuthenticatedRequestUser(req, "/decision/next");

    if (authenticatedUser) {
      await linkVoiceSessionToUser({
        sessionId,
        userId: authenticatedUser.userId,
        source: "/decision/next",
      });

      if (context.authToken !== authenticatedUser.token) {
        updateContext(senderId, { authToken: authenticatedUser.token });
        context = getContext(senderId);
      }
    }

    // 🛑 BLOCK IDENTITY JUMP WHILE SERVICE FLOW IS ACTIVE
    if (context.serviceLocked && !context.serviceId) {
      updateContext(senderId, { intent: undefined });
      context = getContext(senderId);
    }

    console.log("🧠 DECISION CONTEXT [START]", {
      sessionId,
      stage: context.stage,
      afterIdentity: context.afterIdentity,
      intent: context.intent,
      serviceId: context.serviceId,
    });

    console.log("📥 DECISION INPUT", { text, sessionId });

    if (!text || typeof text !== "string") {
      return res.status(400).json({ ok: false, error: "text is required" });
    }

    // 1) Handle repeat requests
    const repeatWords = ["عيد", "عيدي", "كرر", "ما سمعت", "اعيدي"];
    if (repeatWords.some((w) => text.includes(w))) {
      if (context.lastBotMessage) {
        const audio = await textToSpeech(context.lastBotMessage);
        return res.json({
          ok: true,
          sessionId,
          stage: context.stage,
          message: context.lastBotMessage,
          audioBase64: audio.toString("base64"),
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
        intent: undefined, // ✅ Clear previous intent to allow re-parsing
        // Keep confirmedAppointmentId to indicate there's an active appointment
        // 🔓 فك قفل الخدمة
        serviceLocked: undefined,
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
        const audioBase64 = await finalizeResponseAudioBase64(identity.response);
        return res.json({ ...identity.response, sessionId, audioBase64 });
      }

      console.log("🔐 [IDENTITY PRIORITY] Identity flow not handled, continuing to agents", {
        sessionId
      });
    }
    // 🟣 SPECIAL FLOW: Birth Registration — ABSOLUTE PRIORITY
    if (
      (text.includes("مولود") || context.birthStep) &&
      !context.confirmedAppointmentId
    ) {
      const birthFlow = await handleBirthRegistrationFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      if (birthFlow.handled && birthFlow.response) {
        const audioBase64 = await finalizeResponseAudioBase64(birthFlow.response);
        return res.json({
          ...birthFlow.response,
          sessionId,
          audioBase64,
        });
      }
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
        inquiryMode: "NONE",
        inquiryInterrupt: true // ✅ Flag that this is an interrupt
      });

      const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

      // ✅ Clear the interrupt flag and restore stage
      updateContext(senderId, {
        stage: resumeStage,
        inquiryInterrupt: undefined
      });

      const resumeText =
        resumeStage === "TIME"
          ? "تمام. خلّينا نكمّل الحجز. أي ساعة بتناسبك؟"
          : "تمام. خلّينا نكمّل الحجز. أي تاريخ بناسبك؟";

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

    // NEGATIVE CANCEL / STOP ACTION — If user says they do NOT want to cancel (e.g., "لا بديش ألغي")
    if (
      context.stage !== "IDENTITY" &&
      isNegativeForCancel(text)
    ) {
      console.log("🔒 NEGATIVE CANCEL/STOP action detected", { sessionId, text });
      updateContext(senderId, { cancelFlow: undefined, intent: undefined, inquiryType: undefined });
      const message = "تمام. اذا بدك أي استفسار احكيلي"; updateContext(senderId, { lastBotMessage: message, stage: "SERVICE" });
      const audio = await textToSpeech(message);
      return res.json({
        ok: true,
        sessionId,
        stage: "SERVICE",
        message,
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
        text.includes("الغي") ||
        text.includes("الغليه") ||
        text.includes("خلص") ||
        text.includes("مش بدي")
      )
    ) {
      console.log("🛑 GLOBAL CANCEL TRIGGERED");

      // 🔍 Check if user is in an active booking flow (DATE, TIME, CONFIRM)
      // If so, cancel the current booking session, not an existing appointment
      if (context.stage === "DATE" || context.stage === "TIME" || context.stage === "CONFIRM") {
        console.log("🔴 [CANCEL BOOKING SESSION] User is canceling in-progress booking", {
          sessionId,
          stage: context.stage,
          serviceId: context.serviceId
        });

        // Clear the booking session
        updateContext(senderId, {
          intent: undefined,
          stage: "SERVICE",
          serviceId: undefined,
          serviceName: undefined,
          date: undefined,
          time: undefined,
          bookingPrompt: undefined,
          afterIdentity: undefined,
          serviceLocked: undefined
        });

        const message = "تمام. اذا بدك أي استفسار احكيلي";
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

      // 🧠 Otherwise, cancel an existing scheduled appointment
      const cancelRes = await startCancelAppointment(senderId, context, SERVICE_API_BASE_URL);
      const audio = await textToSpeech(cancelRes.message);
      return res.json({
        ...cancelRes,
        sessionId,
        audioBase64: audio.toString("base64")
      });
    }
    // 🟢 STRUCTURED INPUT HAS ABSOLUTE PRIORITY (DATE / TIME)
    if (context.stage === "DATE" || context.stage === "TIME" ||
      context.stage === "CONFIRM") {
      // 🔴 CHECK FOR NEGATIVE BOOKING — allow user to cancel during DATE/TIME/CONFIRM
      if (isNegativeForBooking(text) || containsAny(text, ["لا", "ما", "مش", "مو", "موش", "بديش"])) {
        console.log("🔴 [NEGATIVE BOOKING] Detected during DATE/TIME/CONFIRM stage", {
          sessionId,
          stage: context.stage,
          text
        });
        updateContext(senderId, {
          intent: undefined,
          stage: "SERVICE",
          serviceId: undefined,
          serviceName: undefined,
          date: undefined,
          time: undefined,
          bookingPrompt: undefined,
          afterIdentity: undefined
        });
        const message = "تمام. اذا بدك أي استفسار احكيلي";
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

      const selectedAgent = selectAgent(context, text);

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
    if (context.stage === "SERVICE" && context.serviceId && !context.inquiryType) {
      const inquiry = parseInquiryType(text);

      if (inquiry) {
        updateContext(senderId, {
          inquiryType: inquiry,
          inquiryMode: "NONE",
        });

        context = getContext(senderId);
        console.log("🧠 INQUIRY INFERRED:", inquiry);
      }
    }
    // 🔹 INTENT PARSING — SINGLE SOURCE OF TRUTH
    try {
      // 🟠 MODIFY INTENT OVERRIDE (BEFORE PARSING LOCK)
      // Detect explicit modify keywords and override any previous intent
      // BUT: Don't trigger if we're actively in a booking flow or service flow
      if (context.stage === "SERVICE" && context.authToken) {
        // Skip modify override if we're in active service selection OR active service flow
        const isActiveBookingFlow =
          (!context.serviceId &&
            (context.afterIdentity === "BOOK_APPOINTMENT" || context.intent === "BOOK_APPOINTMENT")) ||
          // Also skip if we're in an active service flow step
          context.maritalStep ||
          context.identityIssuanceStep ||
          context.passportIssuanceStep ||
          context.birthStep ||
          context.deathStep ||
          context.certificateStep ||
          context.restoreCitizenshipStep ||
          context.drivingLicenseStep ||
          context.pendingQuestion;

        // 🔒 Skip modify override if text contains inquiry signals — e.g. "بدي استفسر عن سعر تغيير مكان السكن"
        const inquirySignals = ["استفسر", "استفسار", "سعر", "رسوم", "تكلفة", "كم بتكلف", "مستندات", "أوراق", "اوراق", "وثائق"];
        const textHasInquirySignal = inquirySignals.some(s => text.includes(s));
        if (!isActiveBookingFlow && !textHasInquirySignal) {
          const modifyKeywords = ["اعدل", "عدل", "تعديل", "تغيير", "احرف", "بدي اعدل", "بدي أعدل", "أبدي اعدل"];
          if (modifyKeywords.some(keyword => text.toLowerCase().includes(keyword))) {
            console.log("🟠 [MODIFY OVERRIDE] Modify keywords detected, setting MODIFY_APPOINTMENT intent", {
              sessionId,
              text
            });
            updateContext(senderId, {
              intent: "MODIFY_APPOINTMENT",
            });
            context = getContext(senderId);
          }
        } else {
          console.log("🟢 [MODIFY SKIP] Skipping modify override - active booking/service flow", {
            sessionId,
            text,
            afterIdentity: context.afterIdentity,
            serviceId: context.serviceId,
            maritalStep: context.maritalStep,
            identityIssuanceStep: context.identityIssuanceStep,
            passportIssuanceStep: context.passportIssuanceStep,
            birthStep: context.birthStep
          });
        }
      }

      // 🔴 CANCEL INTENT OVERRIDE (BEFORE PARSING LOCK)
      // Detect explicit cancel keywords and override any previous intent
      if (context.stage === "SERVICE" && context.authToken) {
        const cancelKeywords = ["ألغي", "الغي", "الغاء", "ألغى", "إلغاء", "الغي الموعد", "ألغي الموعد", "بدي ألغي"];
        if (cancelKeywords.some(keyword => text.toLowerCase().includes(keyword))) {
          console.log("🔴 [CANCEL OVERRIDE] Cancel keywords detected, setting CANCEL_APPOINTMENT intent", {
            sessionId,
            text
          });
          updateContext(senderId, {
            intent: "CANCEL_APPOINTMENT",
          });
          context = getContext(senderId);
        }
      }

      function shouldParseIntent(ctx: ConversationContext) {
        if (ctx.stage === "IDENTITY") return false;
        // 🛑 CRITICAL: no intent parsing during structured input
        if (ctx.stage === "DATE" || ctx.stage === "TIME") return false;
        if (ctx.afterIdentity === "BOOK_APPOINTMENT") return false;
        if (ctx.modifyFlow?.step) return false;
        if (ctx.cancelFlow?.step) return false;
        if (ctx.inquiryType) return false;
        if (ctx.inquiryMode === "WAITING_FOR_TYPE") return false;

        // 🔒 Skip intent parsing if any service flow step is active
        if (
          ctx.identityIssuanceStep ||
          ctx.passportIssuanceStep ||
          (ctx.maritalStep && ctx.maritalStep !== "DONE") ||
          ctx.birthStep ||
          ctx.deathStep ||
          ctx.certificateStep ||
          ctx.restoreCitizenshipStep ||
          ctx.drivingLicenseStep ||
          ctx.pendingQuestion
        ) {
          return false;
        }

        // 🛑 CRITICAL: LOCK BOOKING INTENT during service selection
        if (ctx.intent === "BOOK_APPOINTMENT" && !ctx.serviceId) {
          return false;
        }

        // 🛑 SKIP PARSING: Don't override explicit MODIFY or CANCEL intents
        if (ctx.intent === "MODIFY_APPOINTMENT" || ctx.intent === "CANCEL_APPOINTMENT") {
          return false;
        }

        return true;
      }
      // 🛑 HARD INQUIRY OVERRIDE (BEFORE INTENT)
      if (
        context.stage === "SERVICE" && !context.inquiryType
      ) {
        const inquiry = parseInquiryType(text);
        if (inquiry) {
          updateContext(senderId, {
            inquiryType: inquiry,
            inquiryMode: "NONE",
          });

          context = getContext(senderId);
          console.log("🧠 HARD INQUIRY OVERRIDE:", inquiry);
        }
      }
      // 🔒 OPTION 2: Inquiry does NOT change intent
      if (context.inquiryType && context.serviceId) {
        console.log("🔒 Inquiry active — intent parsing skipped");
        // بس نمنع intent parsing، مش نوقف الطلب
      } else {
        const shouldRunStandardIntentParse = shouldParseIntent(context);
        const shouldRunTerminalIntentParse =
          !shouldRunStandardIntentParse && shouldForceTerminalIntentParse(text);

        if (shouldRunStandardIntentParse || shouldRunTerminalIntentParse) {
        const parsed = await parseIntent(text);
          const mappedIntent = mapRasaIntent(parsed.name);

          if (shouldRunStandardIntentParse || mappedIntent === "THANKS") {
            updateContext(senderId, {
              intent: mappedIntent,
              intentConfidence: parsed.confidence,
            });
            context = getContext(senderId);
          }

          console.log("🧠 INTENT PARSED", {
            ...parsed,
            forcedTerminalParse: shouldRunTerminalIntentParse,
            mappedIntent,
          });
        }
      }

    } catch (error) {
      console.error("🤖 [RASA INTENT ERROR]", {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
        inputText: text
      });
    }

    // 🙋 GREET INTENT — Respond with Arabic welcome message
    if (context.intent === "GREET") {
      console.log("🙋 [GREET] Greeting intent detected", { sessionId });
      // Clear the greet intent so the next message parses fresh
      updateContext(senderId, { intent: undefined });
      const message = INTENT_AUDIO_MESSAGES.GREET;
      updateContext(senderId, { lastBotMessage: message });
      const audio = getIntentPreGeneratedAudio("GREET");
      return res.json({
        ok: true,
        sessionId,
        stage: context.stage,
        message,
        audioBase64: audio.toString("base64"),
      });
    }

    if (context.intent === "THANKS") {
      console.log("🙏 [THANKS] Terminal thanks intent detected", { sessionId });
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        serviceAlternatives: undefined,
        date: undefined,
        time: undefined,
        bookingPrompt: undefined,
        inquiryType: undefined,
        inquiryMode: "NONE",
        inquiryInterrupt: undefined,
        afterIdentity: undefined,
        modifyFlow: undefined,
        cancelFlow: undefined,
        identityIssuanceStep: undefined,
        passportIssuanceStep: undefined,
        maritalStep: undefined,
        birthStep: undefined,
        deathStep: undefined,
        certificateStep: undefined,
        restoreCitizenshipStep: undefined,
        restoreCitizenshipPending: undefined,
        restoreCitizenshipResolved: undefined,
        drivingLicenseStep: undefined,
        pendingQuestion: undefined,
        intent: undefined,
        intentConfidence: undefined,
        lastBotMessage: INTENT_AUDIO_MESSAGES.THANKS,
      });

      const message = INTENT_AUDIO_MESSAGES.THANKS;
      const audio = getIntentPreGeneratedAudio("THANKS");

      return res.json({
        ok: true,
        sessionId,
        stage: context.stage,
        message,
        audioBase64: audio.toString("base64"),
        terminalIntent: "THANKS",
      });
    }

    // 🟢 BOOKING PROMPT DETECTION — After modify flow found no appointments
    // If the system just told the user they have no appointments and suggested booking,
    // detect affirmative or negative responses
    if (
      context.bookingPrompt === "WAITING_CONFIRM" &&
      context.stage === "SERVICE" &&
      !context.serviceId
    ) {
      const normalizedText = text.toLowerCase().trim();
      const affirmativeWords = ["اه", "نعم", "أيوه", "احجز", "بدي احجز", "حجز"];

      if (affirmativeWords.some(word => normalizedText.includes(word))) {
        console.log("🟢 [BOOKING PROMPT] Affirmative response detected, setting BOOK_APPOINTMENT intent", {
          sessionId,
          text: normalizedText
        });

        updateContext(senderId, {
          intent: "BOOK_APPOINTMENT",
          afterIdentity: "BOOK_APPOINTMENT", // ✅ Force optimized booking flow path
          bookingPrompt: undefined,
        });

        context = getContext(senderId);
      }
      else if (isNegativeForBooking(normalizedText) || containsAny(normalizedText, ["لا", "ما", "مش", "مو", "موش", "بديش"])) {
        console.log("🔴 [BOOKING PROMPT] Negative response detected, cancelling booking prompt", { sessionId, text: normalizedText });
        updateContext(senderId, {
          intent: undefined,
          bookingPrompt: undefined,
          stage: "SERVICE",
          serviceId: undefined,
          serviceName: undefined,
          date: undefined,
          time: undefined,
        });
        const message = "تمام. اذا بدك أي استفسار احكيلي";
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
    }

    // NEGATIVE BOOKING / STOP BOOKING — If user has booking intent but expresses negative, cancel the booking intent.
  const isInActiveServiceFlow = !!(
      context.identityIssuanceStep ||
      context.passportIssuanceStep ||
      (context.maritalStep && context.maritalStep !== "DONE") ||
      context.birthStep ||
      context.deathStep ||
      context.certificateStep ||
      context.restoreCitizenshipStep ||
      context.drivingLicenseStep ||
      context.pendingQuestion
    );

    if (
      !isInActiveServiceFlow &&      context.intent === "BOOK_APPOINTMENT" &&
      isNegativeForBooking(text)
    ) {
      console.log("🔒 NEGATIVE BOOKING detected — clearing BOOK_APPOINTMENT intent", { sessionId, text });
      updateContext(senderId, { intent: undefined, afterIdentity: undefined, bookingPrompt: undefined });
      const message = "تمام. اذا بدك أي استفسار احكيلي";
      updateContext(senderId, { lastBotMessage: message, stage: "SERVICE" });
      const audio = await textToSpeech(message);
      return res.json({ ok: true, sessionId, stage: "SERVICE", message, audioBase64: audio.toString("base64") });
    }

    // 🚫 NEGATIVE INQUIRY — stop inquiry flow or inquiry waiting
    if (
      (context.inquiryType || context.inquiryMode === "WAITING_FOR_TYPE" || context.intent === "INQUIRY") &&
      isNegativeForInquiry(text)
    ) {
      console.log("🔒 NEGATIVE INQUIRY detected — clearing inquiry", { sessionId, text });
      updateContext(senderId, { inquiryType: undefined, inquiryMode: "NONE", intent: undefined });
      const message = "تمام. اذا بدك استفسار تاني احكيلي";
      updateContext(senderId, { lastBotMessage: message, stage: "SERVICE" });
      const audio = await textToSpeech(message);
      return res.json({ ok: true, sessionId, stage: "SERVICE", message, audioBase64: audio.toString("base64") });
    }
    // 🔴 BOOKING intent without auth → force IDENTITY
    // ✅ ONLY if there is NO inquiry
    if (
      context.intent === "BOOK_APPOINTMENT" &&
      !context.authToken &&
      !context.inquiryType
    ) {
      // 🆕 PRE-IDENTITY SERVICE ROUTING
      // Before entering IDENTITY, detect what kind of service the user wants.
      // - Dedicated-flow services (هوية/جواز/زواج/...): save only the category hint.
      //   After OTP, identity.flow.ts routes to the correct flow for clarification questions.
      // - All other services: attempt semantic extraction and save serviceId directly.
      //   After OTP, identity.flow.ts skips re-asking and goes straight to DATE.
      if (!context.serviceId && !context.pendingServiceCategory) {
        const tNorm = text
          .trim()
          .toLowerCase()
          .replace(/[أإآ]/g, "ا")
          .replace(/ة/g, "ه");

        // Returns the dedicated-flow category if the text maps to a multi-step flow.
        function detectServiceCategory(t: string): typeof context.pendingServiceCategory {
          if (t.includes("هويه"))                                                   return "IDENTITY_ISSUANCE";
          if (t.includes("جواز"))                                                   return "PASSPORT_ISSUANCE";
          if (t.includes("زواج") || t.includes("طلاق") || t.includes("ارمل") || t.includes("توثيق")) return "MARITAL_STATUS";
          if (t.includes("مولود") || t.includes("تسجيل مولود"))                   return "BIRTH_REGISTRATION";
          if (t.includes("وفاه")  || t.includes("تسجيل وفاه"))                    return "DEATH_REGISTRATION";
          if (t.includes("شهاده"))                                                  return "CERTIFICATES";
          if (t.includes("رخصه")  || t.includes("سياقه") || t.includes("قياده"))  return "DRIVING_LICENSE";
          if (t.includes("استرداد جنسيه") || t.includes("استعاده الجنسيه"))       return "CITIZENSHIP";
          return undefined;
        }

        const detectedCategory = detectServiceCategory(tNorm);

        if (detectedCategory) {
          // ⛔ Dedicated-flow: save category + original text, NO sub-serviceId.
          // After OTP, identity.flow.ts will call the right flow handler.
          updateContext(senderId, {
            pendingServiceCategory: detectedCategory,
            pendingInitialText: text,
          });
          context = getContext(senderId);
          console.log("🏷️ [PRE-IDENTITY] Dedicated-flow category saved — will route after auth:", {
            sessionId,
            category: detectedCategory,
            text,
          });
        } else {
          // ✅ Non-dedicated service: extract serviceId directly via semantic search.
          try {
            const embeddingProvider = new AzureEmbeddingProvider();
            const semanticResults = await semanticSearchServices({
              query: text,
              provider: embeddingProvider,
              topK: 1,
            });
            if (
              semanticResults &&
              semanticResults.length > 0 &&
              semanticResults[0].score >= 0.45
            ) {
              const top = semanticResults[0];
              updateContext(senderId, {
                serviceId: top.serviceId,
                serviceName: top.canonicalName,
              });
              context = getContext(senderId);
              console.log("🧠 [PRE-IDENTITY] Service extracted from initial text:", {
                serviceId: top.serviceId,
                serviceName: top.canonicalName,
                score: top.score,
              });
            } else {
              console.log("🧠 [PRE-IDENTITY] No high-confidence match, will ask after auth");
            }
          } catch (err) {
            console.warn("⚠️ [PRE-IDENTITY] Semantic search failed, continuing:", err);
          }
        }
      }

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
    // 🟣 SPECIAL SERVICE RESOLUTION BEFORE INQUIRY
    // ⚠️ CRITICAL: Skip if pendingQuestion or active flow steps exist
    // Those should be handled by flow continuation code first
    if (
      !context.pendingQuestion &&
      !context.passportIssuanceStep &&
      !context.identityIssuanceStep &&
      !context.maritalStep &&
      context.stage === "SERVICE" &&
      context.inquiryType &&
      !context.serviceId
    ) {
      // 1️⃣ Identity Issuance
      const identityIssuance = await handleIdentityIssuanceFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      context = getContext(senderId);

      // إذا الهوية حددت خدمة
      if (context.serviceId && context.inquiryType) {
        // 🎯 Snapshot before agent may clear inquiryType from context
        const _svcId = context.serviceId;
        const _inquiryType = context.inquiryType;
        const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

        updateContext(senderId, {
          lastBotMessage: inquiryResponse.message,
          inquiryMode: "NONE",
        });

        const audio = await resolveInquiryAudio(_svcId, _inquiryType, inquiryResponse.message);

        return res.json({
          ok: true,
          sessionId,
          stage: "SERVICE",
          message: inquiryResponse.message,
          audioBase64: audio.toString("base64"),
        });
      }

      if (identityIssuance.handled && identityIssuance.response) {
        const audioBase64 = await finalizeResponseAudioBase64(identityIssuance.response);
        return res.json({
          ...identityIssuance.response,
          sessionId,
          audioBase64,
        });
      }

      //  Marital Status
      const maritalStatus = await handleMaritalStatusFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      context = getContext(senderId);

      if (maritalStatus && maritalStatus.handled && maritalStatus.response) {
        const audioBase64 = await finalizeResponseAudioBase64(maritalStatus.response);
        return res.json({
          ...maritalStatus.response,
          sessionId,
          audioBase64,
        });
      }

      // 2️⃣ Passport 
      const passportIssuance = await handlePassportIssuanceFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      context = getContext(senderId);

      if (context.serviceId && context.inquiryType) {
        // 🎯 Snapshot before agent may clear inquiryType from context
        const _svcId = context.serviceId;
        const _inquiryType = context.inquiryType;
        const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

        updateContext(senderId, {
          lastBotMessage: inquiryResponse.message,
          inquiryMode: "NONE",
        });

        const audio = await resolveInquiryAudio(_svcId, _inquiryType, inquiryResponse.message);

        return res.json({
          ok: true,
          sessionId,
          stage: "SERVICE",
          message: inquiryResponse.message,
          audioBase64: audio.toString("base64"),
        });
      }

      if (passportIssuance.handled && passportIssuance.response) {
        const audioBase64 = await finalizeResponseAudioBase64(passportIssuance.response);
        return res.json({
          ...passportIssuance.response,
          sessionId,
          audioBase64,
        });
      }
    }
    // 🔴 IDENTITY ISSUANCE — ONLY IF NOT PURE INQUIRY
    // ⚠️ CRITICAL: Skip if pendingQuestion or active flow steps exist
    if (
      !context.pendingQuestion &&
      !context.passportIssuanceStep &&
      !context.identityIssuanceStep &&
      !context.maritalStep &&
      !context.inquiryType
    ) {
      const identityIssuance = await handleIdentityIssuanceFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      if (identityIssuance.handled) {
        return res.json(identityIssuance.response);
      }
      // 🟠 PASSPORT ISSUANCE — SAME PATTERN
      const passportIssuance = await handlePassportIssuanceFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      if (passportIssuance.handled) {
        return res.json(passportIssuance.response);
      }
    }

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

    // 🔴 CANCEL FLOW CONTINUATION - Handle user responses during cancel flow
    // MUST come BEFORE modify intent check to prevent intent from overriding active cancellation
    if (context.cancelFlow) {
      console.log("🔴 [CANCEL FLOW] Handling flow continuation", {
        sessionId,
        step: context.cancelFlow.step,
        inputText: text
      });

      const cancelFlow = await handleCancelAppointmentFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      if (cancelFlow.handled) {
        const audioBase64 = await finalizeResponseAudioBase64(cancelFlow.response);
        return res.json({
          ...cancelFlow.response,
          sessionId,
          audioBase64,
        });
      }
    }

    // BUT: Don't initialize if user is in cancel flow (e.g., confirming cancellation)
    if (
      context.intent === "MODIFY_APPOINTMENT" &&
      !context.modifyFlow &&
      !context.cancelFlow // ✅ Don't override cancel flow
    ) {
      console.log("🎯 [MODIFY INTENT] Initializing modify flow", {
        sessionId,
        intent: context.intent,
        hasAuth: !!context.authToken
      });

      const modifyRes = await startModifyAppointment(senderId, context, SERVICE_API_BASE_URL);
      const audio = await textToSpeech(modifyRes.message);
      return res.json({
        ...modifyRes,
        sessionId,
        audioBase64: audio.toString("base64")
      });
    }

    // 🟢 MODIFY FLOW CONTINUATION - Handle user responses during modify flow
    if (context.modifyFlow) {
      console.log("🟢 [MODIFY FLOW] Handling flow continuation", {
        sessionId,
        step: context.modifyFlow.step,
        inputText: text
      });

      const modifyFlow = await handleModifyAppointmentFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      if (modifyFlow.handled) {
        const audioBase64 = await finalizeResponseAudioBase64(modifyFlow.response);
        return res.json({
          ...modifyFlow.response,
          sessionId,
          audioBase64,
        });
      }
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

      const cancelRes = await startCancelAppointment(senderId, context, SERVICE_API_BASE_URL);
      const audio = await textToSpeech(cancelRes.message);
      return res.json({
        ...cancelRes,
        sessionId,
        audioBase64: audio.toString("base64")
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
      const audioBase64 = await finalizeResponseAudioBase64(deathFlow.response);
      return res.json({
        ...deathFlow.response,
        sessionId,
        audioBase64,
      });
    }

    // 🟣 SPECIAL FLOW: Marital Status 
    const maritalStatus = await handleMaritalStatusFlow(
      senderId,
      text,
      context,
      SERVICE_API_BASE_URL
    );

    if (maritalStatus && maritalStatus.handled && maritalStatus.response) {
      return res.json({
        ...maritalStatus.response,
        sessionId,
      });
    }
    // 3) Delegate to appropriate agent
    const selectedAgent = selectAgent(context, text);

    // 🔴 FLOW CONTINUATION — NO AGENT BUT ACTIVE FLOW
    if (!selectedAgent) {

      // 1️⃣ Pending question MUST be answered by its flow
      if (context.pendingQuestion) {
        switch (context.pendingQuestion.flowOwner) {

          case "passport": {
            const result = await handlePassportIssuanceFlow(
              senderId,
              text,
              context,
              SERVICE_API_BASE_URL
            );

            if (result?.handled && result.response) {
              const audioBase64 = await finalizeResponseAudioBase64(result.response);
              return res.json({
                ...result.response,
                sessionId,
                audioBase64,
              });
            }

            // ✅ If flow resolved service for inquiry, handle it
            const refreshedContext = getContext(senderId);
            if (refreshedContext.serviceId && refreshedContext.inquiryType) {
              // 🎯 Snapshot before agent may clear inquiryType from context
              const _svcId = refreshedContext.serviceId;
              const _inquiryType = refreshedContext.inquiryType;
              const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

              updateContext(senderId, {
                lastBotMessage: inquiryResponse.message,
                inquiryMode: "NONE",
              });

              const audio = await resolveInquiryAudio(_svcId, _inquiryType, inquiryResponse.message);

              return res.json({
                ok: true,
                sessionId,
                stage: "SERVICE",
                message: inquiryResponse.message,
                audioBase64: audio.toString("base64"),
              });
            }

            break;
          }

          case "identity": {
            const result = await handleIdentityFlow(
              senderId,
              text,
              context,
              SERVICE_API_BASE_URL
            );

            if (result?.handled) {
              const audioBase64 = await finalizeResponseAudioBase64(result.response);
              return res.json({
                ...result.response,
                sessionId,
                audioBase64,
              });
            }
            break;
          }

          case "marital": {
            const result = await handleMaritalStatusFlow(
              senderId,
              text,
              context,
              SERVICE_API_BASE_URL
            );

            if (result?.handled && result.response) {
              const audioBase64 = await finalizeResponseAudioBase64(result.response);
              return res.json({
                ...result.response,
                sessionId,
                audioBase64,
              });
            }

            // ✅ If flow resolved service for inquiry, handle it
            const refreshedContext = getContext(senderId);
            if (refreshedContext.serviceId && refreshedContext.inquiryType) {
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

            break;
          }
        }
      }

      // 2️⃣ Even without pendingQuestion, active steps must continue
      if (context.passportIssuanceStep) {
        const result = await handlePassportIssuanceFlow(
          senderId,
          text,
          context,
          SERVICE_API_BASE_URL
        );

        if (result?.handled && result.response) {
          const audioBase64 = await finalizeResponseAudioBase64(result.response);
          return res.json({
            ...result.response,
            sessionId,
            audioBase64,
          });
        }

        // ✅ If flow resolved service for inquiry, handle it
        const refreshedContext = getContext(senderId);
        if (refreshedContext.serviceId && refreshedContext.inquiryType) {
          // 🎯 Snapshot before agent may clear inquiryType from context
          const _svcId = refreshedContext.serviceId;
          const _inquiryType = refreshedContext.inquiryType;
          const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

          updateContext(senderId, {
            lastBotMessage: inquiryResponse.message,
            inquiryMode: "NONE",
          });

          const audio = await resolveInquiryAudio(_svcId, _inquiryType, inquiryResponse.message);

          return res.json({
            ok: true,
            sessionId,
            stage: "SERVICE",
            message: inquiryResponse.message,
            audioBase64: audio.toString("base64"),
          });
        }
      }

      // 3️⃣ Identity Issuance flow continuation
      if (context.identityIssuanceStep) {
        const result = await handleIdentityIssuanceFlow(
          senderId,
          text,
          context,
          SERVICE_API_BASE_URL
        );

        if (result?.handled && result.response) {
          const audioBase64 = await finalizeResponseAudioBase64(result.response);
          return res.json({
            ...result.response,
            sessionId,
            audioBase64,
          });
        }

        // ✅ If flow resolved service for inquiry, handle it
        const refreshedContext = getContext(senderId);
        if (refreshedContext.serviceId && refreshedContext.inquiryType) {
          // 🎯 Snapshot before agent may clear inquiryType from context
          const _svcId = refreshedContext.serviceId;
          const _inquiryType = refreshedContext.inquiryType;
          const inquiryResponse = await inquiryAgent.processMessage(senderId, text);

          updateContext(senderId, {
            lastBotMessage: inquiryResponse.message,
            inquiryMode: "NONE",
          });

          const audio = await resolveInquiryAudio(_svcId, _inquiryType, inquiryResponse.message);

          return res.json({
            ok: true,
            sessionId,
            stage: "SERVICE",
            message: inquiryResponse.message,
            audioBase64: audio.toString("base64"),
          });
        }
      }
      // 4️⃣ Cancel Appointment flow continuation
      if (context.cancelFlow) {
        const result = await handleCancelAppointmentFlow(
          senderId,
          text,
          context,
          SERVICE_API_BASE_URL
        );

        if (result?.handled && result.response) {
          const audioBase64 = await finalizeResponseAudioBase64(result.response);
          return res.json({
            ...result.response,
            sessionId,
            audioBase64,
          });
        }
      }
    }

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
      } catch (error) {
        console.error("❌ [DUPLICATE CHECK] Error:", error);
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
        // 🎯 Snapshot before agent/tool clears inquiryType from context
        const _preAgentSvcId = context.serviceId;
        const _preAgentInquiryType = context.inquiryType;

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

        // Use pre-generated audio if already attached by the tool (e.g. FetchServiceInfoTool);
        // otherwise resolve via passport pre-gen check → TTS fallback.
        const audioBase64 = (agentResponse as any).audioBase64
          ? await finalizeResponseAudioBase64({
              message: agentResponse.message,
              audioBase64: (agentResponse as any).audioBase64,
            })
          : (await resolveInquiryAudio(_preAgentSvcId, _preAgentInquiryType, agentResponse.message)).toString("base64");

        console.log("🤖 [AGENT DELEGATION] END - context check", {
          sessionId,
          afterIdentity: getContext(senderId).afterIdentity
        });
        return res.json({
          ok: true,
          sessionId,
          stage: agentResponse.stage,
          message: agentResponse.message,
          audioBase64,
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
        }
      }
    }
    return res.status(500).json({ ok: false, message: errorMessage });
  }
});

export default router;