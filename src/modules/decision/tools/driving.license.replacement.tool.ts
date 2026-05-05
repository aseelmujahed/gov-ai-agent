import { updateContext, type ConversationContext } from "../conversation.state";
import { handleDrivingLicenseReplacementFlow } from "../flows for services/drivingLicenseReplacement.flow";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import { finalizeDrivingLicenseService } 
from "../flows for services/drivingLicenseReplacement.flow";
export class DrivingLicenseReplacementTool extends BookingTool {
  isSpecialFlow = true;
  name = "DrivingLicenseReplacementTool";

  canHandle(context: ConversationContext, text: string): boolean {
    if (context.stage !== "SERVICE") return false;

    // allow continuation if flow already started
    if (context.drivingLicenseStep) return true;

    const normalizedText = this.normalize(text);

    const drivingKeywords = [
      "الرخصه",
      "رخصة",
      "رخصة سائق",
      "رخصة قيادة",
      "بدل فاقد",
      "بدل تالف",
      "اصدار",
      "استخراج",
      "اول مرة",
      "رخصة جديدة",
      "license",
      "driving"
    ];

    const otherServices = [
      "ولادة",
      "مولود",
      "وفاة",
      "هوية",
      "حالة اجتماعية",
      "زواج",
      "شهادة",
      "مواطنة",
      "إعادة",
      "ميت",
      "متوفى",
      "هوية"
    ];

    const hasOtherService = otherServices.some(kw =>
      normalizedText.includes(this.normalize(kw))
    );

    return (
      drivingKeywords.some(kw =>
        normalizedText.includes(this.normalize(kw))
      ) && !hasOtherService
    );
  }

  private normalize(text: string): string {
    return (text ?? "")
      .trim()
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[٠-٩]/g, d =>
        "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]
      )
      .replace(/[؟?!.،,]/g, "")
      .replace(/\s+/g, " ");
  }

  async execute(
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<ToolResult> {
    try {
      const SERVICE_API_BASE_URL = "http://localhost:4000";
      const normalized = this.normalize(text);

      const isDamaged =
        normalized.includes("تالف") ||
        normalized.includes("تالفة") ||
        normalized.includes("مكسور") ||
        normalized.includes("ممزق");

      const isLost =
        normalized.includes("فاقد") ||
        normalized.includes("ضايع") ||
        normalized.includes("مفقود") ||
        normalized.includes("انسرقت");

      const isNew =
        normalized.includes("اول مره") ||
        normalized.includes("اول مرة") ||
        normalized.includes("لاول مره") ||
        normalized.includes("لاول مرة") ||
        normalized.includes("رخصة جديدة") ||
        normalized.includes("رخصه جديده");

        const isRenew =
  normalized.includes("تجديد") ||
  normalized.includes("اجدد") ||
  normalized.includes("أجدد") ||
  normalized.includes("انتهت") ||
  normalized.includes("منتهية") ||
  normalized.includes("انتهاء");

      const isChange =
        normalized.includes("تغيير") ||
        normalized.includes("لتغيير") ||
        normalized.includes("تبديل"); 

      // 🔹 CHANGE ⇒ DAMAGED مباشرة
      if (!context.drivingLicenseStep && isChange && !isLost && !isNew) {
        const result = await finalizeDrivingLicenseService(
          sessionId,
          SERVICE_API_BASE_URL,
          "DAMAGED"
        );

        const message = result.message;
        updateContext(sessionId, { lastBotMessage: message });
        const audio = await textToSpeech(message);

        return {
          success: true,
          response: {
            message,
            stage: result.stage,
            audioBase64: audio.toString("base64")
          }
        };
      }

      // 🔹 تصحيح لغوي: تغيير + فاقد
      if (!context.drivingLicenseStep && isChange && isLost) {
        const message =
          "إذا الرخصة ضاعت، هاي خدمة إصدار بدل فاقد، مش تغيير. بدك نكمل كإصدار بدل فاقد؟";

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
      // 🔹 RENEW LICENSE (user asked about renewal)
if (!context.drivingLicenseStep && isRenew) {
  const message = "تمام تجديد الرخصة بدل تالف ولا بدل فاقد؟";

  updateContext(sessionId, {
    drivingLicenseStep: "ASK_REPLACEMENT_TYPE",
    serviceLocked: true,
    lastBotMessage: message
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

      // 🔹 explicit intent from first message
      if (!context.drivingLicenseStep && (isLost || isDamaged || isNew)) {
        const result = await finalizeDrivingLicenseService(
          sessionId,
          SERVICE_API_BASE_URL,
          isLost ? "LOST" : isDamaged ? "DAMAGED" : "NEW"
        );

        const message = result.message;
        updateContext(sessionId, { lastBotMessage: message });
        const audio = await textToSpeech(message);

        return {
          success: true,
          response: {
            message,
            stage: result.stage,
            audioBase64: audio.toString("base64")
          }
        };
      }

      // 🔹 generic issuance → ask clarification
      if (!context.drivingLicenseStep) {
        updateContext(sessionId, {
          drivingLicenseStep: "REASON",
          serviceLocked: true
        });

        const message = isChange
          ? "تمام. تغيير رخصة سياقة يعني بدل تالف. نكمل؟"
          : "تمام. إصدار رخصة سياقة: بدك لأول مرة، ولا بدل فاقد، ولا بدل تالف؟";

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

      // 🔹 continue flow
      const result = await handleDrivingLicenseReplacementFlow(
        sessionId,
        text,
        context,
        SERVICE_API_BASE_URL
      );

      if (result.handled && result.response) {
        const message = result.response.message || "حدث خطأ غير متوقع.";
        updateContext(sessionId, { lastBotMessage: message });
        const audio = await textToSpeech(message);

        return {
          success: true,
          response: {
            message,
            stage: result.response.stage || context.stage,
            audioBase64: audio.toString("base64")
          }
        };
      }

      return { success: false };
    } catch (error) {
      console.error("[DrivingLicenseReplacementTool] Error:", error);

      const message = "عذراً، حدث خطأ. يرجى المحاولة مرة أخرى.";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);

      return {
        success: true,
        response: {
          message,
          stage: context.stage,
          audioBase64: audio.toString("base64")
        }
      };
    }
  }
}