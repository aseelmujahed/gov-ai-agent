// passport.issuance.tool.ts
import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import { handlePassportIssuanceFlow } from "../flows for services/passportIssuance.flow";

export class PassportIssuanceTool extends BookingTool {
  isSpecialFlow = true;
  name = "PassportIssuanceTool";

  canHandle(context: ConversationContext, text: string): boolean {
    // Continue if already in passport flow
    if (context.passportIssuanceStep) return true;

    // Only handle if in SERVICE stage
    if (context.stage !== "SERVICE") return false;

    const normalizedText = this.normalize(text);

    // Passport-related keywords
    const passportKeywords = [
      "جواز",
      "جواز سفر",
      "اصدار جواز",
      "إصدار جواز",
      "تجديد جواز",
      "بدل جواز",
      "passport",
    ];

    // Exclude other services explicitly
    const otherServices = [
      "هوية",
      "بطاقة",
      "ولادة",
      "مولود",
      "وفاة",
      "زواج",
      "طلاق",
      "شهادة",
      "رخصة",
      "مواطنة",
    ];

    const hasOtherService = otherServices.some(kw =>
      normalizedText.includes(this.normalize(kw))
    );

    return (
      passportKeywords.some(kw =>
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

      const result = await handlePassportIssuanceFlow(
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
            audioBase64: audio.toString("base64"),
          },
        };
      }

      return { success: false };
    } catch (error) {
      console.error("[PassportIssuanceTool] Error:", error);

      const message = "عذراً، حدث خطأ. يرجى المحاولة مرة أخرى.";
      updateContext(sessionId, { lastBotMessage: message });

      const audio = await textToSpeech(message);

      return {
        success: true,
        response: {
          message,
          stage: context.stage,
          audioBase64: audio.toString("base64"),
        },
      };
    }
  }
}
