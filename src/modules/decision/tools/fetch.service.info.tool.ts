import { updateContext, type ConversationContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { textToSpeech } from "../../../voice/textToSpeech";
import { InquiryTool, type InquiryToolResult } from "../agent/inquiry.agent";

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
      const price = service.price != null ? `${service.price} ${service.currency ?? ""}` : "مجانية";
      const docs = service.documents ?? [];
      const docsText = docs.length > 0 ? docs.map((d: any) => d.voiceText).join(" ") : "ما في مستندات مطلوبة.";

      const message = `سعر الخدمة ${price}.\nوالمستندات المطلوبة هي: ${docsText}\nبدك أحجزلك موعد؟`;

      updateContext(sessionId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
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
      const price =
        service.price != null
          ? `${service.price} ${service.currency ?? ""}`
          : "مجانية";

      updateContext(sessionId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
      });

      const message = `رسوم الخدمة ${price}.\nبدك أحجزلك موعد؟`;

      updateContext(sessionId, {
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

      updateContext(sessionId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
      });

      const message = `${docsText}\nبدك أحجزلك موعد لهاي الخدمة؟`;

      updateContext(sessionId, {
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