import { updateContext, type ConversationContext } from "../conversation.state";
import { handleBirthRegistrationFlow } from "../flows for services/birthRegistration.flow";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class BirthRegistrationTool extends BookingTool {
  isSpecialFlow = true;
  name = "BirthRegistrationTool";

  canHandle(context: ConversationContext, text: string): boolean {
    console.log("🔥 BIRTH TOOL CALLED WITH:", text);

    // Only handle if in SERVICE stage and not yet in birth flow
    // if (context.stage !== "SERVICE" || context.birthStep) return false;
    if (context.stage !== "SERVICE") return false;
    if (context.birthStep) return true;

    const normalizedText = this.normalize(text);
    const deathKeywords = [
      "وفاة",
      "وفاه",
      "ميت",
      "متوفى",
      "متوفي",
      "death"
    ];

    if (deathKeywords.some(k => normalizedText.includes(this.normalize(k)))) {
      console.log("🔥 BIRTH death check:", normalizedText);
      return false;
    }

    const birthKeywords = [
      "تسجيل مولود",
      "مولود",
      "ولادة",
      "تسجيل ولادة",
      "newborn",
      "birth",
      "تسجيل الولادة"
    ];

    // Don't match if user is asking about other services
    const otherServices = [
      "هوية", "إصدار", "حالة اجتماعية", "زواج", "شهادة",
      "رخصة", "بدل", "مواطنة", "إعادة"
    ];

    const hasOtherService = otherServices.some(kw => normalizedText.includes(this.normalize(kw)));

    return birthKeywords.some(kw => normalizedText.includes(this.normalize(kw))) && !hasOtherService;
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

      const result = await handleBirthRegistrationFlow(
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
      console.error("[BirthRegistrationTool] Error:", error);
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
