import { updateContext, type ConversationContext } from "../conversation.state";
import { parseConfirmation } from "../confirm.parser";
import { textToSpeech } from "../../../voice/textToSpeech";
import { InquiryTool, type InquiryToolResult } from "../agent/inquiry.agent";

export class ConfirmBookingAfterInquiryTool extends InquiryTool {
  name = "ConfirmBookingAfterInquiryTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return (
      context.stage === "SERVICE" &&
      !!context.serviceId &&
      context.bookingPrompt === "WAITING_CONFIRM"
    );
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<InquiryToolResult> {
    const confirm = parseConfirmation(text);

    if (confirm === "YES") {
      // If user is not authenticated, start identity verification flow
      if (!context.authToken) {
        updateContext(sessionId, {
          stage: "IDENTITY",
          afterIdentity: "BOOK_APPOINTMENT",
          bookingPrompt: undefined,
        });

        const message = "لحجز موعد بدنا نتحقق من هويتك. إحكيلي رقم هويتك.";
        updateContext(sessionId, {
          lastBotMessage: message,
        });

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

      // User is authenticated - proceed to date selection
      updateContext(sessionId, {
        stage: "DATE",
        bookingPrompt: undefined
      });

      const message = `تمام، بدنا نحجز موعد لخدمة "${context.serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`;

      updateContext(sessionId, {
        lastBotMessage: message,
      });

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

    if (confirm === "NO") {
      updateContext(sessionId, {
        bookingPrompt: undefined
      });

      const message = "تمام، إذا بدك أي استفسار ثاني احكيلي.";

      updateContext(sessionId, {
        lastBotMessage: message,
      });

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

    // Confirmation not recognized
    const message = "بس للتأكيد، بدك تحجز موعد ولا لا؟ (نعم/لا)";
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