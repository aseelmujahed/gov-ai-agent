// identity.issuance.tool.ts
import { updateContext, type ConversationContext } from "../conversation.state";
import { handleIdentityIssuanceFlow } from "../flows for services/identityIssuance.flow";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class IdentityIssuanceTool extends BookingTool {
  isSpecialFlow = true;
  name = "IdentityIssuanceTool";

  canHandle(context: ConversationContext, text: string): boolean {
    if (context.stage !== "SERVICE") return false;

    if (context.deathStep) return true;

    const normalizedText = this.normalize(text);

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
      "رخصة", "مواطنة", "إعادة", "ميت", "متوفى"
    ];

    const hasOtherService = otherServices.some(kw => normalizedText.includes(this.normalize(kw)));

    return identityKeywords.some(kw => normalizedText.includes(this.normalize(kw))) && !hasOtherService;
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
