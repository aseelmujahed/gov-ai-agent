import { updateContext, type ConversationContext } from "../conversation.state";
import { handleRestoreCitizenshipFlow } from "../flows for services/restoreCitizenship.flow";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class RestoreCitizenshipTool extends BookingTool {
  isSpecialFlow = true;
  name = "RestoreCitizenshipTool";

  canHandle(context: ConversationContext, text: string): boolean {
    // Only handle if in SERVICE stage and not yet in restore citizenship flow
    if (context.stage !== "SERVICE" || context.restoreCitizenshipStep) return false;

    const normalizedText = this.normalize(text);
    
    // Restore citizenship triggers
    const citizenshipKeywords = [
      "إعادة المواطنة",
      "اعادة المواطنة",
      "استعادة المواطنة",
      "تجنيس",
      "جنسية",
      "مواطنة",
      "citizenship",
      "restore",
      "إعادة الجنسية",
      "استرجاع الجنسية"
    ];

    // Don't match if user is asking about other services
    const otherServices = [
      "ولادة", "مولود", "وفاة", "هوية", "إصدار", "حالة اجتماعية", "زواج", "شهادة",
      "رخصة", "بدل", "ميت", "متوفى"
    ];

    const hasOtherService = otherServices.some(kw => normalizedText.includes(this.normalize(kw)));
    
    return citizenshipKeywords.some(kw => normalizedText.includes(this.normalize(kw))) && !hasOtherService;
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
      
      const result = await handleRestoreCitizenshipFlow(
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
      console.error("[RestoreCitizenshipTool] Error:", error);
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
