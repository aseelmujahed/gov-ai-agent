import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { ModifyTool, type ModifyToolResult } from "../agent/modify.agent";
import { parseDateFromText } from "../date.parser";

export class ModifyDateParsingTool extends ModifyTool {
  name = "ModifyDateParsingTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.modifyFlow?.step === "WAITING_NEW_DATE";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ModifyToolResult> {
    const parsedDate = parseDateFromText(text);

    if (!parsedDate) {
      const message = "مش واضح التاريخ. احكيلي اليوم والشهر، مثلاً: 31 واحد";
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

    // parsedDate.date is in ISO format "yyyy-mm-dd"
    // Convert to Date object
    const [year, month, day] = parsedDate.date.split("-").map(Number);
    const dateOnly = new Date(year, month - 1, day);

    // Validate that the date is not in the past
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (dateOnly < today) {
      const message = "التاريخ اللي عطيتَه قديم. احكيلي تاريخ جديد: اليوم والشهر، مثلاً: 31 واحد";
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

    updateContext(sessionId, {
      modifyFlow: {
        step: "WAITING_NEW_TIME",
        appointmentId: context.modifyFlow!.appointmentId,
        newDateOnly: dateOnly,
      },
      stage: "TIME",
    });

    const message = "تمام. احكيلي الساعة الجديدة.";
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
}