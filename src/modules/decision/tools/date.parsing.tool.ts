import { updateContext, type ConversationContext } from "../conversation.state";
import { parseDateFromText } from "../date.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import {
  buildBookingConfirmationPrompt,
  buildBookingDateParseErrorPrompt,
  buildBookingDateSelectedPrompt,
} from "../bookingText";

export class DateParsingTool extends BookingTool {
  name = "DateParsingTool";
  isSpecialFlow = false;

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "DATE";
  }
  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    const parsedDate = parseDateFromText(text);

    if (!parsedDate) {
      const { message, ttsMessage } = buildBookingDateParseErrorPrompt();
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(ttsMessage);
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
    const isModifyingDateOnly = context.confirmModifyingDateOnly;

    if (isModifyingDateOnly) {
      // User only wanted to change the date, skip TIME and go to CONFIRM
      // Build confirmation message with service, date, and preserved time
      const serviceName = context.serviceName ?? "";
      const time = context.time || ""; // Preserved time

      // Format time for display (convert from 24h to 12h with period)
      let timeText = "";
      if (time) {
        const [hours, minutes] = time.split(':').map(Number);
        const isPM = hours >= 12;
        const displayHours = hours > 12 ? hours - 12 : (hours === 0 ? 12 : hours);
        const displayMinutes = minutes.toString().padStart(2, '0');
        timeText = isPM
          ? `${displayHours}:${displayMinutes} مساءا`
          : `${displayHours}:${displayMinutes} صباحًا`;
      }

      const { message, ttsMessage } = buildBookingConfirmationPrompt(
        serviceName,
        parsedDate.date,
        timeText
      );

      updateContext(sessionId, {
        date: parsedDate.date,
        stage: "CONFIRM",
        confirmModifyingDateOnly: false, // Reset flag
        lastBotMessage: message
      });

      const audio = await textToSpeech(ttsMessage);
      return {
        success: true,
        response: {
          message,
          stage: "CONFIRM",
          audioBase64: audio.toString("base64")
        }
      };
    }

    // Normal flow: go to TIME stage
    const { message, ttsMessage } = buildBookingDateSelectedPrompt(parsedDate.date);

    updateContext(sessionId, {
      date: parsedDate.date,
      stage: "TIME",
      lastBotMessage: message
    });

    const audio = await textToSpeech(ttsMessage);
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