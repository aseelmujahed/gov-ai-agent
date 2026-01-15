import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { ModifyTool, type ModifyToolResult } from "../agent/modify.agent";

export class ModifyTimeAndExecuteTool extends ModifyTool {
  name = "ModifyTimeAndExecuteTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.modifyFlow?.step === "WAITING_NEW_TIME";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ModifyToolResult> {
    const match = text.match(/(\d{1,2})(?::(\d{2}))?/);

    if (!match) {
      const message = "مش واضحة الساعة. احكيلي الساعة مثل: 11:30";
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

    let hour = parseInt(match[1], 10);
    const minute = match[2] ? parseInt(match[2], 10) : 0;

    if (hour >= 1 && hour <= 7) hour += 12;

    if (hour > 23 || minute > 59) {
      const message = "الساعة غير صحيحة. جرب مرة ثانية.";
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

    try {
      const finalDate = new Date(context.modifyFlow!.newDateOnly!);
      finalDate.setHours(hour, minute, 0, 0);

      const pad = (n: number) => n.toString().padStart(2, "0");
      const localDateTime = `${finalDate.getFullYear()}-${pad(finalDate.getMonth() + 1)}-${pad(
        finalDate.getDate()
      )}T${pad(finalDate.getHours())}:${pad(finalDate.getMinutes())}:00.000Z`;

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

      const periodText = hour >= 8 && hour <= 11 ? "صباحًا" : hour >= 12 ? "مساءً" : "";
      const message = `تم تعديل الموعد بنجاح.
الموعد الجديد بتاريخ ${finalDate.toLocaleDateString("ar-EG")}
الساعة ${finalDate.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })} ${periodText}`;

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