import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { ModifyTool, type ModifyToolResult } from "../agent/modify.agent";
import { formatDateForSpeech, formatDateForDisplay } from "../../../utils/dateSpeechFormatter";

type UpcomingAppointment = {
  id: string;
  appointmentDate: string;
  service: { canonicalName: string };
};

export class FetchAppointmentsTool extends ModifyTool {
  name = "FetchAppointmentsTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return !context.modifyFlow && context.afterIdentity === "MODIFY_APPOINTMENT";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ModifyToolResult> {
    if (!context.authToken) {
      updateContext(sessionId, {
        stage: "IDENTITY",
        afterIdentity: "MODIFY_APPOINTMENT",
      });

      const message = "لتعديل موعدك، بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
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
          modifyFlow: undefined,
          appointments: undefined,
          serviceId: undefined,
          serviceName: undefined,
          inquiryMode: undefined,
          inquiryType: undefined,
          bookingPrompt: undefined,
        });

        const message = "ما عندك أي مواعيد قادمة للتعديل. إذا بدك احجز موعد جديد احكيلي";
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
          modifyFlow: {
            step: "WAITING_NEW_DATE",
            appointmentId: appointment.id,
          },
          stage: "DATE",
          serviceName: appointment.service.canonicalName,
        });

        const message = `تمام. موعدك لخدمة "${appointment.service.canonicalName}" بتاريخ ${formatDateForDisplay(appointment.appointmentDate, { includeYear: true })}.\nخبرني التاريخ الجديد.`;
        const ttsMsg = `تمام. موعدك لخدمة "${appointment.service.canonicalName}" بتاريخ ${formatDateForSpeech(appointment.appointmentDate, { includeYear: true })}.\nخبرني التاريخ الجديد.`;

        updateContext(sessionId, { lastBotMessage: message });
        const audio = await textToSpeech(ttsMsg);
        return {
          success: true,
          response: {
            message,
            stage: "DATE",
            audioBase64: audio.toString("base64")
          }
        };
      }

      updateContext(sessionId, {
        modifyFlow: { step: "ASK_WHICH_APPOINTMENT" },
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

      const message = `أي موعد بدك تعدله؟
${ordinalListDisplay}

احكيلي رقم الموعد (مثال: الأول):`;

      const ttsMsg = `أي موعد بدك تعدله؟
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
      console.error("Error fetching appointments:", error);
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
