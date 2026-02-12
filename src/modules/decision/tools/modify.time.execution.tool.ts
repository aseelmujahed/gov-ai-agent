import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { ModifyTool, type ModifyToolResult } from "../agent/modify.agent";
import { formatTime12h } from "../flows/modifyAppointment.flow";
import { parseTimeFromText } from "../time.parser";

export class ModifyTimeAndExecuteTool extends ModifyTool {
  name = "ModifyTimeAndExecuteTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.modifyFlow?.step === "WAITING_NEW_TIME";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ModifyToolResult> {
    const parsedTime = parseTimeFromText(text);

    if (!parsedTime) {
      const message = "مش واضحة الساعة. احكيلي الساعة مثل: 11:30 أو العاشرة ونص";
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

    // Extract hour and minute from dbTime (HH:mm format in local time)
    const [hourStr, minuteStr] = parsedTime.dbTime.split(":");
    const hour = parseInt(hourStr, 10);
    const minute = parseInt(minuteStr, 10);

    try {
      const finalDate = new Date(context.modifyFlow!.newDateOnly!);
      finalDate.setHours(hour, minute, 0, 0);

      const localDateTime = finalDate.toISOString();

      const patchRes = await fetch(
        `http://localhost:4000/appointments/${context.modifyFlow!.appointmentId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${context.authToken}`,
          },
          body: JSON.stringify({ date: localDateTime }),
        }
      );

      if (!patchRes.ok) {
        const message = "صار في مشكلة بتعديل الموعد. جرب لاحقًا.";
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

      updateContext(sessionId, { modifyFlow: undefined, stage: "SERVICE" });

      const dateText = `${finalDate
        .getDate()
        .toString()
        .padStart(2, "0")}/${(finalDate.getMonth() + 1)
          .toString()
          .padStart(2, "0")}`;

      const message = `تم تعديل الموعد بنجاح. الموعد الجديد بتاريخ ${dateText} على الساعة ${formatTime12h(finalDate)}.`;

      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "SERVICE",
          audioBase64: audio.toString("base64"),
          completed: true
        }
      };
    } catch (error) {
      console.error("Error modifying appointment:", error);
      const message = "حدث خطأ في تعديل الموعد. يرجى المحاولة مرة أخرى.";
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