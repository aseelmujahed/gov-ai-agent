import { updateContext, type ConversationContext } from "../conversation.state";
import { semanticSearchServices } from "../../semantic/semanticSearch";
import { AzureEmbeddingProvider } from "../../semantic/azureEmbeddingProvider";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import { hasUpcomingAppointmentForService } from "../appointments.client";
import { buildBookingDatePrompt } from "../bookingText";
const SERVICE_API_BASE_URL = "http://localhost:4000";


export class ServiceSelectionTool extends BookingTool {
  isSpecialFlow = false;
  name = "ServiceSelectionTool";

  canHandle(context: ConversationContext, text: string): boolean {
    // ❌ Do NOT handle services that have dedicated flows
    if (this.isDedicatedFlowService(text)) {
      return false;
    }

    return (
      (context.stage === "SERVICE" && !context.serviceId) ||
      context.stage === "SERVICE_CLARIFICATION"
    );
  }

  private isDedicatedFlowService(text: string): boolean {
    const t = text
      .trim()
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه");

    return (
      t.includes("تسجيل وفاة") ||
      t.includes("وفاة") ||

      t.includes("تسجيل مولود") ||
      t.includes("مولود") ||

      t.includes("حالة اجتماعيه") ||
      t.includes("حالة إجتماعية") ||
      t.includes("زواج") ||

      t.includes("هوية") ||
      t.includes("اصدار هوية") ||

      t.includes("جواز") ||
      t.includes("جواز سفر") ||
      t.includes("اصدار جواز") ||
      t.includes("إصدار جواز") ||
      t.includes("تجديد جواز") ||
      t.includes("بدل جواز")
    );
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    // Handle SERVICE_CLARIFICATION responses first
    if (context.stage === "SERVICE_CLARIFICATION" && context.serviceAlternatives) {
      return this.handleClarificationResponse(context, text, sessionId);
    }

    const embeddingProvider = new AzureEmbeddingProvider();

    // 🟢 Detect affirmative-only responses (no service details)
    // If user just says "yes I want to book" without specifying a service,
    // prompt them to specify which service instead of doing semantic search
    const normalizedText = text
      .trim()
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/[.,!?؟،]/g, "");

    const affirmativeOnlyPatterns = [
      /^(تمام|اوكي|حسنا)?\s*(اه|نعم|ايوه)?\s*(بدي|بدك)?\s*(احجز|حجز)?\s*(موعد)?\s*$/,
      /^(تمام|اوكي|حسنا)?\s*(بدي|بدك)\s*(احجز|حجز)\s*(موعد)?\s*$/,
      /^(تمام|اوكي|حسنا)?\s*(احجز|حجز)\s*(موعد)?\s*$/,
      /^(تمام|اوكي|حسنا)?\s*(بدي|بدك)\s*(احجز|حجز)\s*(ل)?\s*(موعد|خدمه|خدمة)\s*(تانيه?|ثانيه?|غيرها|اخرى)?\s*$/,
      /^خدمه?\s*(تانيه?|ثانيه?|غيرها|اخرى)\s*$/,
      /^(بدي|بدك)\s*(شي|اشي)\s*(تاني|غير)\s*$/,
      /^شي\s*تاني\s*$/
    ];

    const isAffirmativeOnly = affirmativeOnlyPatterns.some(pattern =>
      pattern.test(normalizedText)
    );

