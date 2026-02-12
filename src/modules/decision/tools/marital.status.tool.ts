import { type ConversationContext } from "../conversation.state";
import { handleMaritalStatusFlow } from "../flows for services/maritalStatus.flow";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class MaritalStatusTool extends BookingTool {
  isSpecialFlow = true;
  name = "MaritalStatusTool";

  canHandle(context: ConversationContext, text: string): boolean {
    // ✅ نفس الهوية: فقط في SERVICE
    if (context.stage !== "SERVICE") return false;

    const normalizedText = this.normalize(text);

    // 🔴 لا تمسك deny / yes / no
    const genericReplies = ["نعم", "لا", "اه", "ايوه", "مش", "ما"];
    if (genericReplies.some(w => normalizedText === this.normalize(w))) {
      return false;
    }

    // 🔑 marital keywords (مثل identityKeywords)
    const maritalKeywords = [
      "حالة اجتماعية",
      "حالة إجتماعية",
      "زواج",
      "طلاق",
      "ارمل",
      "ارمله",
      "توثيق",
      "تصديق",
      "عقد زواج",
      "عقد طلاق"
    ];

    // ❌ خدمات ثانية (مثل otherServices في الهوية)
    const otherServices = [
      "هوية",
      "مولود",
      "ولادة",
      "وفاة",
      "شهادة",
      "رخصة",
      "مواطنة",
      "جنسية",
      "اعادة"
    ];

    const hasOtherService = otherServices.some(k =>
      normalizedText.includes(this.normalize(k))
    );

    return (
      maritalKeywords.some(k =>
        normalizedText.includes(this.normalize(k))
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
      .replace(/[٠-٩]/g, (d) =>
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
    const SERVICE_API_BASE_URL = "http://localhost:4000";

    const result = await handleMaritalStatusFlow(
      sessionId,
      text,
      context,
      SERVICE_API_BASE_URL
    );

    if (result.handled === true) {
      return {
        success: true,
        response: result.response,
      };
    }
    
    return { success: false };
  }
}