import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class SpecialServiceTool extends BookingTool {
  name = "SpecialServiceTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "SERVICE" && !context.serviceId && this.isSpecialService(text);
  }

  private isSpecialService(text: string): boolean {
    const specialServices = [
      "تسجيل مولود", "مولود",
      "هوية", "اصدار هوية", "إصدار هوية",
      "تسجيل وفاة", "وفاة",
      "حالة اجتماعية", "زواج", "أرمل", "ارمل",
      "شهادة", "ميلاد", "وفاة",
      "إعادة المواطنة", "اعادة المواطنة", "استعادة المواطنة",
      "رخصة", "رخصة سائق", "رخصة قيادة", "بدل فاقد", "بدل تالف"
    ];
    return specialServices.some(service => text.includes(service));
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    // For now, delegate to existing flow handlers
    // This is a temporary implementation - in the future, these should be converted to tools too

    if (text.includes("تسجيل مولود") || text.includes("مولود")) {
      updateContext(sessionId, {
        stage: "SERVICE",
        birthStep: "WHERE",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تمام. تسجيل مولود: داخل البلاد ولا خارج البلاد؟";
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

    // Add more special services as needed...

    // Fallback
    const message = "عذراً، هذه الخدمة تحتاج معالجة خاصة. يرجى التواصل مع المكتب المختص.";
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