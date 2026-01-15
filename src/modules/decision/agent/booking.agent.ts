// booking.agent.ts
import { getContext, updateContext, type ConversationContext } from "../conversation.state";
import { AzureEmbeddingProvider } from "../../semantic/azureEmbeddingProvider";
import { textToSpeech } from "../../../voice/textToSpeech";

export type AgentAction =
  | "SELECT_SERVICE"
  | "ASK_SERVICE_CLARIFICATION"
  | "PARSE_DATE"
  | "PARSE_TIME"
  | "CONFIRM_BOOKING"
  | "CREATE_APPOINTMENT"
  | "HANDLE_SPECIAL_SERVICE"
  | "RESPOND_MESSAGE";

export type AgentResponse = {
  message: string;
  stage?: string;
  audioBase64?: string;
  completed?: boolean;
};

export type ToolResult = {
  success: boolean;
  response?: AgentResponse;
  error?: string;
};

export abstract class BookingTool {
  abstract name: string;
  abstract canHandle(context: ConversationContext, text: string): boolean;
  abstract execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult>;
}

export class BookingAgent {
  private tools: BookingTool[] = [];
  private embeddingProvider = new AzureEmbeddingProvider();

  registerTool(tool: BookingTool) {
    this.tools.push(tool);
  }

  async processMessage(sessionId: string, text: string): Promise<AgentResponse> {
    const context = getContext(sessionId);

    // Evaluate current context and decide next action
    const action = await this.decideNextAction(context, text);

    // Execute exactly one action
    const result = await this.executeAction(action, context, text, sessionId);

    if (!result.success) {
      // Fallback response
      const message = "عذراً، حدث خطأ. يرجى المحاولة مرة أخرى.";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return {
        message,
        stage: context.stage,
        audioBase64: audio.toString("base64")
      };
    }
    return result.response!;
  }

  private async decideNextAction(context: ConversationContext, text: string): Promise<AgentAction> {
    // Stage-based decision making for booking flow
    switch (context.stage) {
      case "SERVICE":
        if (!context.serviceId) {
          // Check if it's a special service shortcut
          if (this.isSpecialServiceShortcut(text)) {
            return "HANDLE_SPECIAL_SERVICE";
          }
          return "SELECT_SERVICE";
        }
        return "PARSE_DATE";

      case "DATE":
        return "PARSE_DATE";

      case "TIME":
        return "PARSE_TIME";

      case "CONFIRM":
        return "CONFIRM_BOOKING";

      default:
        return "RESPOND_MESSAGE";
    }
  }

  private async executeAction(
    action: AgentAction,
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<ToolResult> {

    const actionToToolMap: Record<AgentAction, string | null> = {
      SELECT_SERVICE: "ServiceSelectionTool",
      ASK_SERVICE_CLARIFICATION: null,
      PARSE_DATE: "DateParsingTool",
      PARSE_TIME: "TimeParsingTool",
      CONFIRM_BOOKING: "ConfirmationTool",
      CREATE_APPOINTMENT: null,
      HANDLE_SPECIAL_SERVICE: "SpecialServiceTool",
      RESPOND_MESSAGE: null,
    };

    const toolName = actionToToolMap[action];
    const tool = this.tools.find(t => t.name === toolName);

    console.log("🔧 [TOOL EXECUTION] START", {
      sessionId,
      agent: "BookingAgent",
      action,
      toolName,
      contextBefore: {
        stage: context.stage,
        serviceId: context.serviceId,
        serviceName: context.serviceName,
        serviceAlternatives: context.serviceAlternatives?.length
      },
      inputText: text
    });

    if (!tool) {
      console.log("🔧 [TOOL EXECUTION] NO TOOL FOUND", {
        sessionId,
        action,
        toolName,
        availableTools: this.tools.map(t => t.name)
      });

      return {
        success: true,
        response: {
          message: "كيف يمكنني مساعدتك في حجز الموعد؟",
          stage: context.stage
        }
      };
    }

    try {
      const result = await tool.execute(context, text, sessionId);

      console.log("🔧 [TOOL EXECUTION] SUCCESS", {
        sessionId,
        agent: "BookingAgent",
        action,
        toolName,
        success: result.success,
        responseStage: result.response?.stage,
        responseCompleted: result.response?.completed,
        error: result.error
      });

      return result;
    } catch (error) {
      console.error("🔧 [TOOL EXECUTION] ERROR", {
        sessionId,
        agent: "BookingAgent",
        action,
        toolName,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined
      });

      throw error;
    }
  }

  private isSpecialServiceShortcut(text: string): boolean {
    const shortcuts = [
      "تسجيل مولود", "مولود",
      "هوية", "اصدار هوية", "إصدار هوية",
      "تسجيل وفاة", "وفاة",
      "حالة اجتماعية", "زواج", "أرمل", "ارمل",
      "شهادة", "ميلاد", "وفاة",
      "إعادة المواطنة", "اعادة المواطنة", "استعادة المواطنة",
      "رخصة", "رخصة سائق", "رخصة قيادة", "بدل فاقد", "بدل تالف"
    ];
    return shortcuts.some(shortcut => text.includes(shortcut));
  }
}