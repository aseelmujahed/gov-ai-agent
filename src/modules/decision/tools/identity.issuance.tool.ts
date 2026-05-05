// identity.issuance.tool.ts
import { updateContext, type ConversationContext } from "../conversation.state";
import { handleIdentityIssuanceFlow } from "../flows for services/identityIssuance.flow";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import { normalize } from "../identityIssuance.matcher";

export class IdentityIssuanceTool extends BookingTool {
  isSpecialFlow = true;
  name = "IdentityIssuanceTool";

  canHandle(context: ConversationContext, text: string): boolean {
    if (context.stage !== "SERVICE") return false;

    if (context.deathStep) return true;

    const normalizedText = normalize(text);

    // Identity issuance triggers
    const identityKeywords = [
      "هوية",
      "إصدار هوية",
      "اصدار هوية",
      "بطاقة هوية",
      "رقم وطني",
      "وثيقة هوية",
      "identity",
      "national id",
      "بطاقة وطنية"
    ];

    // Don't match if user is asking about other services
    const otherServices = [
      "ولادة", "مولود", "وفاة", "حالة اجتماعية", "زواج", "شهادة",
      "رخصة", "مواطنة", "إعادة", "ميت", "متوفى" , "الرخصه"
    ];

    const hasOtherService = otherServices.some(kw => normalizedText.includes(normalize(kw)));

    return identityKeywords.some(kw => normalizedText.includes(normalize(kw))) && !hasOtherService;
  }


  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    try {
      const SERVICE_API_BASE_URL = "http://localhost:4000";

      const result = await handleIdentityIssuanceFlow(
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
      console.error("[IdentityIssuanceTool] Error:", error);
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
