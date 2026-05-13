import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { CancelTool, type CancelToolResult } from "../agent/cancel.agent";
import { formatDateForSpeech, formatDateForDisplay } from "../../../utils/dateSpeechFormatter";

type UpcomingAppointment = {
  id: string;
  appointmentDate: string;
  service: { canonicalName: string };
};

export class FetchAppointmentsCancelTool extends CancelTool {
  name = "FetchAppointmentsCancelTool";

  canHandle(context: ConversationContext, text: string): boolean {
    // Handle when cancelFlow is just initialized (step: "ASK_WHICH_APPOINTMENT" with no appointments loaded yet)
    // OR when coming from afterIdentity flow
    return (
      !context.appointments &&
      (
        context.cancelFlow?.step === "ASK_WHICH_APPOINTMENT" ||
        (!context.cancelFlow && context.afterIdentity === "CANCEL_APPOINTMENT")
      )
    );
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<CancelToolResult> {
    if (!context.authToken) {
      updateContext(sessionId, {
        stage: "IDENTITY",
        afterIdentity: "CANCEL_APPOINTMENT",
      });

      const message = "لإلغاء الموعد، بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "IDENTITY",
          audioBase64: audio.toString("base64")
        }
      };
    }

    try {
      const resAppointments = await fetch(
        `http://localhost:4000/appointments/upcoming`,
        {
          headers: { Authorization: `Bearer ${context.authToken}` },
        }
      );

      const data = await resAppointments.json();

      if (!data.upcoming?.length) {
        updateContext(sessionId, {
          stage: "SERVICE",
          afterIdentity: undefined,
          cancelFlow: undefined,
          appointments: undefined,
        });

        const message = "لا يوجد مواعيد قادمة للإلغاء.";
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

      const upcoming = data.upcoming as UpcomingAppointment[];

      if (upcoming.length === 1) {
        const appointment = upcoming[0];

        updateContext(sessionId, {
          cancelFlow: {
            step: "CONFIRM_CANCEL",
            appointmentId: appointment.id,
          },
          stage: "CONFIRM",
        });

        const message = `هل انت متاكد من الغاء موعد:
      "${appointment.service.canonicalName}" بتاريخ ${formatDateForDisplay(appointment.appointmentDate, { includeYear: true })}؟ 
نعم أم لا`;
        const ttsMsg = `هل انت متاكد من الغاء موعد:
      "${appointment.service.canonicalName}" بتاريخ ${formatDateForSpeech(appointment.appointmentDate, { includeYear: true })}؟ 
نعم أم لا`;

        updateContext(sessionId, { lastBotMessage: message });
        const audio = await textToSpeech(ttsMsg);
        return {
          success: true,
          response: {
            message,
            stage: "CONFIRM",
            audioBase64: audio.toString("base64")
          }
        };
      }

      // Multiple appointments - ask which one
      updateContext(sessionId, {
        cancelFlow: { step: "ASK_WHICH_APPOINTMENT" },
        appointments: upcoming,
        stage: "SERVICE",
      });

      const ORDINALS = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];

      const ordinalListDisplay = upcoming
        .map(
          (a, i) =>
            `${ORDINALS[i] ?? i + 1}: ${a.service.canonicalName} بتاريخ ${formatDateForDisplay(a.appointmentDate)}`
        )
        .join("\n");

      const ordinalListSpeech = upcoming
        .map(
          (a, i) =>
            `${ORDINALS[i] ?? i + 1}: ${a.service.canonicalName} بتاريخ ${formatDateForSpeech(a.appointmentDate)}`
        )
        .join("\n");

const message = `أي موعد بدك تلغيه؟
${ordinalListDisplay}

احكيلي رقم الموعد (مثال: الأول):`;

const ttsMsg = `أي موعد بدك تلغيه؟
${ordinalListSpeech}

احكيلي رقم الموعد (مثال: الأول):`;
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(ttsMsg);
      return {
        success: true,
        response: {
          message,
          stage: "SERVICE",
          audioBase64: audio.toString("base64")
        }
      };
    } catch (error) {
      console.error("Error fetching appointments for cancel:", error);
      const message = "حدث خطأ في جلب مواعيدك. يرجى المحاولة مرة أخرى.";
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
}