import { updateContext, type ConversationContext } from "../conversation.state";
import { parseArabicListNumber } from "../numberWord.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { ModifyTool, type ModifyToolResult } from "../agent/modify.agent";

type UpcomingAppointment = {
  id: string;
  appointmentDate: string;
  service: { canonicalName: string };
};

export class SelectAppointmentTool extends ModifyTool {
  name = "SelectAppointmentTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.modifyFlow?.step === "ASK_WHICH_APPOINTMENT";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ModifyToolResult> {
    const normalizedText = text.trim();
    const list: UpcomingAppointment[] = Array.isArray(context.appointments)
      ? context.appointments
      : [];

    let appointment: UpcomingAppointment | undefined;

    const num = parseArabicListNumber(normalizedText);
    if (num !== null) {
      const index = num - 1;

      if (index < 0 || index >= list.length) {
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

      appointment = list[index];
    }

    if (!appointment) {
      appointment = list.find(
        (a) =>
          a.service.canonicalName.includes(normalizedText) ||
          normalizedText.includes(a.service.canonicalName)
      );
    }

    if (!appointment) {
      const message = `ما قدرت أحدد أي موعد. احكيلي رقم من القائمة (مثلاً: 2 أو "الثاني").`;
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
      modifyFlow: {
        step: "WAITING_NEW_DATE",
        appointmentId: appointment.id,
      },
      appointments: undefined,
      stage: "DATE",
      serviceName: appointment.service.canonicalName,
    });

    const message = "تمام. احكيلي التاريخ الجديد.";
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
}