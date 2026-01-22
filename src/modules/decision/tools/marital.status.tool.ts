import { updateContext, type ConversationContext } from "../conversation.state";
import { handleMaritalStatusFlow } from "../flows for services/maritalStatus.flow";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class MaritalStatusTool extends BookingTool {
  isSpecialFlow = true;
  name = "MaritalStatusTool";

  canHandle(context: ConversationContext, text: string): boolean {
    // Only handle if in SERVICE stage and not yet in marital status flow
    if (context.stage !== "SERVICE" || context.maritalStep) return false;

    const normalizedText = this.normalize(text);
    
    // Marital status triggers
    const maritalKeywords = [
      "حالة اجتماعية",
      "زواج",
      "أرمل",
      "ارمل",
      "مطلق",
      "شهادة زواج",
      "وثيقة زواج",
      "marriage",
      "marital",
      "تصريح زواج",
      "عقد زواج"
    ];

    // Don't match if user is asking about other services
    const otherServices = [
      "ولادة", "مولود", "وفاة", "هوية", "إصدار", "شهادة", 
      "رخصة", "بدل", "مواطنة", "إعادة", "ميت", "متوفى"
    ];

    const hasOtherService = otherServices.some(kw => normalizedText.includes(this.normalize(kw)));
    
    return maritalKeywords.some(kw => normalizedText.includes(this.normalize(kw))) && !hasOtherService;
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
      
      const result = await handleMaritalStatusFlow(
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
      console.error("[MaritalStatusTool] Error:", error);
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