    if (isAffirmativeOnly) {
      const message = "تمام. احكيلي أي خدمة بدك تحجز؟";
      updateContext(sessionId, {
        lastBotMessage: message,
        afterIdentity: "BOOK_APPOINTMENT"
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

    // 🟢 Detect generic booking requests without service specification
    // These phrases indicate booking intent but don't specify WHICH service
    const textForGenericCheck = text
      .trim()
      .toLowerCase()
      .replace(/[.,!?؟،]/g, "")
      .replace(/[أإآ]/g, "ا");

    const genericBookingOnlyPatterns = [
      /^(بدي|بدك|عايز|عاوز)\s+(احجز|حجز)\s+(موعد)\s*$/,  // "بدي احجز موعد"
      /^(بدي|بدك|عايز|عاوز)\s+(احجز|حجز)\s*$/,           // "بدي احجز"
      /^(احجز|حجز)\s+(موعد)\s*$/,                        // "احجز موعد"
      /^موعد\s*$/,                                        // "موعد"
      /^(احجز|حجز)\s*$/,                                  // "احجز"
    ];

    const isGenericBookingOnly = genericBookingOnlyPatterns.some(pattern =>
      pattern.test(textForGenericCheck)
    );

    // Also check if text is too short (less than 4 chars) OR is generic booking only
    if (isGenericBookingOnly) {
      const message = "تمام، أي خدمة بدك تحجز؟";
      updateContext(sessionId, {
        lastBotMessage: message,
        afterIdentity: "BOOK_APPOINTMENT"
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

    // Perform semantic search
    const semanticResults = await semanticSearchServices({
      query: text,
      provider: embeddingProvider,
      topK: 5,
    });

    if (!semanticResults || semanticResults.length === 0) {
      const message = "عذراً، ما فهمت الخدمة المطلوبة. ممكن توضح أكثر؟";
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

    const [top, second] = semanticResults;

    // Check for ambiguous results
    // Only suggest alternatives if:
    // 1. Multiple results are very similar (within 0.05 threshold)
    // 2. AND the top score is reasonably high (>= 0.5) to avoid suggesting on generic queries
    if (second && Math.abs(top.score - second.score) < 0.05 && top.score >= 0.5) {
      const alternatives = semanticResults.slice(0, 3).map(s => s.canonicalName).join(" أو ");
      const message = `بدك تقصد ${alternatives}؟`;
      updateContext(sessionId, {
        lastBotMessage: message,
        serviceAlternatives: semanticResults.slice(0, 3).map(s => ({
          serviceId: s.serviceId,
          canonicalName: s.canonicalName
        }))
      });
      const audio = await textToSpeech(message);
      return {
        success: true,
        response: {
          message,
          stage: "SERVICE_CLARIFICATION",
          audioBase64: audio.toString("base64")
        }
      };
    }

    // High confidence result
    if (top.score >= 0.45) {
      if (context.authToken) {
        const preCheck = await hasUpcomingAppointmentForService(
          SERVICE_API_BASE_URL,
          top.serviceId,
          context.authToken
        );

        if (preCheck.exists) {
          const serviceName = preCheck.serviceName || top.canonicalName;

          const message =
            `تمام، إنت حاجز موعد لهاي الخدمة بالفعل ` +
            `وما بزبط تحجز مرة ثانية.\n` +
            `إذا بدك أساعدك بإشي تاني احكيلي.`;

          updateContext(sessionId, {
            // ✅ ارجعه ل SERVICE وما تكمل
            stage: "SERVICE",
            serviceId: undefined,
            serviceName: undefined,
            serviceAlternatives: undefined,
            date: undefined,
            time: undefined,
            bookingPrompt: undefined,
            afterIdentity: undefined,
            lastBotMessage: message,
          });

          const audio = await textToSpeech(message);
          return {
            success: true,
            response: {
              message,
              stage: "SERVICE",
              audioBase64: audio.toString("base64"),
              completed: true,
            },
          };
        }
      }
      const { message, ttsMessage } = buildBookingDatePrompt(top.canonicalName);

      updateContext(sessionId, {
        serviceId: top.serviceId,
        serviceName: top.canonicalName,
        serviceAlternatives: undefined,
        lastBotMessage: message,
        stage: "DATE",
      });

      const audio = await textToSpeech(ttsMessage);
      return {
        success: true,
        response: {
          message,
          stage: "DATE",
          audioBase64: audio.toString("base64"),
        },
      };
    }

    // Low confidence
    const message = "عذراً، ما فهمت الخدمة المطلوبة. ممكن توضح أكثر؟";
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

  // ===== Clarification handler =====
  private async handleClarificationResponse(
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<ToolResult> {
    const alternatives = context.serviceAlternatives ?? [];
    const normalizedText = text.trim().toLowerCase();

    for (const alt of alternatives) {
      if (normalizedText.includes(alt.canonicalName.toLowerCase())) {

        // ✅ 1) preCheck أولاً
        if (context.authToken) {
          const preCheck = await hasUpcomingAppointmentForService(
            SERVICE_API_BASE_URL,
            alt.serviceId,
            context.authToken
          );

          if (preCheck.exists) {
            const serviceName = preCheck.serviceName || alt.canonicalName;

            const message =
              `تمام، إنت حاجز موعد لهاي الخدمة بالفعل (${serviceName})، ` +
              `وما بزبط تحجز مرة ثانية.\n` +
              `إذا بدك أساعدك بإشي تاني احكيلي.`;

            updateContext(sessionId, {
              stage: "SERVICE",
              serviceId: undefined,
              serviceName: undefined,
              serviceAlternatives: undefined,
              date: undefined,
              time: undefined,
              bookingPrompt: undefined,
              afterIdentity: undefined,
              lastBotMessage: message,
            });

            const audio = await textToSpeech(message);
            return {
              success: true,
              response: {
                message,
                stage: "SERVICE",
                audioBase64: audio.toString("base64"),
                completed: true,
              },
            };
          }
        }

        const { message, ttsMessage } = buildBookingDatePrompt(alt.canonicalName);

        updateContext(sessionId, {
          serviceId: alt.serviceId,
          serviceName: alt.canonicalName,
          serviceAlternatives: undefined,
          lastBotMessage: message,
          stage: "DATE",
        });

        const audio = await textToSpeech(ttsMessage);
        return {
          success: true,
          response: {
            message,
            stage: "DATE",
            audioBase64: audio.toString("base64"),
          },
        };
      }
    }

    const message =
      "عذراً، ما فهمت. بدك تقصد " +
      alternatives.map((a) => a.canonicalName).join(" أو ") +
      "؟";

    updateContext(sessionId, { lastBotMessage: message });
    const audio = await textToSpeech(message);
    return {
      success: true,
      response: {
        message,
        stage: "SERVICE_CLARIFICATION",
        audioBase64: audio.toString("base64"),
      },
    };
  }
}