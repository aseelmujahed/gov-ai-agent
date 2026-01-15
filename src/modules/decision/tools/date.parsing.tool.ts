import { updateContext, type ConversationContext } from "../conversation.state";
import { parseDateFromText } from "../date.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class DateParsingTool extends BookingTool {
  name = "DateParsingTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "DATE" || (context.stage === "SERVICE" && !!context.serviceId);
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    const parsedDate = parseDateFromText(text);

    if (!parsedDate) {
      const message = "عذراً، ما فهمت التاريخ. ممكن تكتبه بشكل أوضح؟ (مثال: غداً أو 15/1/2025)";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "DATE",
          audioBase64: audio.toString("base64")
        }
      };
    }

    // Update context with parsed date
    updateContext(sessionId, {
      date: parsedDate.date,
      stage: "TIME",
      lastBotMessage: `تمام، التاريخ ${parsedDate.date}. إيش ساعة بدك تحجز فيها؟`
    });

    const message = `تمام، التاريخ ${parsedDate.date}. إيش ساعة بدك تحجز فيها؟`;
    const audio = await textToSpeech(message);
    return {
      success: true,
      response: {
        message,
        stage: "TIME",
        audioBase64: audio.toString("base64")
      }
    };
  }
}