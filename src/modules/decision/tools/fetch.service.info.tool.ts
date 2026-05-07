import { updateContext, type ConversationContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { textToSpeech } from "../../../voice/textToSpeech";
import { InquiryTool, type InquiryToolResult } from "../agent/inquiry.agent";
import { formatCurrencyForVoice } from "../../../utils/currencyVoice.util";
import { getIdentityDocsPriceAudio, getIdentityDocumentsAudio, isIdentityService } from "../identityPreGeneratedAudio";
import { getPassportDocumentsAudio, getPassportDocsPriceAudio, isPassportService } from "../passportPreGeneratedAudio";

export class FetchServiceInfoTool extends InquiryTool {
  name = "FetchServiceInfoTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "SERVICE" && !!context.inquiryType && !!context.serviceId;
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<InquiryToolResult> {
    const serviceRes = await fetchServiceById(
      "http://localhost:4000",
      context.serviceId!
    );

    if (!serviceRes?.service) {
      const message = "صار في مشكلة وأنا بجيب معلومات الخدمة.";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "SERVICE",
          audioBase64: audio.toString("base64")
        }
      };
    }

    const service = serviceRes.service;

    // BOTH inquiry
    if (context.inquiryType === "BOTH") {
      let priceText = "مجانية";
      if (service.price != null) {
      const amountILS = Number(service.price);
priceText = formatCurrencyForVoice(amountILS, "ILS", "ar");
      }
      const docs = service.documents ?? [];
      const docsText = docs.length > 0 ? docs.map((d: any) => d.voiceText).join(" ") : "ما في مستندات مطلوبة.";

      // ✅ Skip booking prompt if this is an inquiry interrupt
      const message = context.inquiryInterrupt
        ? `سعر الخدمة ${priceText}.\nوالمستندات المطلوبة هي: ${docsText}`
        : `سعر الخدمة ${priceText}.\nوالمستندات المطلوبة هي: ${docsText}\nبدك أحجزلك موعد؟`;

      updateContext(sessionId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        // ✅ Only set bookingPrompt if NOT an interrupt
        ...(context.inquiryInterrupt ? {} : { bookingPrompt: "WAITING_CONFIRM" }),
        lastBotMessage: message,
      });

      // 🎯 PASSPORT PRE-GENERATED AUDIO RULE (BOTH)
      // NEVER call TTS for passport BOTH responses when pre-generated audio exists.
      if (!context.inquiryInterrupt && isPassportService(context.serviceId)) {
        const preGen = getPassportDocsPriceAudio(context.serviceId!);
        if (preGen) {
          console.log(`[PASSPORT AUDIO] ✅ FetchServiceInfoTool: DOCS_PRICE pre-gen used — TTS skipped: ${context.serviceId}`);
          return {
            success: true,
            response: { message, stage: "SERVICE", audioBase64: preGen.toString("base64") }
          };
        }
        console.warn(`[PASSPORT AUDIO] ⚠️ FetchServiceInfoTool: DOCS_PRICE file missing for ${context.serviceId} — falling back to TTS`);
      }

      if (!context.inquiryInterrupt && isIdentityService(context.serviceId)) {
        const preGen = getIdentityDocsPriceAudio(context.serviceId!);
        if (preGen) {
          console.log(`[IDENTITY AUDIO] ✅ FetchServiceInfoTool: DOCS_PRICE pre-gen used — TTS skipped: ${context.serviceId}`);
          return {
            success: true,
            response: { message, stage: "SERVICE", audioBase64: preGen.toString("base64") }
          };
        }
        console.warn(`[IDENTITY AUDIO] ⚠️ FetchServiceInfoTool: DOCS_PRICE file missing for ${context.serviceId} — falling back to TTS`);
      }

      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "SERVICE",
          audioBase64: audio.toString("base64")
        }
      };
    }

    // PRICE inquiry
    if (context.inquiryType === "PRICE") {
      let priceText = "مجانية";
      if (service.price != null) {
        const amountILS = Number(service.price);
priceText = formatCurrencyForVoice(amountILS, "ILS", "ar");
      }

      // ✅ Skip booking prompt if this is an inquiry interrupt
      const message = context.inquiryInterrupt
        ? `رسوم الخدمة ${priceText}.`
        : `رسوم الخدمة ${priceText}.\nبدك أحجزلك موعد؟`;

      updateContext(sessionId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        // ✅ Only set bookingPrompt if NOT an interrupt
        ...(context.inquiryInterrupt ? {} : { bookingPrompt: "WAITING_CONFIRM" }),
        lastBotMessage: message,
      });

      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "SERVICE",
          audioBase64: audio.toString("base64")
        }
      };
    }

    // DOCUMENTS inquiry
    if (context.inquiryType === "DOCUMENTS") {
      const docs = service.documents ?? [];

      const docsText =
        docs.length > 0
          ? docs.map((d: any) => d.voiceText).join(" ")
          : "ما في مستندات مطلوبة.";

      // ✅ Skip booking prompt if this is an inquiry interrupt
      const message = context.inquiryInterrupt
        ? docsText  // Just the documents, no prompt
        : `${docsText}\nبدك أحجزلك موعد لهاي الخدمة؟`;  // Documents + prompt

      updateContext(sessionId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        // ✅ Only set bookingPrompt if NOT an interrupt
        ...(context.inquiryInterrupt ? {} : { bookingPrompt: "WAITING_CONFIRM" }),
        lastBotMessage: message,
      });

      // 🎯 PASSPORT PRE-GENERATED AUDIO RULE (DOCUMENTS)
      // NEVER call TTS for passport DOCUMENTS responses when pre-generated audio exists.
      if (!context.inquiryInterrupt && isPassportService(context.serviceId)) {
        const preGen = getPassportDocumentsAudio(context.serviceId!);
        if (preGen) {
          console.log(`[PASSPORT AUDIO] ✅ FetchServiceInfoTool: DOCUMENTS pre-gen used — TTS skipped: ${context.serviceId}`);
          return {
            success: true,
            response: { message, stage: "SERVICE", audioBase64: preGen.toString("base64") }
          };
        }
        console.warn(`[PASSPORT AUDIO] ⚠️ FetchServiceInfoTool: DOCUMENTS file missing for ${context.serviceId} — falling back to TTS`);
      }

      if (!context.inquiryInterrupt && isIdentityService(context.serviceId)) {
        const preGen = getIdentityDocumentsAudio(context.serviceId!);
        if (preGen) {
          console.log(`[IDENTITY AUDIO] ✅ FetchServiceInfoTool: DOCUMENTS pre-gen used — TTS skipped: ${context.serviceId}`);
          return {
            success: true,
            response: { message, stage: "SERVICE", audioBase64: preGen.toString("base64") }
          };
        }
        console.warn(`[IDENTITY AUDIO] ⚠️ FetchServiceInfoTool: DOCUMENTS file missing for ${context.serviceId} — falling back to TTS`);
      }

      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "SERVICE",
          audioBase64: audio.toString("base64")
        }
      };
    }

    // Fallback
    const message = "عذراً، نوع الاستفسار غير مدعوم.";
    updateContext(sessionId, { lastBotMessage: message });
    const audio = await textToSpeech(message);
    return {
      success: true,
      response: {
        message,
        stage: "SERVICE",
        audioBase64: audio.toString("base64")
      }
    };
  }
}