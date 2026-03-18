import { updateContext, type ConversationContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { textToSpeech } from "../../../voice/textToSpeech";
import { InquiryTool, type InquiryToolResult } from "../agent/inquiry.agent";
import { convertCurrency } from "../../../utils/currency.util";
import { formatCurrencyForVoice } from "../../../utils/currencyVoice.util";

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
        const amountILS = convertCurrency(service.price, service.currency || "JOD", "ILS");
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
        const amountILS = convertCurrency(service.price, service.currency || "JOD", "ILS");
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