import { updateContext, type ConversationContext } from "../conversation.state";
import { parseDateFromText } from "../date.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import { formatDateForSpeech } from "../../../utils/dateSpeechFormatter";

export class DateParsingTool extends BookingTool {
  name = "DateParsingTool";
  isSpecialFlow = false;

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "DATE";
  }
  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    const parsedDate = parseDateFromText(text);

    if (!parsedDate) {
      const message = "عُذراً، ما فهمت التاريخ. ممكن تحكيه أوضح؟ (مثال: عشرين خمسة )";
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
    const isModifyingDateOnly = context.confirmModifyingDateOnly;

    if (isModifyingDateOnly) {
      // User only wanted to change the date, skip TIME and go to CONFIRM
      // Build confirmation message with service, date, and preserved time
      const serviceName = context.serviceName;
      const time = context.time || ""; // Preserved time

      // Format time for display (convert from 24h to 12h with period)
      let spokenTime = "";
      if (time) {
        const [hours, minutes] = time.split(':').map(Number);
        const isPM = hours >= 12;
        const displayHours = hours > 12 ? hours - 12 : (hours === 0 ? 12 : hours);
        const displayMinutes = minutes.toString().padStart(2, '0');
        spokenTime = isPM
          ? `${displayHours}:${displayMinutes} مساءا`
          : `${displayHours}:${displayMinutes} صباحًا`;
      }

      const spokenDate = formatDateForSpeech(parsedDate.date, { includeYear: true });
      const message = `الحجز لخدمة ${serviceName}. بتاريخ ${spokenDate}، الساعة ${spokenTime}. هل أؤكد الحجز؟`;

      updateContext(sessionId, {
        date: parsedDate.date,
        stage: "CONFIRM",
        confirmModifyingDateOnly: false, // Reset flag
        lastBotMessage: message
      });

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

    // Normal flow: go to TIME stage
    updateContext(sessionId, {
      date: parsedDate.date,
      stage: "TIME",
      lastBotMessage: `تمام، التاريخ ${formatDateForSpeech(parsedDate.date, { includeYear: true })}. أي ساعة مناسبة؟`
    });

    const message = `تمام، التاريخ ${formatDateForSpeech(parsedDate.date, { includeYear: true })}. أي ساعة مناسبة؟`;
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