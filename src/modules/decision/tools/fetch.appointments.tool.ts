import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { ModifyTool, type ModifyToolResult } from "../agent/modify.agent";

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

        const message = `تمام. موعدك لخدمة "${appointment.service.canonicalName}" بتاريخ ${new Date(
          appointment.appointmentDate
        ).toLocaleDateString("ar-EG")}.\nاحكيلي التاريخ الجديد.`;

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

      // Multiple appointments - ask which one
      updateContext(sessionId, {
        modifyFlow: { step: "ASK_WHICH_APPOINTMENT" },
        appointments: upcoming,
        stage: "SERVICE",
      });

      const ORDINALS = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];

      const ordinalList = upcoming
        .map(
          (a, i) =>
            `${ORDINALS[i] ?? i + 1}: ${a.service.canonicalName} بتاريخ ${new Date(
              a.appointmentDate
            ).toLocaleDateString("ar-EG", {
              day: "numeric",
              month: "numeric",
            })}`
        )
        .join("\n");

const message = `أي موعد بدك تعدله؟
${ordinalList}

احكيلي رقم الموعد (مثال: الأول):`;        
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