import { updateContext, type ConversationContext } from "../conversation.state";
import { semanticSearchServices } from "../../semantic/semanticSearch";
import { AzureEmbeddingProvider } from "../../semantic/azureEmbeddingProvider";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class ServiceSelectionTool extends BookingTool {
  name = "ServiceSelectionTool";

  canHandle(context: ConversationContext, _text: string): boolean {
    return (
      (context.stage === "SERVICE" && !context.serviceId) ||
      context.stage === "SERVICE_CLARIFICATION"
    );
  }

  async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
    // Handle SERVICE_CLARIFICATION responses first
    if (context.stage === "SERVICE_CLARIFICATION" && context.serviceAlternatives) {
      return this.handleClarificationResponse(context, text, sessionId);
    }

    const embeddingProvider = new AzureEmbeddingProvider();

    if (text.trim().length < 4) {
      const message = "تمام، أي خدمة بدك نحجزها؟";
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
    if (second && Math.abs(top.score - second.score) < 0.08) {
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
      const message =
        `تمام، رح نحجز موعد لخدمة ${top.canonicalName}. ` +
        `احكيلي التاريخ اللي بناسبك، اليوم والشهر.`;

      updateContext(sessionId, {
        serviceId: top.serviceId,
        serviceName: top.canonicalName,
        serviceAlternatives: undefined,
        lastBotMessage: message,
        stage: "DATE",
      });

      const audio = await textToSpeech(message);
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
        const message =
          `تمام، رح نحجز موعد لخدمة ${alt.canonicalName}. ` +
          `احكيلي التاريخ اللي بناسبك، اليوم والشهر.`;

        updateContext(sessionId, {
          serviceId: alt.serviceId,
          serviceName: alt.canonicalName,
          serviceAlternatives: undefined,
          lastBotMessage: message,
          stage: "DATE",
        });

        const audio = await textToSpeech(message);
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