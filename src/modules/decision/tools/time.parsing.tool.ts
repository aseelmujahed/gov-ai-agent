import { updateContext, type ConversationContext } from "../conversation.state";
import { parseTimeFromText } from "../time.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import { formatDateForSpeech } from "../../../utils/dateSpeechFormatter";

export class TimeParsingTool extends BookingTool {
  isSpecialFlow = false;
  name = "TimeParsingTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "TIME";
  }

  async execute(
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<ToolResult> {

    const parsedTime = parseTimeFromText(text);

    // 🔥 DEBUG
    console.log("🕒 [TIME TOOL] PARSED TIME", {
      input: text,
      parsedTime,
      context: {
        stage: context.stage,
        serviceId: context.serviceId,
      },
    });

    // ❌ لم نفهم الوقت
    if (!parsedTime) {
      const message = "عذراً، ما فهمت الساعة. ممكن تحكيها بشكل أوضح؟ (مثال: 10 ونص)";
      updateContext(sessionId, {
        stage: "TIME",
        lastBotMessage: message,
      });

      const audio = await textToSpeech(message);

      return {
        success: true,
        response: {
          message,
          stage: "TIME",
          audioBase64: audio.toString("base64"),
        },
      };
    }

    // ===============================
    // 🛑 VALIDATION: منع الوقت بالماضي
    // ===============================

    const dateStr = context.date;              // YYYY-MM-DD
    const timeStr = parsedTime.dbTime;         // HH:mm
    const appointmentAt = new Date(`${dateStr}T${timeStr}:00`);
    const now = new Date();

    // نمنع فقط إذا التاريخ هو اليوم والوقت فات
    const today = new Date().toISOString().split("T")[0];

    if (context.date === today && appointmentAt <= now) {
      const message = "الوقت اللي اخترتيه فات. احكيلي وقت جديد من فضلك.";

      updateContext(sessionId, {
        stage: "TIME",
        lastBotMessage: message,
      });

      const audio = await textToSpeech(message);

      return {
        success: true,
        response: {
          message,
          stage: "TIME",
          audioBase64: audio.toString("base64"),
        },
      };
    }

    // ===============================
    // ✅ الوقت صالح → نكمّل
    // ===============================

    const serviceName = context.serviceName;
    const spokenDate = formatDateForSpeech(context.date!, { includeYear: true });

    const spokenTime =
      parsedTime.period === "PM"
        ? `${parsedTime.displayTime} مساءا`
        : `${parsedTime.displayTime} صباحًا`;

    const message =
      `الحجز لخدمة ${serviceName}.` +
      ` بتاريخ ${spokenDate}، الساعة ${spokenTime}. ` +
      `هل أؤكد الحجز؟`;

    updateContext(sessionId, {
      time: parsedTime.dbTime,
      stage: "CONFIRM",
      confirmModifyingTimeOnly: false, // Reset flag after time is set
      lastBotMessage: message,
    });

    const audio = await textToSpeech(message);

    return {
      success: true,
      response: {
        message,
        stage: "CONFIRM",
        audioBase64: audio.toString("base64"),
      },
    };
  }
}
