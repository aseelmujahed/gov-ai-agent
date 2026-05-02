import { updateContext, type ConversationContext } from "../conversation.state";
import { parseArabicListNumber } from "../numberWord.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { CancelTool, type CancelToolResult } from "../agent/cancel.agent";
import { formatDateForSpeech } from "../../../utils/dateSpeechFormatter";

type UpcomingAppointment = {
  id: string;
  appointmentDate: string;
  service: { canonicalName: string };
};

export class SelectAppointmentCancelTool extends CancelTool {
  name = "SelectAppointmentCancelTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.cancelFlow?.step === "ASK_WHICH_APPOINTMENT";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<CancelToolResult> {
    const normalizedText = text.trim();
    const list: UpcomingAppointment[] = Array.isArray(context.appointments)
      ? context.appointments
      : [];

    let appointment: UpcomingAppointment | undefined;

    const num = parseArabicListNumber(normalizedText);
    if (num !== null) {
      const index = num - 1;
      if (index >= 0 && index < list.length) {
        appointment = list[index];
      } else {
        const message = `ما عندك موعد بهالرقم. اختار رقم بين 1 و ${list.length}.`;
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

    // If not a number or number didn't match: try matching service name
    if (!appointment) {
      appointment = list.find(
        (a) =>
          a.service.canonicalName.includes(normalizedText) ||
          normalizedText.includes(a.service.canonicalName)
      );
    }

    if (!appointment) {
      const message = `ما قدرت أحدد أي موعد. احكيلي رقم من القائمة (مثلاً: الأول").`;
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

    updateContext(sessionId, {
      cancelFlow: {
        step: "CONFIRM_CANCEL",
        appointmentId: appointment.id,
      },
      appointments: undefined,
      stage: "CONFIRM",
    });

    const message = `هل أنت متأكد إنك بدك تلغي موعد:
  "${appointment.service.canonicalName}" بتاريخ ${formatDateForSpeech(appointment.appointmentDate, { includeYear: true })}؟
نعم أم لا`;

    updateContext(sessionId, { lastBotMessage: message });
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