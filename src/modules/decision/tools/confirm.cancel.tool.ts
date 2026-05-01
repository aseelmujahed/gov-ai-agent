import { updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { CancelTool, type CancelToolResult } from "../agent/cancel.agent";

export class ConfirmAndExecuteCancelTool extends CancelTool {
  name = "ConfirmAndExecuteCancelTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.cancelFlow?.step === "CONFIRM_CANCEL";
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<CancelToolResult> {
    const normalized = text.trim();
    const yesWords = ["نعم", "اه", "آه", "موافق", "تمام"];
    const noWords = ["لا", "مش", "الغاء"];

    const isYes = yesWords.some((w) => normalized.includes(w));
    const isNo = noWords.some((w) => normalized.includes(w));

    if (!isYes && !isNo) {
      const message = "بس للتأكيد، بدك تلغي الموعد؟ نعم أو لا.";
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

    if (isNo) {
      updateContext(sessionId, { cancelFlow: undefined, stage: "SERVICE", intent: undefined });
      const message = "تمام، ما لغينا الموعد.";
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

    // YES → cancel
    try {
      const res = await fetch(
        `http://localhost:4000/appointments/${context.cancelFlow!.appointmentId}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${context.authToken}`,
          },
        }
      );

      if (!res.ok) {
        const message = "صار في مشكلة بإلغاء الموعد. جرب لاحقًا.";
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
        cancelFlow: undefined,
        stage: "SERVICE",
        intent: undefined,
        confirmedAppointmentId: undefined // Clear the confirmed appointment if it was canceled
      });

      const message = "تم إلغاء الموعد بنجاح.";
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
      console.error("Error canceling appointment:", error);
      const message = "حدث خطأ في إلغاء الموعد. يرجى المحاولة مرة أخرى.";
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