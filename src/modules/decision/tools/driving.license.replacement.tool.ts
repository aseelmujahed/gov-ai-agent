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

    // اسمح بالاستمرار إذا الفلو شغال
    if (context.drivingLicenseStep) return true;

    const normalizedText = this.normalize(text);

    // Driving license replacement triggers
    const drivingKeywords = [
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
    // Don't match if user is asking about other services
    const otherServices = [
      "ولادة", "مولود", "وفاة", "هوية", "حالة اجتماعية", "زواج", "شهادة",
      "مواطنة", "إعادة", "ميت", "متوفى"
    ];

    const hasOtherService = otherServices.some(kw => normalizedText.includes(this.normalize(kw)));

    return drivingKeywords.some(kw => normalizedText.includes(this.normalize(kw))) && !hasOtherService;
  }

  private normalize(text: string): string {
    return (text ?? "")
      .trim()
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)])
      .replace(/[؟?!.،,]/g, "")
      .replace(/\s+/g, " ");
  }
  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
  try {
    const SERVICE_API_BASE_URL = "http://localhost:4000";

    // ✅ 1. تحليل النص من أول لحظة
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

// ✅ NEW LICENSE — FIRST TIME
const isNew =
  normalized.includes("اول مره") ||
  normalized.includes("أول مرة") ||
  normalized.includes("اول مرة") ||
  normalized.includes("لاول مره") ||
  normalized.includes("لأول مرة") ||
  normalized.includes("رخصة جديدة") ||
  normalized.includes("رخصه جديده");

  // ✅ 1) Explicit type from first message → finalize directly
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
      audioBase64: audio.toString("base64"),
    },
  };
}
const isChange =
  normalized.includes("تغيير") ||
  normalized.includes("تبديل") ||
  normalized.includes("بدل");


// ✅ 2) Generic "إصدار رخصة" → ask clarification
if (!context.drivingLicenseStep) {
  updateContext(sessionId, {
    drivingLicenseStep: "REASON",
    serviceLocked: true,
  });

  const message = isChange
    ? "تمام. تغيير رخصة سياقة: بدك بدل فاقد ولا بدل تالف؟"
    : "تمام. إصدار رخصة سياقة: بدك لأول مرة، ولا بدل فاقد، ولا بدل تالف؟";

  updateContext(sessionId, { lastBotMessage: message });
  const audio = await textToSpeech(message);

  return {
    success: true,
    response: {
      message,
      stage: "SERVICE",
      audioBase64: audio.toString("base64"),
    },
  };
}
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
