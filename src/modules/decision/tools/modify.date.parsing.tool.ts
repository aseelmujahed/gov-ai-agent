import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { ModifyTool, type ModifyToolResult } from "../agent/modify.agent";

export class ModifyDateParsingTool extends ModifyTool {
  name = "ModifyDateParsingTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.modifyFlow?.step === "WAITING_NEW_DATE";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ModifyToolResult> {
    const match = text.match(/(\d{1,2})[\/\- ](\d{1,2})/);

    if (!match) {
      const message = "مش واضح التاريخ. احكيلي اليوم والشهر، مثلاً: 28/12";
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

    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const candidateThisYear = new Date(now.getFullYear(), month, day);

    // If the candidate date is in the past (relative to today), reject and ask for a new date
    if (candidateThisYear < today) {
      const message = "التاريخ اللي عطيتَه قديم. احكيلي تاريخ جديد: اليوم والشهر، مثلاً: 28/12";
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

    const dateOnly = candidateThisYear;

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