import { updateContext, type ConversationContext } from "../conversation.state";
import { handleRestoreCitizenshipFlow } from "../flows for services/restoreCitizenship.flow";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class RestoreCitizenshipTool extends BookingTool {
  isSpecialFlow = true;
  name = "RestoreCitizenshipTool";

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

  canHandle(context: ConversationContext, text: string): boolean {
    // Must be in SERVICE stage (or pending still in SERVICE)
    if (context.stage !== "SERVICE") return false;

    // If pending, accept type-only answers
    if (context.restoreCitizenshipPending) return true;

    // If already resolved, do not handle again
    if (context.restoreCitizenshipResolved) return false;

    const normalized = this.normalize(text);

    // Trigger keywords
    const citizenshipKeywords = [
      "اعادة المواطنه",
      "إعادة المواطنة",
      "استرجاع المواطنة",
      "اعادة الجنسيه",
      "إعادة الجنسية",
      "restore citizenship",
      "citizenship",
      "مواطنة",
      "جنسية",
      "تجنيس",
    ];

    // Do NOT block on generic words like "هوية" because adult case includes "بطاقة هوية"
    // Instead block on very specific other-service terms
    const hardOtherServices = [
      "تسجيل مولود",
      "تسجيل وفاة",
      "اصدار هويه",
      "إصدار هوية",
      "بدل هويه",
      "بدل فاقد",
      "رخصه",
      "رخصة",
      "زواج",
      "طلاق",
      "شهادة",
    ].map((x) => this.normalize(x));

    const hasHardOther = hardOtherServices.some((kw) => normalized.includes(kw));
    if (hasHardOther) return false;

    return citizenshipKeywords.some((kw) => normalized.includes(this.normalize(kw)));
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
            audioBase64: audio.toString("base64"),
          },
        };
      }

      return { success: false };
    } catch (error) {
      console.error("[RestoreCitizenshipTool] Error:", error);
      const message = "صار خطأ. جرّبي مرة ثانية.";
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