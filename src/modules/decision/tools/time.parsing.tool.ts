import { updateContext, type ConversationContext } from "../conversation.state";
import { parseTimeFromText } from "../time.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class TimeParsingTool extends BookingTool {
  name = "TimeParsingTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "TIME";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    const parsedTime = parseTimeFromText(text);

    if (!parsedTime) {
      const message = "عذراً، ما فهمت الساعة. ممكن تكتبها بشكل أوضح؟ (مثال: 10 صباحاً أو 2 مساءً)";
      updateContext(sessionId, { lastBotMessage: message });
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

    // Update context with parsed time
    updateContext(sessionId, {
      time: parsedTime.dbTime,
      stage: "CONFIRM",
      lastBotMessage: `تمام، الساعة ${parsedTime.displayTime}. بدك أؤكد الحجز؟ (نعم/لا)`
    });

    const message = `تمام، الساعة ${parsedTime.displayTime}. بدك أؤكد الحجز؟ (نعم/لا)`;
    const audio = await textToSpeech(message);
    return {
      success: true,
      response: {
        message,
        stage: "CONFIRM",
        audioBase64: audio.toString("base64")
      }
    };
  }
}